export function inventory({ parity, warmup, samples }) {
  const list = document.querySelector('#inventory');
  const rows = Array.from(list.children);
  const texts = rows.map(row => row.querySelector('span').firstChild);
  const external = document.querySelector('#external article span').firstChild;
  const view = document.querySelector('#view').firstChild;
  const refresh = document.querySelector('#refresh');
  const partner = document.querySelector('#partner');
  const floor = [19, 44, 56, 83, 105, 113, 132, 164, 777, 1210, 1500];
  const backroom = [7, 1210];
  const observer = parity ? new MutationObserver(() => {}) : null;
  observer?.observe(document.querySelector('#root'), { subtree: true, childList: true, characterData: true, attributes: true });
  const expected = rows.map(() => 'Ready');
  let selected = false;
  let supplier = 'Available';
  let pendingSupplier = supplier;

  function verify({ action, targets = [] }) {
    if (rows.length !== 1800 || list.children.length !== rows.length || !rows.every((row, i) =>
      list.children[i] === row && row.dataset.device === `EQ-${i + 1}` && row.querySelector('span').firstChild === texts[i] &&
      texts[i].nodeValue === expected[i])) throw new Error(`${action}: identidad, orden o estado del inventario`);
    if (external.nodeValue !== supplier || view.nodeValue !== (selected ? 'Proveedor' : 'Inventario')) {
      throw new Error(`${action}: estado del proveedor`);
    }
    const records = observer?.takeRecords();
    if (records && (records.length !== targets.length ||
      records.some(record => record.type !== 'characterData') || targets.some(target => records.filter(r => r.target === target).length !== 1) ||
      records.filter(record => list.contains(record.target)).some((record, i) => record.target !== targets[i]))) {
      throw new Error(`${action}: mutaciones inesperadas o fuera de orden`);
    }
  }

  const actions = [
    ['refresh', () => refresh.click(), () => { for (const i of floor) expected[i] += '!'; }, floor.map(i => texts[i])],
    ['select', () => partner.click(), () => { selected = !selected; }, [view]],
    ['private-feed', () => window.receiveBackroomFeed(), () => {}, []],
    ['apply-private', () => window.app.update(), () => { for (const i of backroom) expected[i] += '#'; }, backroom.map(i => texts[i])],
    ['opaque-feed', () => window.updatePartner(), () => { pendingSupplier += ' · checked'; }, []],
    ['apply-opaque', () => partner.click(), () => { supplier = pendingSupplier; selected = !selected; }, [view, external]],
  ];
  verify({ action: 'mount' });
  const rounds = parity ? 2 : warmup + samples;
  for (let i = 0; i < rounds; i++) {
    const timed = !parity && i >= warmup;
    if (timed) performance.mark(`sync:${i}:sequence:start`);
    for (const [action, run, expect, targets] of actions) {
      const start = `sync:${i}:${action}:start`, end = `sync:${i}:${action}:end`;
      if (timed) performance.mark(start);
      run();
      if (timed) performance.mark(end);
      if (parity) { expect(); verify({ action, targets }); }
    }
    if (timed) performance.mark(`sync:${i}:sequence:end`);
  }
  if (!parity) for (let i = 0; i < rounds; i++) for (const [, , expect] of actions) expect();
  verify({ action: 'final' });
  if (parity) {
    window.app.update();
    verify({ action: 'update sin cambios' });
    observer.disconnect();
  }
}
