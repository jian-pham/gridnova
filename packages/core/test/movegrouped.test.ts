import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type ColumnDef, type FilterModel, type Grid, type SortItem } from '../src';
import { avgCounts } from '../src/model/aggregate';
import { RowModel } from '../src/model/RowModel';
import { RowPipeline } from '../src/model/rowPipeline/RowPipeline';
import type { RowNode } from '../src/types';

// A push into a grouped, sorted list moves only the rows it changed, and its group totals move
// with them (round 7, item 113). Every case must show what a full pass shows: the same rows at
// the same levels, the same groups with the same keys, labels, counts, rows and totals, the
// same footer, with numbers compared by `Object.is` (a -0 or a last bit counts).

interface Row {
  id: number;
  region: string | number | null;
  name: string | null;
  price: number | null;
  qty: number;
  flag: boolean | null;
}

const hosts: HTMLElement[] = [];
const grids: Grid<Row>[] = [];
afterEach(() => {
  grids.splice(0).forEach((g) => g.destroy());
  hosts.splice(0).forEach((h) => h.remove());
  vi.restoreAllMocks();
});

function random(seed: number) {
  let s = (seed * 2654435761) % 2147483647 || 1;
  const next = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 4; i++) next();
  return {
    next,
    int: (n: number) => Math.floor(next() * n),
    pick: <V>(list: V[]): V => list[Math.floor(next() * list.length)],
  };
}
type Random = ReturnType<typeof random>;

// few groups, with a blank, a number and its text (one bucket, two keys) and case variants
const REGIONS: Array<string | number | null> = ['North', 'South', 'south', 1, '1', '', null];
const NAMES = ['ann', 'Ann', 'bob', 'cid', 'Éva', null];

function value(r: Random, key: keyof Row): unknown {
  switch (key) {
    case 'region':
      return r.pick(REGIONS);
    case 'name':
      return r.pick(NAMES);
    case 'price':
      // prices: float sums are added up again, whole ones move by the difference
      if (r.next() < 0.08) return null;
      return r.next() < 0.5 ? r.int(9) - 3 : Math.round(r.next() * 20000) / 100;
    case 'qty':
      return r.next() < 0.05 ? -0 : r.int(6);
    case 'flag':
      return r.pick([true, false, null]);
    default:
      return undefined;
  }
}

function makeRows(r: Random, n: number): Row[] {
  return Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    region: value(r, 'region') as Row['region'],
    name: value(r, 'name') as Row['name'],
    price: value(r, 'price') as Row['price'],
    qty: value(r, 'qty') as number,
    flag: value(r, 'flag') as Row['flag'],
  }));
}

const columns = (): ColumnDef<Row>[] => [
  { field: 'region' },
  { field: 'name' },
  { field: 'price', type: 'number', aggregate: 'avg' },
  { colId: 'total', field: 'price', type: 'number', aggregate: 'sum' },
  { colId: 'low', field: 'price', type: 'number', aggregate: 'min' },
  { colId: 'high', field: 'price', type: 'number', aggregate: 'max' },
  { field: 'qty', type: 'number', aggregate: 'sum' },
  { colId: 'rows', field: 'qty', aggregate: 'count' },
  { field: 'flag', type: 'boolean' },
];

const GROUPS = [['region'], ['region', 'name'], ['flag', 'region']];
const SORTS: SortItem[][] = [
  [{ colId: 'price', dir: 'asc' }],
  [{ colId: 'price', dir: 'desc' }],
  [
    { colId: 'region', dir: 'desc' },
    { colId: 'qty', dir: 'asc' },
  ],
  [{ colId: 'name', dir: 'asc' }],
  [],
];
const FILTERS: FilterModel[] = [
  {},
  { qty: { op: 'gt', value: 0 } },
  { price: { op: 'lt', value: 150 } },
];
const OPEN: Array<boolean | number> = [true, 1, false];

const coreOf = (grid: Grid<Row>) => (grid as unknown as { core: any }).core;

/** Everything a pass leaves that the grid shows, by value. */
function snapshot(grid: Grid<Row>) {
  const c = coreOf(grid);
  const ids = (list: RowNode<Row>[]) => list.map((n) => n.id).join(',');
  return {
    rows: c.pipeline.rows.map(
      (n: RowNode<Row>) => `${n.id}@${n.level}${n.group && n.expanded ? '+' : ''}`,
    ),
    groups: c.pipeline.rows
      .filter((n: RowNode<Row>) => n.group)
      .map((n: RowNode<Row>) => ({
        id: n.id,
        total: n.total,
        parent: n.parent?.id,
        key: n.group!.key,
        label: n.group!.label,
        leafCount: n.group!.leafCount,
        leaves: ids(n.group!.leaves as RowNode<Row>[]),
        aggregates: { ...n.group!.aggregates },
        counts: JSON.stringify(avgCounts.get(n.group!.aggregates)),
      })),
    totals: { ...c.pipeline.totals },
    leaves: ids(c.pipeline.leaves),
    numbers: c.pipeline.rowNumbers.join(','),
    cache: [...c.rows.groupCache.keys()].sort().join('|'),
  };
}

/**
 * Deep equality with `Object.is` for every number; `loose`: finite numbers to 9 digits (a
 * push no sort, filter or grouping reads skips the pipeline and moves totals rounded).
 */
function same(got: unknown, want: unknown, at: string, loose = false): void {
  if (typeof want === 'number' || typeof got === 'number') {
    if (loose && Number.isFinite(want) && typeof got === 'number')
      expect(got, at).toBeCloseTo(want as number, 9);
    else expect(Object.is(got, want), `${at}: ${String(got)} vs ${String(want)}`).toBe(true);
    return;
  }
  if (Array.isArray(want)) {
    expect(Array.isArray(got), at).toBe(true);
    expect((got as unknown[]).length, `${at}.length`).toBe(want.length);
    want.forEach((w, i) => same((got as unknown[])[i], w, `${at}[${i}]`, loose));
    return;
  }
  if (want && typeof want === 'object') {
    expect(Object.keys(got as object), `${at} keys`).toEqual(Object.keys(want));
    for (const k of Object.keys(want)) same((got as any)[k], (want as any)[k], `${at}.${k}`, loose);
    return;
  }
  expect(got, at).toBe(want);
}

function make(rows: Row[], options: Record<string, unknown>): Grid<Row> {
  const host = document.createElement('div');
  document.body.appendChild(host);
  hosts.push(host);
  const grid = createGrid<Row>(host, {
    columns: columns(),
    rowData: rows,
    getRowId: (row) => row.id,
    ...options,
  });
  grids.push(grid);
  return grid;
}

const SEEDS = 30;
const PUSHES = 10;

describe('a push into a grouped list', () => {
  it('shows what a full pass shows (random pushes, groups, sorts, filters)', () => {
    const moved = vi.spyOn(RowPipeline.prototype as any, 'moveGrouped');
    const compute = vi.spyOn(RowModel.prototype, 'compute');
    let checks = 0;
    let exact = 0;
    for (let seed = 1; seed <= SEEDS; seed++) {
      const r = random(seed);
      const rows = makeRows(r, 20 + r.int(60));
      const options = {
        groupBy: GROUPS[seed % GROUPS.length],
        groupDefaultExpanded: OPEN[Math.floor(seed / 3) % OPEN.length],
        groupTotalRow: seed % 4 === 0 ? ('bottom' as const) : undefined,
        grandTotalRow: seed % 5 === 0 ? ('bottom' as const) : undefined,
        hideDeletedRows: seed % 7 === 0,
      };
      // the grid under test, and a twin that works every row out again after each push
      const grid = make(structuredClone(rows), options);
      const twin = make(structuredClone(rows), options);
      const sort = SORTS[seed % SORTS.length];
      const filter = FILTERS[Math.floor(seed / 5) % FILTERS.length];
      for (const g of [grid, twin]) {
        g.setSortModel(sort);
        g.setFilterModel(filter);
      }
      if (seed % 6 === 0) {
        // a deleted row: counted nowhere, but in its group's rows unless hidden
        const id = 1 + r.int(rows.length);
        for (const g of [grid, twin]) g.deleteRows([id]);
      }
      for (let push = 0; push < PUSHES; push++) {
        const update: Array<Partial<Row>> = [];
        const k = 1 + r.int(6);
        for (let i = 0; i < k; i++) {
          const row: Partial<Row> = { id: 1 + r.int(rows.length) };
          // the sorted price on most pushes, so the rows move; group values on some
          (row as any).price = value(r, 'price');
          for (const key of ['region', 'name', 'qty', 'flag'] as const)
            if (r.next() < 0.2) (row as any)[key] = value(r, key);
          update.push(row);
        }
        const calls = compute.mock.calls.length;
        grid.applyTransaction({ update });
        // did the grid's rows go through the pipeline (the moved path or a full pass)?
        const ran = compute.mock.contexts.slice(calls).some((m) => m === coreOf(grid).rows);
        if (ran) exact++;
        twin.applyTransaction({ update: structuredClone(update) });
        const c = coreOf(twin);
        c.rows.touch();
        c.view.compute(); // the pipeline alone: the twin is not looked at
        same(snapshot(grid), snapshot(twin), `seed ${seed}, push ${push}`, !ran);
        checks++;
        if (push === 6 && r.next() < 0.5) {
          // the user opens or closes a group: the next push starts again from a full pass
          const groupRow = coreOf(grid).pipeline.rows.find((n: RowNode<Row>) => n.group);
          if (groupRow) for (const g of [grid, twin]) g.toggleNode(groupRow.id);
        }
      }
    }
    expect(checks).toBe(SEEDS * PUSHES);
    expect(exact).toBeGreaterThan(checks / 2);
    // most pushes moved just their rows
    const taken = moved.mock.results.filter((x) => x.value).length;
    expect(taken).toBeGreaterThan(checks / 3);
  }, 300_000);

  it('moves only the changed rows: the other rows are not read again', () => {
    let reads = 0;
    const rows = Array.from({ length: 3000 }, (_, i) => ({
      id: i + 1,
      region: ['North', 'South', 'East'][i % 3],
      name: null,
      price: (i * 7919) % 1000,
      qty: 1,
      flag: null,
    }));
    const host = document.createElement('div');
    document.body.appendChild(host);
    hosts.push(host);
    const grid = createGrid<Row>(host, {
      columns: [
        { field: 'region' },
        {
          field: 'price',
          type: 'number',
          aggregate: 'sum',
          valueGetter: (row) => {
            reads++;
            return row.price;
          },
        },
      ],
      rowData: rows,
      getRowId: (row) => row.id,
      groupBy: ['region'],
      groupDefaultExpanded: true,
    });
    grids.push(grid);
    grid.setSortModel([{ colId: 'price', dir: 'asc' }]);
    // the first push works everything out and keeps the groups
    grid.applyTransaction({ update: [{ id: 4, price: -1 }] });
    reads = 0;
    grid.applyTransaction({ update: [{ id: 5, price: -2 }] });
    // binary searches out and back in, the totals of one group and the rows drawn
    expect(reads).toBeLessThan(300);
    const c = coreOf(grid);
    const south = c.pipeline.rows.find((n: RowNode<Row>) => n.group?.key === 'South');
    expect(c.pipeline.rows[c.pipeline.rows.indexOf(south) + 1].id).toBe('5');
    const southRows = c.rows.roots.filter((n: RowNode<Row>) => n.data.region === 'South');
    expect(south.group.aggregates.price).toBe(
      southRows.reduce((s: number, n: RowNode<Row>) => s + n.data.price!, 0),
    );
  });

  it('moves a row to another group, and the groups by the difference', () => {
    const grid = make(
      [
        { id: 1, region: 'North', name: null, price: 5, qty: 1, flag: null },
        { id: 2, region: 'North', name: null, price: 3, qty: 1, flag: null },
        { id: 3, region: 'South', name: null, price: 4, qty: 1, flag: null },
        { id: 4, region: 'South', name: null, price: 1, qty: 1, flag: null },
      ],
      { groupBy: ['region'], groupDefaultExpanded: true },
    );
    grid.setSortModel([{ colId: 'price', dir: 'asc' }]);
    const moved = vi.spyOn(RowPipeline.prototype as any, 'moveGrouped');
    grid.applyTransaction({ update: [{ id: 3, price: 6 }] });
    grid.applyTransaction({ update: [{ id: 1, region: 'South', price: 2 }] });
    expect(moved.mock.results.at(-1)!.value).not.toBeNull();
    const c = coreOf(grid);
    expect(c.pipeline.rows.map((n: RowNode<Row>) => n.id)).toEqual([
      '__group:/region=North',
      '2',
      '__group:/region=South',
      '4',
      '1',
      '3',
    ]);
    const groups = c.pipeline.rows.filter((n: RowNode<Row>) => n.group);
    expect(
      groups.map((n: RowNode<Row>) => [n.group!.leafCount, n.group!.aggregates.total]),
    ).toEqual([
      [1, 3],
      [3, 9],
    ]);
  });

  it('works everything out again when a group empties or a new one appears', () => {
    const grid = make(
      [
        { id: 1, region: 'North', name: null, price: 5, qty: 1, flag: null },
        { id: 2, region: 'South', name: null, price: 3, qty: 1, flag: null },
      ],
      { groupBy: ['region'], groupDefaultExpanded: true },
    );
    grid.setSortModel([{ colId: 'price', dir: 'asc' }]);
    const moved = vi.spyOn(RowPipeline.prototype as any, 'moveGrouped');
    grid.applyTransaction({ update: [{ id: 1, price: 6 }] });
    grid.applyTransaction({ update: [{ id: 1, region: 'East' }] });
    expect(moved.mock.results.at(-1)!.value).toBeNull();
    grid.applyTransaction({ update: [{ id: 1, price: 1 }] });
    grid.applyTransaction({ update: [{ id: 2, region: 'East' }] });
    expect(moved.mock.results.at(-1)!.value).toBeNull();
    expect(coreOf(grid).pipeline.rows.map((n: RowNode<Row>) => n.id)).toEqual([
      '__group:/region=East',
      '1',
      '2',
    ]);
  });

  /** Applies the same pushes to a grid and to a twin that works every row out after each. */
  function againstFullPass(rows: Row[], options: Record<string, unknown>, sort: SortItem[]) {
    const grid = make(structuredClone(rows), options);
    const twin = make(structuredClone(rows), options);
    for (const g of [grid, twin]) g.setSortModel(sort);
    return {
      grid,
      twin,
      push(update: Array<Partial<Row>>) {
        grid.applyTransaction({ update });
        twin.applyTransaction({ update: structuredClone(update) });
        const c = coreOf(twin);
        c.rows.touch();
        c.view.compute();
        same(snapshot(grid), snapshot(twin), JSON.stringify(update));
      },
    };
  }

  it('forgets a subgroup of a closed group that a push empties', () => {
    const row = (id: number, region: string, name: string, price: number): Row => ({
      id,
      region,
      name,
      price,
      qty: 1,
      flag: null,
    });
    const t = againstFullPass(
      [row(1, 'North', 'ann', 1), row(2, 'North', 'bob', 2), row(3, 'South', 'cid', 3)],
      { groupBy: ['region', 'name'], groupDefaultExpanded: true },
      [{ colId: 'price', dir: 'asc' }],
    );
    // North closed: its subgroups stay remembered (open) for when it opens again
    for (const g of [t.grid, t.twin]) g.toggleNode('__group:/region=North', false);
    t.push([{ id: 3, price: 4 }]);
    const moved = vi.spyOn(RowPipeline.prototype as any, 'moveGrouped');
    // ann's only row joins bob: the remembered North / ann goes
    t.push([{ id: 1, name: 'bob' }]);
    expect(moved.mock.results.at(-1)!.value).toBeNull();
    expect(coreOf(t.grid).rows.groupCache.has('__group:/region=North/name=ann')).toBe(false);
  });

  it('sorts a group again when a text value leaves a text column of numbers', () => {
    const row = (id: number, region: string, name: unknown): Row => ({
      id,
      region,
      name: name as string,
      price: 1,
      qty: 1,
      flag: null,
    });
    const t = againstFullPass(
      [row(1, 'North', 1.5), row(2, 'North', 1.25), row(3, 'North', 'a'), row(4, 'South', 2)],
      { groupBy: ['region'], groupDefaultExpanded: true },
      [{ colId: 'name', dir: 'asc' }],
    );
    t.push([{ id: 4, price: 2 }]);
    // as text "1.5" < "1.25" < "a"; once "a" leaves, the rest compare as numbers
    t.push([{ id: 3, region: 'South' }]);
    const north = coreOf(t.grid)
      .pipeline.rows.slice(1, 3)
      .map((n: RowNode<Row>) => n.id);
    expect(north).toEqual(['2', '1']);
  });
});

describe('totalsCacheSize', () => {
  it('keeps no numbers above the cap, with the same totals', () => {
    const rows = Array.from({ length: 50 }, (_, i) => ({
      id: i + 1,
      region: i % 2 ? 'North' : 'South',
      name: null,
      price: i / 4,
      qty: 1,
      flag: null,
    }));
    const capped = make(structuredClone(rows), { totalsCacheSize: 10 });
    const free = make(structuredClone(rows), {});
    const grouped = make(structuredClone(rows), { groupBy: ['region'], totalsCacheSize: 10 });
    for (const g of [capped, free, grouped]) g.setSortModel([{ colId: 'price', dir: 'asc' }]);
    for (let i = 0; i < 3; i++)
      for (const g of [capped, free, grouped])
        g.applyTransaction({ update: [{ id: 3 + i, price: 100 + i / 3 }] });
    expect(coreOf(capped).rows.pipeline.columnTotals).toBeNull();
    expect(coreOf(free).rows.pipeline.columnTotals).not.toBeNull();
    expect(coreOf(grouped).rows.pipeline.grouped).toBeNull();
    same({ ...coreOf(capped).pipeline.totals }, { ...coreOf(free).pipeline.totals }, 'totals');
  });

  it('drops the kept numbers when the rows change otherwise', () => {
    const rows = Array.from({ length: 20 }, (_, i) => ({
      id: i + 1,
      region: i % 2 ? 'North' : 'South',
      name: null,
      price: i,
      qty: 1,
      flag: null,
    }));
    const flat = make(structuredClone(rows), {});
    const grouped = make(structuredClone(rows), { groupBy: ['region'] });
    for (const g of [flat, grouped]) {
      g.setSortModel([{ colId: 'price', dir: 'asc' }]);
      g.applyTransaction({ update: [{ id: 2, price: 50 }] });
    }
    expect(coreOf(flat).rows.pipeline.columnTotals).not.toBeNull();
    expect(coreOf(grouped).rows.pipeline.grouped).not.toBeNull();
    flat.setRowData(structuredClone(rows));
    grouped.setFilterModel({ price: { op: 'gt', value: 3 } });
    expect(coreOf(flat).rows.pipeline.columnTotals).toBeNull();
    expect(coreOf(grouped).rows.pipeline.grouped).toBeNull();
    expect(coreOf(grouped).rows.pipeline.columnTotals).toBeNull();
  });
});
