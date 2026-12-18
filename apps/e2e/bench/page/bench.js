// A grid of ROWS rows (query ?rows=, default 1,000,000) and COLS columns (?cols=, default 6),
// and window.bench.scroll(kind, frames), which scrolls one step per frame and returns the time
// between frames. Driven by bench/frames.spec.ts.
/* global GridNova, document, window, location, requestAnimationFrame, performance, URLSearchParams, MutationObserver */
(() => {
  const q = new URLSearchParams(location.search);
  const ROWS = Number(q.get('rows') ?? 1_000_000);
  const EXTRA = Math.max(0, Number(q.get('cols') ?? 6) - 6);
  const names = ['An', 'Bình', 'Chi', 'Dũng', 'Giang', 'Hà', 'Khoa', 'Linh', 'Minh', 'Nam'];
  const regions = ['North', 'South', 'East', 'West'];
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const t0 = performance.now();
  const rows = new Array(ROWS);
  for (let i = 0; i < ROWS; i++) {
    const row = {
      id: i + 1,
      customer: `${names[Math.floor(rnd() * 10)]} ${Math.floor(rnd() * 1000)}`,
      region: regions[Math.floor(rnd() * 4)],
      qty: 1 + Math.floor(rnd() * 20),
      price: Math.round(rnd() * 200000) / 100,
      date: new Date(2026, Math.floor(rnd() * 12), 1 + Math.floor(rnd() * 28)),
    };
    for (let c = 0; c < EXTRA; c++) row[`x${c}`] = Math.floor(rnd() * 10000);
    rows[i] = row;
  }
  const t1 = performance.now();
  const columns = [
    { field: 'id', header: 'Id', type: 'number', width: 90, pinned: 'left' },
    { field: 'customer', header: 'Customer' },
    { field: 'region', header: 'Region', type: 'select', options: regions },
    { field: 'qty', header: 'Qty', type: 'number', aggregate: 'sum' },
    { field: 'price', header: 'Price', type: 'number', aggregate: 'avg' },
    { field: 'date', header: 'Date', type: 'date' },
  ];
  for (let c = 0; c < EXTRA; c++) columns.push({ field: `x${c}`, type: 'number', width: 110 });
  const grid = GridNova.createGrid(document.getElementById('grid'), {
    columns,
    rowData: rows,
    getRowId: (r) => r.id,
    fitColumns: EXTRA === 0,
  });
  const t2 = performance.now();
  const scroller = document.querySelector('.gn-scroller');
  const frame = () => new Promise((r) => requestAnimationFrame(r));

  window.bench = {
    rows: ROWS,
    dataMs: t1 - t0,
    createMs: t2 - t1,
    grid,
    /**
     * One step per frame: `smooth` 100 px down, `fling` 3,000 px, `jump` to a random place,
     * `sideways` 120 px right. Returns the milliseconds between frames.
     */
    async scroll(kind, frames) {
      scroller.scrollTop = 0;
      scroller.scrollLeft = 0;
      await frame();
      await frame();
      const max = scroller.scrollHeight - scroller.clientHeight;
      const maxLeft = scroller.scrollWidth - scroller.clientWidth;
      let r = 11;
      const next = () => (r = (r * 16807) % 2147483647) / 2147483647;
      const gaps = [];
      // frames where the row at the top of the view was not drawn yet (a blank flash)
      let misses = 0;
      const rowHeight = grid.getNodeAt(0)
        ? scroller.querySelector('.gn-row')?.offsetHeight || 34
        : 34;
      let last = await frame();
      for (let i = 0; i < frames; i++) {
        if (kind === 'smooth') scroller.scrollTop = Math.min(max, scroller.scrollTop + 100);
        else if (kind === 'fling') scroller.scrollTop = (scroller.scrollTop + 3000) % max;
        else if (kind === 'jump') scroller.scrollTop = Math.floor(next() * max);
        else scroller.scrollLeft = (scroller.scrollLeft + 120) % Math.max(1, maxLeft);
        const now = await frame();
        gaps.push(now - last);
        last = now;
        const top = Math.floor(scroller.scrollTop / rowHeight);
        if (!scroller.querySelector(`.gn-pane-center .gn-row[data-r="${top}"]`)) misses++;
      }
      return { gaps, misses };
    },
    /**
     * A server push each frame: `applyTransaction` with new prices for `count` rows in view,
     * the grid sorted by `sort` (a column id) or not, and grouped by region (every group open)
     * with `grouped`. Returns the milliseconds between frames, the time of each
     * `applyTransaction` call and how many row elements were built.
     */
    async push(frames, count = 20, sort = null, grouped = false) {
      grid.setSortModel(sort ? [{ colId: sort, dir: 'asc' }] : []);
      if (grouped) {
        grid.setGroupBy(['region']);
        grid.expandAll();
      }
      scroller.scrollTop = 0;
      await frame();
      await frame();
      let r = 5;
      const next = () => (r = (r * 16807) % 2147483647) / 2147483647;
      const ids = [];
      // the data rows in view (a grouped list starts with a group row)
      for (let i = 0; ids.length < 20; i++) {
        const node = grid.getNodeAt(i);
        if (!node.group) ids.push(node.id);
      }
      let built = 0;
      const watch = new MutationObserver((list) => {
        for (const m of list)
          for (const n of m.addedNodes) if (n.classList?.contains('gn-row')) built++;
      });
      watch.observe(document.getElementById('grid'), { childList: true, subtree: true });
      const gaps = [];
      const calls = [];
      let last = await frame();
      for (let i = 0; i < frames; i++) {
        const update = [];
        for (let k = 0; k < count; k++)
          update.push({
            id: ids[Math.floor(next() * ids.length)],
            price: Math.round(next() * 1e5) / 100,
          });
        const t = performance.now();
        grid.applyTransaction({ update });
        calls.push(performance.now() - t);
        const now = await frame();
        gaps.push(now - last);
        last = now;
      }
      watch.disconnect();
      grid.setSortModel([]);
      if (grouped) grid.setGroupBy([]);
      return { gaps, calls, built };
    },
  };
  window.benchReady = true;
})();
