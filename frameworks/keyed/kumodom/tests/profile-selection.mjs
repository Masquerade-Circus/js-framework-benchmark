import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, cp, mkdtemp, readFile, rm, symlink } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const root = fileURLToPath(new URL("../", import.meta.url));
const scratch = fileURLToPath(new URL("../../../../tmp/kumodom-cdp-", import.meta.url));
const requireFromWebdriver = createRequire(new URL("../../../../webdriver-ts/package.json", import.meta.url));
const { chromium } = requireFromWebdriver("playwright");
assert.ok(process.env.CHROME_BINARY, "Set CHROME_BINARY to the executable for the isolated test browser");

// Build the consumer with the normal production command, without editing the application entry.
const workdir = await mkdtemp(scratch);
let browser;
try {
  for (const file of ["package.json", "tsconfig.json", "build.mts"]) {
    await copyFile(join(root, file), join(workdir, file));
  }
  await cp(join(root, "src"), join(workdir, "src"), { recursive: true });
  await symlink(join(root, "node_modules"), join(workdir, "node_modules"));
  await copyFile(join(root, "tests/panels.tsx"), join(workdir, "src/main.tsx"));
  await promisify(execFile)("npm", ["run", "build-prod"], { cwd: workdir });
  const bundle = await readFile(join(workdir, "dist/main.js"), "utf8");

  // Locate the keyed lookup and the fixed collector's row visit in the production script.
  // Fail if either probe becomes ambiguous. The accessor below positively calibrates the row counter.
  const lookups = [...bundle.matchAll(/(\w+)\.scope\.keys\.get\((\w+)\)/g)];
  const visits = [...bundle.matchAll(/(\w+)=\w+\(\w+\[\w+\],(\w+),(\w+)\);(?:if\()?\2\[\3\+\w+\]=\1/g)];
  assert.equal(lookups.length, 1, "Could not identify the certified lookup in the bundle");
  assert.equal(visits.length, 1, "Could not identify the row visit in the bundle");
  const [lookup] = lookups;
  const [visit] = visits;
  const lines = bundle.slice(0, lookup.index).split("\n");

  browser = await chromium.launch({
    executablePath: process.env.CHROME_BINARY,
    args: ["--disable-background-networking", "--disable-component-update", "--host-resolver-rules=MAP * ~NOTFOUND"],
    headless: true,
    timeout: 15_000,
    handleSIGINT: false,
    handleSIGTERM: false,
    handleSIGHUP: false,
  });
  const context = await browser.newContext({ serviceWorkers: "block" });
  const origin = "http://127.0.0.1";
  const url = `${origin}/fixture.js`;
  await context.route("**/*", (route) => {
    switch (route.request().url()) {
      case `${origin}/`:
        return route.fulfill({ contentType: "text/html", body: '<!doctype html><div id="host"></div>' });
      case url:
        return route.fulfill({ contentType: "text/javascript", body: bundle });
      default:
        return route.abort();
    }
  });
  const page = await context.newPage();
  await page.goto(origin, { timeout: 10_000 });
  const cdp = await context.newCDPSession(page);
  await cdp.send("Debugger.enable");
  await cdp.send("Debugger.setBreakpointByUrl", {
    url,
    lineNumber: lines.length - 1,
    columnNumber: lines.at(-1).length,
  });
  let hits = [];
  let probeError = null;
  cdp.on("Debugger.paused", async ({ callFrames: [{ callFrameId }] }) => {
    try {
      const { result, exceptionDetails } = await cdp.send("Debugger.evaluateOnCallFrame", {
        callFrameId,
        expression: `[${lookup[1]}.scope.keys.size, ${lookup[2]}]`,
        returnByValue: true,
        throwOnSideEffect: true,
      });
      assert.ok(!exceptionDetails, exceptionDetails?.exception?.description);
      hits.push(result.value);
    } catch (error) {
      probeError = error;
    } finally {
      await cdp.send("Debugger.resume");
    }
  });
  await cdp.send("Profiler.enable");
  await cdp.send("Profiler.startPreciseCoverage", { callCount: true, detailed: true });

  async function record(stage) {
    if (probeError) {
      throw probeError;
    }
    const { result } = await cdp.send("Profiler.takePreciseCoverage");
    const script = result.find((entry) => entry.url === url);
    assert.ok(script, "No coverage for the production fixture");
    const narrowest = script.functions.flatMap((fn) => fn.ranges)
      .filter((range) => range.startOffset <= visit.index && visit.index < range.endOffset)
      .sort((a, b) => (a.endOffset - a.startOffset) - (b.endOffset - b.startOffset))[0];
    // CDP omits functions that were not entered since the previous sample.
    // Mount and accessor fallback positively calibrate the probe.
    const rowVisits = narrowest?.count ?? 0;
    const byRegion = { panels: [], summary: [] };
    for (const [size, key] of hits) {
      assert.ok(size === 10_000 || size === 2, `Unexpected index size: ${size}`);
      byRegion[size === 10_000 ? "panels" : "summary"].push(key);
    }
    hits = [];
    console.log(JSON.stringify({ stage, rowVisits, lookups: byRegion }));
    return { rowVisits, ...byRegion };
  }

  const fixture = await page.evaluateHandle(async (moduleURL) => {
    const { mountFrozenPanels } = await import(moduleURL);
    return mountFrozenPanels({ target: "#host", size: 10_000 });
  }, url);
  assert.deepEqual(await record("mount"), { rowVisits: 10_002, panels: [], summary: [] });
  for (const [stage, key, expectedKeys] of [
    ["absent-to-mounted", 2, [0, 2]],
    ["mounted-to-mounted", 9_999, [2, 9_999]],
    ["same-key", 9_999, []],
  ]) {
    const selected = await fixture.evaluate(({ state }, requested) => {
      state.requested = requested;
      document.querySelector("#activate").click();
      return Number(document.querySelector("#frozen-panels [aria-current=true]").dataset.panel);
    }, key);
    assert.equal(selected, key);
    assert.deepEqual(await record(stage), { rowVisits: 0, panels: expectedKeys, summary: expectedKeys });
  }
  await fixture.evaluate(({ app, state }) => {
    Object.defineProperty(state, "active", { get: () => 2 });
    app.update();
  });
  assert.deepEqual(await record("accessor-fallback"), { rowVisits: 10_002, panels: [], summary: [] });
  await cdp.send("Profiler.stopPreciseCoverage");
  await cdp.detach();
} finally {
  await browser?.close();
  await rm(workdir, { recursive: true, force: true });
}
