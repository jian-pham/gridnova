import { afterEach, describe, expect, it } from 'vitest';
import {
  createGrid,
  type DataSource,
  type DataSourceParams,
  type Grid,
  type GridOptions,
} from '../src';

interface Row {
  id: number;
  region: string;
  product: string;
  qty: number;
  count?: number;
}

const REGIONS = ['East', 'North', 'South'];
const PRODUCTS = ['Ink', 'Pens'];
const ALL: Row[] = Array.from({ length: 60 }, (_, i) => ({
  id: i + 1,
  region: REGIONS[i % 3],
  product: PRODUCTS[i % 2],
  qty: i + 1,
}));

/** A fake server that groups like `GROUP BY` when the grid asks for a group level. */
function server() {
  const calls: DataSourceParams[] = [];
  const source: DataSource<Row> = {
    getRows(p) {
      calls.push(p);
      let rows = ALL.filter((r) =>
        p.groupKeys.every((k, i) => r[p.groupBy[i] as 'region' | 'product'] === k),
      );
      const q = p.filter.qty;
      if (q?.op === 'gt') rows = rows.filter((r) => r.qty > Number(q.value));
      const dir = p.sort.find((s) => s.colId === 'qty')?.dir === 'desc' ? -1 : 1;
      if (p.groupKeys.length < p.groupBy.length) {
        const col = p.groupBy[p.groupKeys.length] as 'region' | 'product';
        const groups = new Map<string, Row>();
        for (const r of rows) {
          const g = groups.get(r[col]) ?? { id: 0, region: '', product: '', qty: 0, count: 0 };
          g[col] = r[col];
          g.qty += r.qty;
          g.count! += 1;
          groups.set(r[col], g);
        }
        const list = [...groups.values()].sort((a, b) => (a[col] < b[col] ? -1 : 1));
        return { rows: list.slice(p.startRow, p.endRow), rowCount: list.length };
      }
      rows = [...rows].sort((a, b) => (a.qty - b.qty) * dir);
      return {
        rows: rows.slice(p.startRow, p.endRow),
        rowCount: rows.length,
        totals: { qty: rows.reduce((t, r) => t + r.qty, 0) },
      };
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
    columns: [
      { field: 'region' },
      { field: 'product' },
      { field: 'qty', type: 'number', aggregate: 'sum' },
    ],
    getRowId: (r) => r.id,
    dataSource: source,
    groupBy: ['region'],
    getChildCount: (r) => r.count,
    serverBlockSize: 10,
    ...options,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const loadAll = async () => {
  for (let i = 0; i < 200; i++) await Promise.resolve();
};
const shown = () =>
  Array.from({ length: grid.getDisplayedRowCount() }, (_, i) => grid.getNodeAt(i)!).map((n) =>
    n.loading ? '…' : n.group ? `[${n.group.label} ${n.group.leafCount}]` : `${n.data.id}`,
  );

describe('data source with groupBy', () => {
  it('loads group rows, then a group’s rows when it opens', async () => {
    const { source, calls } = server();
    grid = make(source);
    await loadAll();
    expect(calls[0]).toMatchObject({ groupBy: ['region'], groupKeys: [] });
    expect(shown()).toEqual(['[East 20]', '[North 20]', '[South 20]']);
    const north = grid.getNodeAt(1)!;
    expect(north.group!.aggregates.qty).toBe(
      ALL.filter((r) => r.region === 'North').reduce((t, r) => t + r.qty, 0),
    );
    expect(host.querySelector('.gn-body .gn-row[data-r="1"]')!.textContent).toContain('North');

    grid.toggleNode(north, true);
    // the child count sizes the list before the rows come
    expect(shown()).toEqual(['[East 20]', '[North 20]', ...Array(20).fill('…'), '[South 20]']);
    await loadAll();
    expect(calls.at(-1)).toMatchObject({ groupKeys: ['North'], startRow: 10 });
    expect(shown().slice(2, 5)).toEqual(['2', '5', '8']);
    expect(grid.getNodeAt(2)!.level).toBe(1);

    grid.toggleNode(north, false);
    expect(shown()).toEqual(['[East 20]', '[North 20]', '[South 20]']);
  });

  it('loads nested levels with the keys of the groups above', async () => {
    const { source, calls } = server();
    grid = make(source, { groupBy: ['region', 'product'] });
    await loadAll();
    grid.toggleNode(grid.getNodeAt(0)!, true);
    await loadAll();
    expect(shown()).toEqual(['[East 20]', '[Ink 10]', '[Pens 10]', '[North 20]', '[South 20]']);
    grid.toggleNode(grid.getNodeAt(2)!, true);
    await loadAll();
    expect(calls.at(-1)).toMatchObject({ groupKeys: ['East', 'Pens'] });
    expect(shown().slice(3, 6)).toEqual(['4', '10', '16']);
    expect(grid.getNodeAt(3)!.level).toBe(2);
  });

  it('keeps open groups across a new sort, and reloads their rows', async () => {
    const { source } = server();
    grid = make(source);
    await loadAll();
    grid.toggleNode(grid.getNodeAt(0)!, true);
    await loadAll();
    expect(shown()[1]).toBe('1');
    grid.setSortModel([{ colId: 'qty', dir: 'desc' }]);
    await loadAll();
    expect(shown()[0]).toBe('[East 20]');
    expect(shown()[1]).toBe('58');
    expect(grid.getState(['expanded']).expanded).toEqual([grid.getNodeAt(0)!.id]);
    grid.collapseAll();
    expect(shown()).toEqual(['[East 20]', '[North 20]', '[South 20]']);
    grid.expandAll();
    await loadAll();
    expect(shown().filter((s) => s.startsWith('['))).toHaveLength(3);
    expect(shown()).toHaveLength(63);
  });

  it('opens restored groups when they load, and edits rows inside groups', async () => {
    const { source } = server();
    grid = make(source, {
      editable: true,
      initialState: { expanded: ['__sgroup:["South"]'] },
    });
    await loadAll();
    expect(shown()[3]).toBe('3');
    grid.setValue(3, 'qty', 999);
    expect(grid.getChanges().changed).toEqual([{ ...ALL[2], qty: 999 }]);
    grid.setGroupBy([]);
    await loadAll();
    expect(grid.getNodeAt(0)!.group).toBeUndefined();
    expect(grid.hasChanges()).toBe(true); // the edit stays until saved
  });
});

describe('data source with groupTotalRow: bottom', () => {
  const total = (region: string) =>
    ALL.filter((r) => r.region === region).reduce((t, r) => t + r.qty, 0);
  const cells = (r: number) =>
    [...host.querySelectorAll<HTMLElement>(`.gn-body .gn-row[data-r="${r}"] .gn-cell`)].map(
      (c) => c.textContent,
    );

  it('draws a total row under each open group with the server’s totals', async () => {
    const { source } = server();
    grid = make(source, { groupBy: ['region', 'product'], groupTotalRow: 'bottom' });
    await loadAll();
    expect(shown()).toEqual(['[East 20]', '[North 20]', '[South 20]']);
    grid.toggleNode(grid.getNodeAt(0)!, true);
    await loadAll();
    expect(shown()).toEqual([
      '[East 20]',
      '[Ink 10]',
      '[Pens 10]',
      '[Total East 20]',
      '[North 20]',
      '[South 20]',
    ]);
    const row = grid.getNodeAt(3)!;
    expect(row.total).toBe('group');
    expect(row.parent).toBe(grid.getNodeAt(0));
    expect(row.group!.aggregates.qty).toBe(total('East'));
    // the open group leaves its totals to that row; the closed ones keep theirs
    expect(cells(0).at(-1)).toBe('');
    expect(cells(3).at(-1)).toBe(total('East').toLocaleString());
    expect(cells(4).at(-1)).toBe(total('North').toLocaleString());
    expect(host.querySelector('.gn-body .gn-row[data-r="3"]')!.classList).toContain(
      'gn-row-group-total',
    );
    // a nested open group gets its own, before its parent's
    grid.toggleNode(grid.getNodeAt(1)!, true);
    await loadAll();
    expect(shown().slice(0, 2)).toEqual(['[East 20]', '[Ink 10]']);
    expect(shown().slice(12, 15)).toEqual(['[Total Ink 10]', '[Pens 10]', '[Total East 20]']);
    // the row is the same node each pass, and goes away when the group closes
    expect(grid.getNodeAt(14)).toBe(row);
    grid.toggleNode(grid.getNodeAt(0)!, false);
    expect(shown()).toEqual(['[East 20]', '[North 20]', '[South 20]']);
    expect(cells(0).at(-1)).toBe(total('East').toLocaleString());
  });
});
