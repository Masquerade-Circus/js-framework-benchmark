import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [checkout, output] = process.argv.slice(2);
if (process.argv.length !== 4 || !checkout || !output) {
  throw new Error('Uso: node build-inventory.mjs <directorio-del-framework> <directorio-de-salida-nuevo>');
}
const source = resolve(checkout);
const require = createRequire(join(source, 'build.mts'));
const { build } = require('esbuild');
// Historical controls use their own compiler and directive syntax.
const current = existsSync(join(source, 'axiu-plugin.mts'));
const { plugin, runtime, repeat } = current
  ? { plugin: (await import(pathToFileURL(join(source, 'axiu-plugin.mts')))).axiuPlugin, runtime: 'src/axiu.ts', repeat: 'ax-for' }
  : { plugin: (await import(pathToFileURL(join(source, 'kumodom-plugin.mts')))).kumodomPlugin, runtime: 'src/kumodom.ts', repeat: 'k-for' };
const data = Array.from({ length: 1800 }, (_, i) => `{code:"EQ-${i + 1}",status:"Ready"}`).join(',\n');
const floor = [1210, 19, 777, 44, 1500, 56, 132, 83, 105, 113, 164]
  .map(i => `devices[${i}].status += "!";`).join('\n');
mkdirSync(output);
const entry = resolve(output, 'inventory.tsx');
const runtimePath = join(source, runtime);
const namedUpdate = current && /^export function update\(/m.test(readFileSync(runtimePath, 'utf8'));
writeFileSync(entry, `import { mount${namedUpdate ? ', update' : ''} } from ${JSON.stringify(runtimePath)};
type Device = { code: string; status: string };
const devices: Device[] = [${data}];
const external = [{code: 'Other', status: 'Available'}];
let selected = false;
function receiveBackroomFeed() {
  devices[1210].status += '#';
  devices[7].status += '#';
}
function receiveFloorFeed() { ${floor} }
function updatePartnerFeed(rows: Device[]) { rows[0].status += ' · checked'; }
function Inventory() {
  return <main>
    <h1>Inventario de equipos</h1>
    <button id="refresh" onclick={() => { receiveFloorFeed(); }}>Recibir actualización</button>
    <button id="partner" onclick={() => { selected = !selected; }}>Cambiar vista del proveedor</button>
    <output id="view">{selected ? 'Proveedor' : 'Inventario'}</output>
    <section id="inventory" ${repeat}={devices}>
      {(device: Device) => <article key={device.code} data-device={device.code}><strong>{device.code}</strong><span>{device.status}</span></article>}
    </section>
    <aside id="external" ${repeat}={external}>
      {(device: Device) => <article key={device.code}><span>{device.status}</span></article>}
    </aside>
  </main>;
}
${namedUpdate ? "mount('#root', Inventory);" : "const app = mount('#root', Inventory); const update = () => app.update();"}
Object.assign(window, { update, receiveBackroomFeed, updatePartner: () => updatePartnerFeed(external) });
`, { flag: 'wx' });
await build({ absWorkingDir: source, entryPoints: [entry], outfile: resolve(output, 'inventory.js'),
  tsconfig: join(source, 'tsconfig.json'), format: 'esm', bundle: true, minify: true, plugins: [plugin] });
