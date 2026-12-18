import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type AggregateContext, type Grid, type PivotValue } from '../src';
import { choose } from './helpers/select';

interface Sale {
  id: number;
  region: string;
  city: string;
  year: number;
  amount: number;
}

// North: Hanoi 100 + 150, Haiphong 50 + 25 (325; 2024: 150, 2025: 175)
// South: Saigon 200 + 260, Cantho 40 in 2025 only (500; 2024: 200, 2025: 300)
const SALES: Sale[] = [
  { id: 1, region: 'North', city: 'Hanoi', year: 2024, amount: 100 },
  { id: 2, region: 'North', city: 'Hanoi', year: 2025, amount: 150 },
  { id: 3, region: 'North', city: 'Haiphong', year: 2024, amount: 50 },
  { id: 4, region: 'North', city: 'Haiphong', year: 2025, amount: 25 },
  { id: 5, region: 'South', city: 'Saigon', year: 2024, amount: 200 },
  { id: 6, region: 'South', city: 'Saigon', year: 2025, amount: 260 },
  { id: 7, region: 'South', city: 'Cantho', year: 2025, amount: 40 },
];

let host: HTMLElement;
let grid: Grid<Sale>;

function make(extra: Record<string, unknown> = {}): Grid<Sale> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Sale>(host, {
    columns: [
      { field: 'region', header: 'Region' },
      { field: 'city', header: 'City' },
      { field: 'year', header: 'Year' },
      { field: 'amount', header: 'Amount', type: 'number' },
    ],
    rowData: SALES.map((r) => ({ ...r })),
    getRowId: (r) => r.id,
    ...extra,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

type Cells = Record<string, unknown>;

/**
 * Shows a pivot of region → city by year with one value, all groups open, and reads it back:
 * leaf rows by city, subtotals by region, the grand totals.
 */
function show(value: PivotValue<Sale>, columns = ['year']) {
  grid.setPivot({ rows: ['region', 'city'], columns, values: [value] });
  grid.expandAll();
  const core = (grid as unknown as { core: any }).core;
  const nodes = core.pipeline.rows as Array<{ group?: any; data: Cells }>;
  const cities: Record<string, Cells> = {};
  const regions: Record<string, Cells> = {};
  for (const n of nodes) {
    if (n.group) regions[String(n.group.key)] = n.group.aggregates;
    else cities[String(n.data.city)] = n.data;
  }
  return { cities, regions, totals: core.pipeline.totals as Cells };
}

/** Number format of a generated column of the pivot shown. */
const formatOf = (colId: string) =>
  (grid as unknown as { core: any }).core.columns.get(colId).def.numberFormat;

const Y24 = 'pivot:0:2024';
const Y25 = 'pivot:0:2025';
const ALL = 'pivot:0:*';

describe('% of parent row and column', () => {
  it('divides by the parent group, and by the grand total at the top', () => {
    grid = make();
    const { cities, regions, totals } = show({ field: 'amount', showAs: 'percentOfParentRow' });
    expect(cities.Hanoi[Y24]).toBeCloseTo(100 / 150);
    expect(cities.Hanoi[ALL]).toBeCloseTo(250 / 325);
    expect(cities.Cantho[Y25]).toBeCloseTo(40 / 300);
    expect(cities.Cantho[Y24]).toBeUndefined();
    expect(regions.North[Y24]).toBeCloseTo(150 / 350);
    expect(regions.South[ALL]).toBeCloseTo(500 / 825);
    expect(totals[Y24]).toBe(1);
    expect(totals[ALL]).toBe(1);
  });

  it('divides by the parent column: the row total with one column field', () => {
    grid = make();
    const { cities, regions, totals } = show({ field: 'amount', showAs: 'percentOfParentColumn' });
    expect(cities.Hanoi[Y24]).toBeCloseTo(100 / 250);
    expect(cities.Hanoi[ALL]).toBe(1);
    expect(regions.North[Y24]).toBeCloseTo(150 / 325);
    expect(totals[Y25]).toBeCloseTo(475 / 825);
    expect(totals[ALL]).toBe(1);
  });

  it('divides by the outer column with two column fields', () => {
    grid = make();
    const p = grid.computePivot({
      rows: ['city'],
      columns: ['region', 'year'],
      values: [{ field: 'amount', showAs: 'percentOfParentColumn' }],
    });
    const hanoi = p.rows.find((r) => r.city === 'Hanoi')!;
    // Hanoi 2024 / Hanoi under North
    expect(hanoi['pivot:0:North/2024']).toBeCloseTo(100 / 250);
    expect(hanoi['pivot:0:*']).toBe(1);
    expect(p.totals['pivot:0:South/2025']).toBeCloseTo(300 / 500);
  });

  it('shows the shares as percents', () => {
    grid = make();
    const p = grid.computePivot({
      rows: ['region'],
      values: [{ field: 'amount', showAs: 'percentOfParentRow' }],
    });
    expect(p.columns.find((c) => c.colId === 'pivot:0:*')!.numberFormat).toMatchObject({
      style: 'percent',
    });
  });
});

describe('difference from', () => {
  it('compares with the previous item of a column field', () => {
    grid = make();
    const { cities, regions, totals } = show({
      field: 'amount',
      showAs: { differenceFrom: 'year', item: 'previous' },
    });
    expect(cities.Hanoi[Y25]).toBe(50);
    expect(cities.Hanoi[Y24]).toBeNull(); // nothing before 2024
    expect(cities.Hanoi[ALL]).toBeNull(); // the Total covers every year
    expect(cities.Cantho[Y25]).toBeNull(); // no 2024 in Cantho
    expect(regions.North[Y25]).toBe(25);
    expect(totals[Y25]).toBe(125);
    expect(totals[ALL]).toBeNull();
  });

  it('gives a percent difference, and next instead of previous', () => {
    grid = make();
    let { cities } = show({
      field: 'amount',
      showAs: { differenceFrom: 'year', percent: true },
    });
    expect(cities.Hanoi[Y25]).toBeCloseTo(0.5);
    expect(cities.Saigon[Y25]).toBeCloseTo(0.3);
    expect(formatOf(Y25)).toMatchObject({ style: 'percent' });
    ({ cities } = show({ field: 'amount', showAs: { differenceFrom: 'year', item: 'next' } }));
    expect(cities.Hanoi[Y24]).toBe(-50);
    expect(cities.Hanoi[Y25]).toBeNull();
  });

  it('compares with a named item of a row field, under the same parent', () => {
    grid = make();
    const { cities, regions } = show({
      field: 'amount',
      showAs: { differenceFrom: 'city', item: 'Hanoi' },
    });
    expect(cities.Haiphong[Y24]).toBe(-50);
    expect(cities.Haiphong[ALL]).toBe(75 - 250);
    expect(cities.Hanoi[Y24]).toBeNull(); // the base item itself
    expect(cities.Saigon[Y24]).toBeNull(); // no Hanoi in the South
    expect(regions.North[Y24]).toBeNull(); // a subtotal covers every city
  });

  it('compares subtotals along the outer row field', () => {
    grid = make();
    const { cities, regions, totals } = show({
      field: 'amount',
      showAs: { differenceFrom: 'region' },
    });
    expect(regions.South[Y24]).toBe(50);
    expect(regions.South[ALL]).toBe(175);
    expect(regions.North[ALL]).toBeNull();
    expect(cities.Saigon[Y24]).toBeNull(); // no Saigon in the North
    expect(totals[ALL]).toBeNull();
  });

  it('is blank for a field that is not in the pivot', () => {
    grid = make();
    const { cities } = show({ field: 'amount', showAs: { differenceFrom: 'nope' } });
    expect(cities.Hanoi[Y25]).toBeNull();
  });
});

describe('rank', () => {
  it('ranks the items of the last row field under the same parent, largest first', () => {
    grid = make();
    const { cities, regions, totals } = show({ field: 'amount', showAs: 'rank' });
    expect(cities.Hanoi[ALL]).toBe(1);
    expect(cities.Haiphong[ALL]).toBe(2);
    expect(cities.Saigon[ALL]).toBe(1);
    expect(cities.Cantho[ALL]).toBe(2);
    expect(cities.Saigon[Y24]).toBe(1); // alone in the South in 2024
    expect(regions.North[ALL]).toBeNull();
    expect(totals[ALL]).toBeNull();
    expect(formatOf(ALL)).toEqual({ maximumFractionDigits: 0 });
  });

  it('ranks along another field, smallest first', () => {
    grid = make();
    const { regions } = show({
      field: 'amount',
      showAs: { rank: 'ascending', field: 'region' },
    });
    expect(regions.North[ALL]).toBe(1);
    expect(regions.South[ALL]).toBe(2);
    expect(regions.North[Y24]).toBe(1);
  });

  it('gives ties one rank and skips the next, as RANK', () => {
    grid = make();
    const rank = (r: 'ascending' | 'descending') =>
      grid
        .computePivot({
          rows: ['city'],
          values: [{ field: 'amount', aggregate: 'count', showAs: { rank: r } }],
        })
        .rows.map((x) => `${String(x.city)} ${String(x['pivot:0:*'])}`);
    // two orders each, one in Cantho
    expect(rank('descending')).toEqual(['Cantho 4', 'Haiphong 1', 'Hanoi 1', 'Saigon 1']);
    expect(rank('ascending')).toEqual(['Cantho 1', 'Haiphong 2', 'Hanoi 2', 'Saigon 2']);
  });
});

describe('aggregate context', () => {
  it('tells a custom aggregate which group it is for', () => {
    const seen: AggregateContext[] = [];
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid<Sale>(host, {
      columns: [
        { field: 'region' },
        { field: 'city' },
        {
          field: 'amount',
          type: 'number',
          aggregate: (values, _rows, context) => {
            if (context) seen.push(context);
            return values.length;
          },
        },
      ],
      rowData: SALES,
      getRowId: (r) => r.id,
      groupBy: ['region', 'city'],
      groupDefaultExpanded: true,
    });
    expect(seen).toContainEqual({ groupColIds: ['region'], groupKeys: ['North'] });
    expect(seen).toContainEqual({
      groupColIds: ['region', 'city'],
      groupKeys: ['South', 'Cantho'],
    });
    expect(seen).toContainEqual({ groupColIds: [], groupKeys: [] });
  });
});

describe('pickers and the query assistant', () => {
  it('picks a difference from the previous item of the last row field, and a rank', () => {
    grid = make({ sidePanel: { panels: ['pivot'], open: 'pivot' } });
    grid.setPivot({ rows: ['region', 'city'], values: ['amount'] });
    choose(host.querySelector('.gn-side-show-as')!, 'percentDifferenceFrom');
    expect(grid.getPivot()!.values).toEqual([
      { field: 'amount', showAs: { differenceFrom: 'city', item: 'previous', percent: true } },
    ]);
    choose(host.querySelector('.gn-side-show-as')!, 'differenceFrom');
    expect(grid.getPivot()!.values).toEqual([
      { field: 'amount', showAs: { differenceFrom: 'city', item: 'previous' } },
    ]);
    choose(host.querySelector('.gn-side-show-as')!, 'rank');
    expect(grid.getPivot()!.values).toEqual([{ field: 'amount', showAs: 'rank' }]);
    choose(host.querySelector('.gn-side-show-as')!, 'percentOfParentRow');
    expect(grid.getPivot()!.values).toEqual([{ field: 'amount', showAs: 'percentOfParentRow' }]);
  });

  it('accepts the new show-as from the query assistant and refuses unknown fields', async () => {
    let answer: unknown = null;
    grid = make({ queryAssistant: async () => answer });
    answer = {
      pivot: {
        rows: ['region'],
        columns: ['year'],
        values: [{ field: 'amount', showAs: { differenceFrom: 'year', percent: true } }],
      },
    };
    expect((await grid.ask('growth by year')).errors).toEqual([]);
    answer = {
      pivot: {
        rows: ['region'],
        values: [{ field: 'amount', showAs: { differenceFrom: 'city' } }],
      },
    };
    expect((await grid.ask('bad')).errors).toHaveLength(1);
    answer = { pivot: { rows: ['region'], values: [{ field: 'amount', showAs: 'rank' }] } };
    expect((await grid.ask('rank')).errors).toEqual([]);
  });
});
