/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, describe, it } from 'vitest';
import { createGrid, type ColumnDef } from '../src';

type Row = Record<string, any>;
const N = Number(process.env.ROWS ?? 100_000);
const names = ['An', 'Bình', 'Chi', 'Dũng', 'Giang', 'Hà', 'Khoa', 'Linh', 'Minh', 'Nam'];
const regions = ['North', 'South', 'East', 'West'];

function makeRows(n: number): Row[] {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pad = (v: number) => String(v).padStart(2, '0');
  return Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    customer: `${names[Math.floor(rnd() * 10)]} ${Math.floor(rnd() * 1000)}`,
    region: regions[Math.floor(rnd() * 4)],
    qty: 1 + Math.floor(rnd() * 20),
    price: Math.round(rnd() * 200000) / 100,
    date: `2026-${pad(1 + Math.floor(rnd() * 12))}-${pad(1 + Math.floor(rnd() * 28))}`,
  }));
}

const columns: ColumnDef<Row>[] = [
  { field: 'customer', header: 'Customer' },
  { field: 'region', header: 'Region', type: 'select', options: regions },
  { field: 'qty', header: 'Qty', type: 'number', aggregate: 'sum' },
  { field: 'price', header: 'Price', type: 'number', aggregate: 'avg' },
  {
    colId: 'amount',
    header: 'Amount',
    type: 'number',
    aggregate: 'sum',
    valueGetter: (r) => r.qty * r.price,
  },
  { field: 'date', header: 'Date', type: 'date' },
];

const results: Array<{ case: string; 'median ms': number; 'min ms': number }> = [];

/** Runs `fn` a few times and records the median and the fastest run. */
function measure(name: string, fn: () => void, runs = 5): void {
  fn(); // warm up
  const times: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t = performance.now();
    fn();
    times.push(performance.now() - t);
  }
  times.sort((a, b) => a - b);
  const round = (v: number) => Math.round(v * 10) / 10;
  results.push({ case: name, 'median ms': round(times[runs >> 1]), 'min ms': round(times[0]) });
}

describe(`gridnova perf, ${N.toLocaleString()} rows`, () => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const data = makeRows(N);
  let t = performance.now();
  const grid = createGrid<Row>(host, {
    columns,
    rowData: data,
    getRowId: (r) => r.id,
    editable: true,
  });
  results.push({
    case: 'create grid',
    'median ms': Math.round(performance.now() - t),
    'min ms': 0,
  });

  it('sort', () => {
    for (const colId of ['customer', 'region', 'qty', 'amount', 'date']) {
      let flip = false;
      // alternate the direction so every run really sorts (an unchanged sort is cached)
      measure(`sort ${colId}`, () => {
        flip = !flip;
        grid.setSortModel([{ colId, dir: flip ? 'asc' : 'desc' }]);
      });
    }
    let flip = false;
    measure('sort region, then customer', () => {
      flip = !flip;
      grid.setSortModel([
        { colId: 'region', dir: 'asc' },
        { colId: 'customer', dir: flip ? 'asc' : 'desc' },
      ]);
    });
    grid.setSortModel([]);
  });

  it('load', () => {
    // replacing all rows: ids, nodes, totals and the first paint
    measure('setRowData', () => grid.setRowData(data), 3);
  });

  it('filter', () => {
    // first search pays for building the row text; typing after that reuses it
    const t0 = performance.now();
    grid.setQuickFilter('m');
    results.push({
      case: 'quick filter, first key',
      'median ms': Math.round(performance.now() - t0),
      'min ms': 0,
    });
    // keys after the first only re-check the rows that matched the key before
    const perKey: number[] = [];
    for (let run = 0; run < 5; run++) {
      grid.setQuickFilter('');
      grid.setQuickFilter('m');
      for (const q of ['mi', 'min', 'minh']) {
        const t = performance.now();
        grid.setQuickFilter(q);
        perKey.push(performance.now() - t);
      }
    }
    perKey.sort((x, y) => x - y);
    results.push({
      case: 'quick filter, next keys',
      'median ms': Math.round(perKey[perKey.length >> 1] * 10) / 10,
      'min ms': Math.round(perKey[0] * 10) / 10,
    });
    grid.setQuickFilter('');
    measure('column filter', () => {
      grid.setColumnFilter('qty', { op: 'gt', value: 10 });
      grid.setColumnFilter('qty', null);
    });
  });

  it('edit', () => {
    let v = 0;
    measure('setValue one cell', () => grid.setValue(5, 'qty', ++v % 50), 20);
    measure(
      'setValue one cell, sorted',
      () => {
        grid.setSortModel([{ colId: 'customer', dir: 'asc' }]);
        grid.setValue(7, 'price', ++v);
      },
      3,
    );
    measure(
      'cell editor open + commit',
      () => {
        grid.setFocusedCell(3, 'qty');
        grid.startEditing();
        grid.stopEditing();
      },
      20,
    );
    measure('undo', () => grid.undo(), 10);
  });

  it('group', () => {
    grid.setSortModel([]);
    measure(
      'group by region',
      () => {
        grid.setGroupBy(['region']);
        grid.setGroupBy([]);
      },
      3,
    );
    // grouping while a sort is active, then ungrouping (which re-sorts all rows)
    grid.setSortModel([{ colId: 'customer', dir: 'asc' }]);
    measure(
      'group by region, sorted',
      () => {
        grid.setGroupBy(['region']);
        grid.setGroupBy([]);
      },
      3,
    );
    grid.setSortModel([]);
  });

  it('formula', () => {
    // a formula column is parsed once, then worked out per row on every read
    grid.setColumns([
      ...columns,
      {
        colId: 'gross',
        header: 'Gross',
        type: 'number',
        aggregate: 'sum',
        formula: 'ROUND(qty * price * 1.1, 2)',
      },
    ]);
    let flip = false;
    measure('sort formula column', () => {
      flip = !flip;
      grid.setSortModel([{ colId: 'gross', dir: flip ? 'asc' : 'desc' }]);
    });
    grid.setSortModel([]);
    measure('filter formula column', () => {
      grid.setColumnFilter('gross', { op: 'gt', value: 1000 });
      grid.setColumnFilter('gross', null);
    });
    grid.setColumns(columns);
  });

  it('pivot', () => {
    const config = {
      rows: ['region'],
      columns: ['qty'], // 20 values, so 20 column groups
      values: ['amount', { field: 'price', aggregate: 'avg' as const }],
    };
    measure('computePivot region × qty', () => grid.computePivot(config), 3);
    measure(
      'computePivot customer × region',
      () => grid.computePivot({ rows: ['customer'], columns: ['region'], values: ['amount'] }),
      3,
    );
    measure(
      'pivot mode on + off',
      () => {
        grid.setPivot(config);
        grid.setPivot(null);
      },
      3,
    );
  });

  it('export', () => {
    measure('getCsv', () => grid.getCsv(), 3);
    measure('getExcelBytes', () => grid.getExcelBytes(), 3);
  });

  it('tree totals', () => {
    // N rows under N / 100 parents; parents total the rows below them
    const parents = Math.max(1, Math.floor(N / 100));
    const tree = data.map((r, i) => ({ ...r, parent: i < parents ? null : 1 + (i % parents) }));
    const treeHost = document.createElement('div');
    document.body.appendChild(treeHost);
    const t0 = performance.now();
    const treeGrid = createGrid<Row>(treeHost, {
      columns,
      rowData: tree,
      getRowId: (r) => r.id,
      editable: true,
      treeData: { parentIdField: 'parent', aggregateParents: true, defaultExpanded: true },
    });
    results.push({
      case: 'create tree grid, parent totals',
      'median ms': Math.round(performance.now() - t0),
      'min ms': 0,
    });
    let v = 0;
    measure('setValue under a parent, totals', () => treeGrid.setValue(N, 'qty', ++v % 50), 5);
    treeGrid.destroy();
    treeHost.remove();
  });

  afterAll(() => {
    t = 0;
    console.table(results);
    grid.destroy();
  });
});
