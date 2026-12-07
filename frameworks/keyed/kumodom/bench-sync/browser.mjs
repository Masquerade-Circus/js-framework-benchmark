import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { inventory } from './inventory.mjs';
import { table } from './table.mjs';

const { startBrowser } = createRequire(import.meta.url)('../../../../webdriver-ts/dist/puppeteerAccess.js');
const [mode, suite, input, level, pageKind] = process.argv.slice(2);
assert.ok(['sandbox', 'parity', 'measure'].includes(mode));
assert.ok(['inventory', 'table'].includes(suite));
const warmup = level === 'smoke' ? 1 : suite === 'inventory' ? 12 : 2;
const samples = level === 'smoke' ? 3 : suite === 'inventory' ? 36 : 8;
const bundle = mode === 'sandbox' ? null : readFileSync(input);
const route = '/dist/main.js';
const tablePages = {
  kumodom: ['../index.html', './dist/main.js'],
  vanillajs: ['../../vanillajs/index.html', 'src/Main.js'],
  inferno: ['../../inferno/index.html', 'dist/main.js'],
};
assert.ok(Object.hasOwn(tablePages, pageKind));
const [tablePage, scriptPath] = tablePages[pageKind];
const html = suite === 'inventory' ? `<!doctype html><meta charset="utf-8"><title>Inventario</title>
<style>body{font:16px system-ui;margin:20px} button{margin-right:12px} #inventory{margin:12px 0;display:grid;grid-template-columns:repeat(5,1fr);gap:4px} article{border:1px solid #bbb;padding:5px} article span{margin-left:6px;overflow-wrap:anywhere}</style>
<div id="root"></div><script type="module" src="${route}"></script>` : readFileSync(new URL(tablePage, import.meta.url), 'utf8')
  .replace(`src="${scriptPath}"`, `src="${route}"`).replace(`src='${scriptPath}'`, `src="${route}"`)
  .replace('</head>', `${mode === 'measure' ? '<style>table.test-data{display:none!important}</style>' : ''}</head>`);
const css = suite === 'table' ? readFileSync(new URL('../../../../css/currentStyle.css', import.meta.url)) : null;
const server = createServer((req, res) => {
  if (req.url === '/') {
    return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8',
      'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'none'" }).end(html);
  }
  if (req.url === route && bundle) return res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }).end(
    Buffer.concat([Buffer.from("performance.mark('sync:boot:start');\n"), bundle, Buffer.from("\nperformance.mark('sync:boot:end');")]));
  if (req.url === '/css/currentStyle.css' && css) return res.writeHead(200, { 'content-type': 'text/css' }).end(css);
  return res.writeHead(404).end();
});
if (bundle) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
}

let browser;
try {
  browser = await startBrowser({ headless: true, chromeBinaryPath: '/usr/bin/google-chrome', browser: 'chrome' });
  const page = await browser.newPage();
  const version = await browser.version();
  const processInfo = browser.process();
  assert.ok(processInfo.spawnargs.every(arg => !/^--(?:no-sandbox|disable-setuid-sandbox|disable-seccomp-filter-sandbox)(?:=|$)/.test(arg)));
  assert.equal(readFileSync(`/proc/${processInfo.pid}/cgroup`, 'utf8'), readFileSync('/proc/self/cgroup', 'utf8'));
  if (mode === 'sandbox') {
    await page.goto('chrome://sandbox');
    const text = await page.evaluate(() => document.body.innerText);
    console.log(text);
    for (const label of ['PID namespaces', 'Network namespaces', 'Seccomp-BPF sandbox']) assert.match(text, new RegExp(`${label}\\s+Yes`));
    console.log('RESULT', JSON.stringify({ mode, browser: version, node: process.version }));
  } else {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    if (mode === 'measure') await page.tracing.start({ screenshots: false, categories: ['blink.user_timing', ...(suite === 'table' ? ['devtools.timeline'] : [])] });
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.evaluate(suite === 'inventory' ? inventory : table, { parity: mode === 'parity', warmup, samples });
    assert.deepEqual(errors, []);
    const times = {};
    if (mode === 'measure') {
      const { traceEvents } = JSON.parse(Buffer.from(await page.tracing.stop()).toString('utf8'));
      const marks = traceEvents.filter(e => e.cat === 'blink.user_timing' && e.name.startsWith('sync:'));
      const rendering = traceEvents.filter(e => ['Layout', 'UpdateLayoutTree', 'Paint'].includes(e.name));
      const index = new Map(marks.map(e => [e.name, e]));
      assert.equal(index.size, marks.length, 'marcas repetidas');
      for (const [name, start] of index) {
        if (!name.endsWith(':start')) continue;
        const end = index.get(name.replace(/:start$/, ':end'));
        assert.ok(end && end.pid === start.pid && end.tid === start.tid && end.ts >= start.ts, name);
        const key = name.split(':').at(-2);
        if (key !== 'boot') assert.ok(!rendering.some(e => e.pid === start.pid && e.tid === start.tid &&
          e.ts < end.ts && e.ts + (e.dur ?? 0) > start.ts), `renderizado dentro de ${name}`);
        (times[key] ??= []).push(end.ts - start.ts);
      }
      assert.equal(index.size, 2 * Object.values(times).reduce((n, values) => n + values.length, 0));
    }
    console.log('RESULT', JSON.stringify({ mode, suite, page: pageKind, browser: version, node: process.version, warmup, samples, times,
      sha256: createHash('sha256').update(bundle).digest('hex') }));
  }
} finally {
  try { await browser?.close(); } finally { if (bundle) server.close(); }
}
