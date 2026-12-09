export function table({ parity, warmup, samples }) {
  const body = document.querySelector('table.test-data tbody');
  const buttons = Object.fromEntries(['run', 'runlots', 'add', 'update', 'clear', 'swaprows']
    .map(id => [id, document.getElementById(id)]));
  let nextId = 1;
  const rows = () => Array.from(body.rows);
  const id = row => Number(row?.cells[0].textContent);
  const label = row => row.cells[1].textContent;
  const requireState = (ok, action) => { if (!ok) throw new Error(`${action}: estado inesperado en la tabla`); };
  function newRows({ count, action }) {
    const actual = rows();
    requireState(actual.length === count && actual.every((row, i) =>
      id(row) === nextId + i && row.cells.length === 4 && label(row).length > 0), action);
    nextId += count;
    return actual;
  }
  const rounds = parity ? 2 : warmup + samples;
  for (let i = 0; i < rounds; i++) {
    const timed = !parity && i >= warmup;
    function click({ action, target }) {
      const start = `sync:${i}:${action}:start`, end = `sync:${i}:${action}:end`;
      if (timed) performance.mark(start);
      target.click();
      if (timed) performance.mark(end);
    }
    requireState(body.rows.length === 0, 'inicio');
    click({ action: '01_run1k', target: buttons.run });
    if (parity) newRows({ count: 1000, action: '01_run1k' });
    click({ action: '02_replace1k', target: buttons.run });
    const initial = parity ? newRows({ count: 1000, action: '02_replace1k' }) : null;
    const labels = initial?.map(label);
    click({ action: '03_update10th1k_x16', target: buttons.update });
    if (parity) requireState(initial.every((row, index) => body.rows[index] === row &&
      label(row) === labels[index] + (index % 10 === 0 ? ' !!!' : '')), '03_update10th1k_x16');

    body.rows[4].cells[1].firstElementChild.click(); // Set the previous selection, outside the interval.
    const selected = body.rows[1];
    click({ action: '04_select1k', target: selected.cells[1].firstElementChild });
    if (parity) requireState(selected.classList.contains('danger') && body.querySelectorAll('tr.danger').length === 1, '04_select1k');
    click({ action: '05_swap1k', target: buttons.swaprows });
    if (parity) {
      [initial[1], initial[998]] = [initial[998], initial[1]];
      requireState(initial.every((row, index) => body.rows[index] === row), '05_swap1k');
    }
    const removed = body.rows[3];
    click({ action: '06_remove-one-1k', target: removed.cells[2].querySelector('span') });
    if (parity) {
      initial.splice(3, 1);
      requireState(!removed.isConnected && body.rows.length === 999 &&
        initial.every((row, index) => body.rows[index] === row), '06_remove-one-1k');
    }

    buttons.clear.click();
    click({ action: '07_create10k', target: buttons.runlots });
    if (parity) newRows({ count: 10000, action: '07_create10k' });
    requireState(body.rows.length === 10000, '07_create10k');
    buttons.run.click();
    const prefix = parity ? newRows({ count: 1000, action: 'preparación de 08' }) : null;
    click({ action: '08_create1k-after1k_x2', target: buttons.add });
    if (parity) {
      const actual = rows();
      requireState(actual.length === 2000 && prefix.every((row, index) => actual[index] === row) &&
        actual.slice(1000).every((row, index) => id(row) === nextId + index), '08_create1k-after1k_x2');
      nextId += 1000;
    }
    requireState(body.rows.length === 2000, '08_create1k-after1k_x2');
    buttons.run.click();
    if (parity) newRows({ count: 1000, action: 'preparación de 09' });
    click({ action: '09_clear1k_x8', target: buttons.clear });
    requireState(body.rows.length === 0, '09_clear1k_x8');
  }
}
