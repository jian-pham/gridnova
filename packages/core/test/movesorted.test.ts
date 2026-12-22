import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type ColumnDef, type FilterModel, type Grid, type SortItem } from '../src';
import { RowPipeline } from '../src/model/rowPipeline/RowPipeline';

// A push into a sorted or filtered column moves only the rows it changed (round 5, item 79).
// Each case pushes random values, reads the rows shown, then makes the grid work every row
// out again and checks it shows the same rows in the same order with the same totals.

interface Row {
  id: number;
  price: number | null;
  name: string | null;
  mixed: string | number | null;
  day: string | null;
  flag: boolean | null;
  qty: number;
}

let host: HTMLElement;
let grid: Grid<Row>;

afterEach(() => {
  grid?.destroy();
  host?.remove();
  vi.restoreAllMocks();
});

/** A small seeded generator, so a failing case can be run again. */
function random(seed: number) {
  let s = seed;
  const next = () => (s = (s * 16807) % 2147483647) / 2147483647;
  return {
    next,
    int: (n: number) => Math.floor(next() * n),
    pick: <V>(list: V[]): V => list[Math.floor(next() * list.length)],
  };
}

// few distinct values, so ties (and runs of equal keys) are common
const NAMES = ['ann', 'Ann', 'bob', 'Bob', 'cid', 'Éva', 'eva', 'dan', '', null];
const DAYS = ['2026-01-02', '2026-03-04', '2025-12-31', '2026-01-02T00:00:00', null, ''];

function value(r: ReturnType<typeof random>, key: keyof Row): unknown {
  switch (key) {
    case 'price':
      return r.next() < 0.1 ? null : r.int(12) / 2 - 2;
    case 'name':
      return r.pick(NAMES);
    case 'mixed':
      // mostly numbers: a text column of numbers compares them as numbers
      // (quarters: "1.5" and "1.25" order differently as text and as numbers)
      return r.next() < 0.85 ? r.int(30) / 4 : r.pick(['7', '1.25', 'x', null]);
    case 'day':
      return r.pick(DAYS);
    case 'flag':
      return r.pick([true, false, null]);
    case 'qty':
      return r.int(5);
    default:
      return undefined;
  }
}

function makeRows(r: ReturnType<typeof random>, n: number): Row[] {
  const out: Row[] = [];
  for (let i = 0; i < n; i++)
    out.push({
      id: i + 1,
      price: value(r, 'price') as number | null,
      name: value(r, 'name') as string | null,
      mixed: value(r, 'mixed') as string | number | null,
      day: value(r, 'day') as string | null,
      flag: value(r, 'flag') as boolean | null,
      qty: value(r, 'qty') as number,
    });
  return out;
}

const columns = (): ColumnDef<Row>[] => [
  { field: 'price', type: 'number', aggregate: 'sum' },
  { field: 'name' },
  { field: 'mixed' },
  { field: 'day', type: 'date' },
  { field: 'flag', type: 'boolean' },
  { field: 'qty', type: 'number', aggregate: 'avg' },
  {
    colId: 'byLength',
    field: 'name',
    // a custom comparator: by length only, so many rows tie
    comparator: (a, b) => String(a ?? '').length - String(b ?? '').length,
  },
];

const core = () => (grid as any).core;
const shown = () =>
  core()
    .display.rows.map((n: { id: string }) => n.id)
    .join(',');
const totals = () => JSON.stringify(core().display.totals);

/** The rows and totals of a full pass over every row. */
function fullPass(): { rows: string; totals: string } {
  core().rows.touch();
  core().renderer.refresh();
  return { rows: shown(), totals: totals() };
}

const SORTS: SortItem[][] = [
  [{ colId: 'price', dir: 'asc' }],
  [{ colId: 'price', dir: 'desc' }],
  [{ colId: 'name', dir: 'asc' }],
  [
    { colId: 'name', dir: 'desc' },
    { colId: 'price', dir: 'asc' },
  ],
  [{ colId: 'mixed', dir: 'asc' }],
  [{ colId: 'day', dir: 'desc' }],
  [
    { colId: 'flag', dir: 'asc' },
    { colId: 'day', dir: 'asc' },
  ],
  [
    { colId: 'byLength', dir: 'desc' },
    { colId: 'qty', dir: 'asc' },
  ],
  [{ colId: 'qty', dir: 'asc' }],
];

const FILTERS: FilterModel[] = [
  {},
  { price: { op: 'gt', value: 0 } },
  { name: { op: 'contains', value: 'a' } },
  { qty: { op: 'lt', value: 3 } },
];

/** Random cases: every sort with every filter. */
const SEEDS = 36;
const PUSHES = 6;

describe('a push into a sorted or filtered column', () => {
  it('shows the same rows as a full pass (random pushes, sorts and filters)', () => {
    const moved = vi.spyOn(RowPipeline.prototype as any, 'moveChanged');
    let checks = 0;
    for (let seed = 1; seed <= SEEDS; seed++) {
      const r = random(seed);
      host = document.createElement('div');
      document.body.appendChild(host);
      grid = createGrid<Row>(host, {
        columns: columns(),
        rowData: makeRows(r, 30 + r.int(50)),
        getRowId: (row) => row.id,
      });
      grid.setSortModel(SORTS[seed % SORTS.length]);
      grid.setFilterModel(FILTERS[Math.floor(seed / SORTS.length) % FILTERS.length]);
      const keys: Array<keyof Row> = ['price', 'name', 'mixed', 'day', 'flag', 'qty'];
      const count = 40;
      for (let push = 0; push < PUSHES; push++) {
        const update: Array<Partial<Row>> = [];
        const k = 1 + r.int(8);
        for (let i = 0; i < k; i++) {
          const row: Partial<Row> = { id: 1 + r.int(Math.min(count, 40)) };
          for (const key of keys) if (r.next() < 0.4) (row as any)[key] = value(r, key);
          update.push(row);
        }
        grid.applyTransaction({ update });
        const got = { rows: shown(), totals: totals() };
        const want = fullPass();
        expect(got.rows, `seed ${seed}, push ${push}`).toBe(want.rows);
        // (a push the sort and filters do not read moves the totals by the difference, as
        // before: rounded to 15 digits)
        const g = JSON.parse(got.totals);
        for (const [k, v] of Object.entries(JSON.parse(want.totals)))
          expect(g[k], `seed ${seed}, push ${push}, ${k}`).toBeCloseTo(v as number, 9);
        checks++;
      }
      grid.destroy();
      host.remove();
    }
    expect(checks).toBe(SEEDS * PUSHES);
    // most pushes took the short path
    const taken = moved.mock.results.filter((x) => x.value).length;
    expect(taken).toBeGreaterThan(checks / 2);
  }, 120_000);

  it('moves just the changed rows: the other rows are not read again', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    const rows = Array.from({ length: 2000 }, (_, i) => ({ id: i + 1, v: (i * 7919) % 1000 }));
    let reads = 0;
    grid = createGrid<any>(host, {
      columns: [
        {
          field: 'v',
          type: 'number',
          valueGetter: (row: any) => {
            reads++;
            return row.v;
          },
        },
      ],
      rowData: rows,
      getRowId: (row: any) => row.id,
    }) as any;
    grid.setSortModel([{ colId: 'v', dir: 'asc' }]);
    reads = 0;
    grid.applyTransaction({ update: [{ id: 5, v: -1 } as any] });
    // binary searches out and back in, and the rows drawn: far fewer than 2,000
    expect(reads).toBeLessThan(200);
    expect(grid.getDisplayedRows()[0]).toMatchObject({ id: 5, v: -1 });
    expect(fullPass().rows.split(',')[0]).toBe('5');
  });

  it('keeps ties in data order, as the stable full sort does', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid<any>(host, {
      columns: [{ field: 'v', type: 'number' }],
      rowData: [1, 2, 3, 4, 5, 6].map((id) => ({ id, v: id % 2 })),
      getRowId: (row: any) => row.id,
    }) as any;
    grid.setSortModel([{ colId: 'v', dir: 'asc' }]);
    expect(shown()).toBe('2,4,6,1,3,5');
    grid.applyTransaction({ update: [{ id: 5, v: 0 }] as any });
    expect(shown()).toBe('2,4,5,6,1,3');
    grid.applyTransaction({ update: [{ id: 2, v: 1 }] as any });
    expect(shown()).toBe('4,5,6,1,2,3');
  });

  it('re-tests the filters of the changed rows only', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid<any>(host, {
      columns: [{ field: 'v', type: 'number', aggregate: 'sum' }],
      rowData: [1, 2, 3, 4, 5].map((id) => ({ id, v: id })),
      getRowId: (row: any) => row.id,
    }) as any;
    grid.setFilterModel({ v: { op: 'gt', value: 2 } });
    expect(shown()).toBe('3,4,5');
    grid.applyTransaction({
      update: [
        { id: 1, v: 9 },
        { id: 4, v: 0 },
      ] as any,
    });
    expect(shown()).toBe('1,3,5');
    expect(core().display.totals.v).toBe(17);
    expect(fullPass()).toEqual({ rows: '1,3,5', totals: JSON.stringify({ v: 17 }) });
  });

  it('sorts all rows again when a text column changes between numbers and text', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid<any>(host, {
      columns: [{ field: 'v' }],
      rowData: [1.5, 1.25, 2].map((v, i) => ({ id: i + 1, v })),
      getRowId: (row: any) => row.id,
    }) as any;
    grid.setSortModel([{ colId: 'v', dir: 'asc' }]);
    expect(shown()).toBe('2,1,3'); // 1.25, 1.5, 2 as numbers
    grid.applyTransaction({ update: [{ id: 3, v: 'a' }] as any });
    // a text value: every value compares as text now ("1.5" < "1.25" < "a")
    expect(shown()).toBe('1,2,3');
    expect(fullPass().rows).toBe('1,2,3');
  });
});
