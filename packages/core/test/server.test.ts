import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createGrid,
  type DataSource,
  type DataSourceParams,
  type Grid,
  type GridOptions,
} from '../src';

interface Row {
  id: number;
  name: string;
  qty: number;
}

const ALL: Row[] = Array.from({ length: 95 }, (_, i) => ({
  id: i + 1,
  name: `R${String(i + 1).padStart(2, '0')}`,
  qty: (i * 7) % 10,
}));

/** A fake server: sorts and filters (gt / in / quick filter) like a real API would. */
function server(options: { count?: boolean; fail?: (p: DataSourceParams) => boolean } = {}) {
  const calls: DataSourceParams[] = [];
  const source: DataSource<Row> = {
    getRows(p) {
      calls.push(p);
      if (options.fail?.(p)) return Promise.reject(new Error('boom'));
      let rows = ALL.map((r) => ({ ...r }));
      const q = p.filter.qty;
      if (q?.op === 'gt') rows = rows.filter((r) => r.qty > Number(q.value));
      if (q?.op === 'in') rows = rows.filter((r) => q.values!.includes(r.qty));
      if (p.quickFilter) rows = rows.filter((r) => r.name.includes(p.quickFilter));
      const s = p.sort[0];
      if (s) {
        const k = s.colId as keyof Row;
        rows.sort((a, b) => (a[k] < b[k] ? -1 : a[k] > b[k] ? 1 : 0) * (s.dir === 'desc' ? -1 : 1));
      }
      return Promise.resolve({
        rows: rows.slice(p.startRow, p.endRow),
        rowCount: options.count === false ? undefined : rows.length,
        totals: { qty: rows.reduce((t, r) => t + r.qty, 0) },
      });
    },
  };
  return { source, calls };
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(source: DataSource<Row>, options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [{ field: 'name' }, { field: 'qty', type: 'number', aggregate: 'sum' }],
    getRowId: (r) => r.id,
    dataSource: source,
    serverBlockSize: 10,
    rowNumbers: true,
    ...options,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

/** Lets pending data source answers arrive (they chain a few promises). */
const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
const loadAll = async () => {
  for (let i = 0; i < 10; i++) await settle();
};
const cellText = (r: number, c: number) =>
  host.querySelector(`.gn-body .gn-row[data-r="${r}"] .gn-cell[data-c="${c}"]`)?.textContent;
const nodeAt = (i: number) => grid.getNodeAt(i)!;

describe('data source', () => {
  it('loads the blocks in view, with placeholders until they come', async () => {
    const { source, calls } = server();
    grid = make(source);
    expect(nodeAt(0).loading).toBe(true);
    expect(host.querySelector('.gn-skeleton')).not.toBeNull();
    await loadAll();
    // ~36 rows in view (30 + buffer) → blocks 0–3, two at a time
    expect(calls.map((c) => c.startRow)).toEqual([0, 10, 20, 30]);
    expect(grid.getDisplayedRowCount()).toBe(95);
    expect(cellText(0, 1)).toBe('R01');
    expect(cellText(0, 0)).toBe('1');
    expect(nodeAt(40).loading).toBe(true);
    expect(host.querySelector('.gn-footer')!.textContent).toContain(
      String(ALL.reduce((t, r) => t + r.qty, 0)),
    );
  });

  it('sends sort, filters and quick filter, and reloads from the top', async () => {
    const { source, calls } = server();
    grid = make(source);
    await loadAll();
    calls.length = 0;
    grid.setSortModel([{ colId: 'qty', dir: 'desc' }]);
    grid.setColumnFilter('qty', { op: 'gt', value: 5 });
    await loadAll();
    // the request for the sort alone was overtaken before it went out
    expect(calls.every((c) => c.filter.qty)).toBe(true);
    expect(calls.find((c) => c.filter.qty)).toMatchObject({
      startRow: 0,
      sort: [{ colId: 'qty', dir: 'desc' }],
      filter: { qty: { op: 'gt', value: 5 } },
    });
    expect(nodeAt(0).data.qty).toBe(9);
    expect(grid.getDisplayedRowCount()).toBe(ALL.filter((r) => r.qty > 5).length);
    grid.setQuickFilter('R1');
    await loadAll();
    expect(calls.at(-1)!.quickFilter).toBe('R1');
    expect(grid.getDisplayedRows().every((r) => r.name.includes('R1'))).toBe(true);
  });

  it('drops answers that come after the query changed', async () => {
    const { source } = server();
    const slow: DataSource<Row> = {
      getRows: (p) => new Promise((done) => setTimeout(() => done(source.getRows(p)), 5)),
    };
    vi.useFakeTimers();
    try {
      grid = make(slow);
      await settle();
      grid.setSortModel([{ colId: 'name', dir: 'desc' }]);
      await settle();
      await vi.advanceTimersByTimeAsync(50);
      await loadAll();
      expect(nodeAt(0).data.name).toBe('R95');
    } finally {
      vi.useRealTimers();
    }
  });

  it('finds the end itself without a row count', async () => {
    const { source } = server({ count: false });
    grid = make(source, { serverBlockSize: 40 });
    await loadAll();
    expect(grid.getDisplayedRowCount()).toBe(80); // 40 loaded + one more block to come
    grid.elements.scroller.scrollTop = 60 * 34;
    grid.refresh();
    await loadAll();
    expect(grid.getDisplayedRowCount()).toBe(95);
  });

  it('edits loaded rows, keeps the edits across reloads and saves them', async () => {
    const { source, calls } = server();
    const onSave = vi.fn(async () => undefined);
    grid = make(source, { editable: true, onSave });
    await loadAll();
    grid.setValue(3, 'name', 'changed');
    grid.setSortModel([{ colId: 'name', dir: 'asc' }]);
    await loadAll();
    expect(grid.getChanges().changed).toEqual([{ id: 3, name: 'changed', qty: ALL[2].qty }]);
    expect(grid.getNode(3)!.state).toBe('changed');
    expect(nodeAt(grid.getDisplayedRowCount() - 1).loading).toBe(true); // not loaded down there

    grid.addRows([{ id: 500, name: 'new', qty: 1 }]);
    expect(nodeAt(0).id).toBe('500'); // new rows go on top
    expect(grid.getFocusedCell()?.rowId).toBe('500');

    calls.length = 0;
    const result = await grid.save();
    expect(result.ok).toBe(true);
    expect(onSave).toHaveBeenCalled();
    await loadAll();
    expect(calls.length).toBeGreaterThan(0); // reloaded after the save
    expect(grid.hasChanges()).toBe(false);
  });

  it('keeps placeholders out of selection, export and editing', async () => {
    const { source } = server();
    grid = make(source, { editable: true, checkboxColumn: true });
    await loadAll();
    grid.selectAll();
    expect(grid.getSelectedRows()).toHaveLength(40);
    expect(nodeAt(60).selected).toBe(false);
    expect(grid.getCsv().split('\n')).toHaveLength(41);
    grid.setFocusedCell(60, 'name');
    expect(grid.startEditing()).toBe(false);
  });

  it('reports failures and loads again on refresh', async () => {
    let fail = true;
    const { source } = server({ fail: () => fail });
    grid = make(source);
    const onError = vi.fn();
    grid.on('rowsLoadError', onError);
    await loadAll();
    expect(onError).toHaveBeenCalled();
    expect(host.querySelector('.gn-status-chip')!.textContent).toBe('Could not load rows');
    fail = false;
    grid.refreshServerRows();
    await loadAll();
    expect(nodeAt(0).loading).toBeFalsy();
    expect((host.querySelector('.gn-status-chip') as HTMLElement).hidden).toBe(true);
  });

  it('pages through server rows, and lists filterValues in the filter popup', async () => {
    const { source, calls } = server();
    grid = make(source, {
      pagination: true,
      pageSize: 20,
      columns: [{ field: 'name' }, { field: 'qty', type: 'number', filterValues: [0, 1, 2, 3] }],
    });
    await loadAll();
    expect(grid.getPageCount()).toBe(5);
    calls.length = 0;
    grid.setPage(4);
    await loadAll();
    expect(calls.map((c) => c.startRow)).toEqual([80, 90]);
    expect(nodeAt(0).data.name).toBe('R81');

    host.querySelector<HTMLElement>('.gn-header-leaf[data-col-id="name"] .gn-filter-btn')!.click();
    expect(host.querySelector<HTMLElement>('.gn-fm-list')!.hidden).toBe(true);
    grid.closeFilterMenu();
    host.querySelector<HTMLElement>('.gn-header-leaf[data-col-id="qty"] .gn-filter-btn')!.click();
    const labels = [...host.querySelectorAll('.gn-fm-list .gn-fm-label')].map((l) => l.textContent);
    expect(labels).toEqual(['0', '1', '2', '3']);
    host.querySelector<HTMLInputElement>('.gn-fm-list .gn-fm-item input')!.click(); // untick 0
    host.querySelector<HTMLElement>('.gn-fm-apply')!.click();
    await loadAll();
    expect(calls.at(-1)!.filter.qty).toEqual({ op: 'in', values: [1, 2, 3] });
  });
});
