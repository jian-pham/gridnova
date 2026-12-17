import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, serverPivot, type Grid, type PivotDrillDownParams } from '../src';
import { intervalKey, isoWeek, parseIntervalName } from '../src/model/dateInterval';
import { choose } from './helpers/select';

interface Sale {
  id: number;
  region: string;
  city: string;
  date: Date;
  amount: number;
  cost: number;
}

const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);
const SALES: Sale[] = [
  { id: 1, region: 'North', city: 'Hanoi', date: d(2025, 1, 15), amount: 100, cost: 60 },
  { id: 2, region: 'North', city: 'Hanoi', date: d(2025, 2, 3), amount: 50, cost: 20 },
  { id: 3, region: 'North', city: 'Haiphong', date: d(2025, 4, 20), amount: 30, cost: 10 },
  { id: 4, region: 'South', city: 'Saigon', date: d(2026, 1, 9), amount: 200, cost: 150 },
  { id: 5, region: 'South', city: 'Saigon', date: d(2026, 2, 28), amount: 20, cost: 5 },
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
      { field: 'date', header: 'Date', type: 'date' },
      { field: 'amount', header: 'Amount', type: 'number' },
      { field: 'cost', header: 'Cost', type: 'number' },
    ],
    rowData: SALES.map((r) => ({ ...r })),
    getRowId: (r) => r.id,
    ...extra,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
  document.querySelectorAll('dialog').forEach((x) => x.remove());
});

const labels = () =>
  [...host.querySelectorAll('.gn-row-group .gn-group-label')].map((x) => x.textContent);

describe('date intervals', () => {
  it('parses names and works out keys', () => {
    expect(parseIntervalName('date:month')).toEqual({ base: 'date', interval: 'month' });
    expect(parseIntervalName('a:b:year')).toEqual({ base: 'a:b', interval: 'year' });
    expect(parseIntervalName('date:fortnight')).toBeNull();
    expect(parseIntervalName('date')).toBeNull();
    const day = d(2026, 5, 17); // a Sunday
    expect(intervalKey(day, 'year')).toEqual(d(2026, 1, 1));
    expect(intervalKey(day, 'quarter')).toEqual(d(2026, 4, 1));
    expect(intervalKey(day, 'month')).toEqual(d(2026, 5, 1));
    expect(intervalKey(day, 'week')).toEqual(d(2026, 5, 11));
    expect(intervalKey('2026-05-17', 'day')).toEqual(day);
    expect(intervalKey(day, 'quarterOfYear')).toBe(2);
    expect(intervalKey(day, 'monthOfYear')).toBe(5);
    expect(intervalKey(day, 'dayOfWeek')).toBe(7);
    expect(intervalKey(null, 'year')).toBeNull();
    // ISO weeks: 1 January 2027 is a Friday, so it is in week 53 of 2026
    expect(isoWeek(d(2027, 1, 1))).toMatchObject({ week: 53, year: 2026 });
    expect(isoWeek(d(2026, 1, 1))).toMatchObject({ week: 1, year: 2026 });
  });

  it('groups rows by year and month of one date column', () => {
    grid = make({ groupBy: ['date:year', 'date:month'], groupDefaultExpanded: 1 });
    expect(labels()).toEqual([
      '2025',
      'Jan 2025',
      'Feb 2025',
      'Apr 2025',
      '2026',
      'Jan 2026',
      'Feb 2026',
    ]);
    // the group panel and side panel name it
    expect(grid.getGroupBy()).toEqual(['date:year', 'date:month']);
  });

  it('groups by a part of the date that repeats every year', () => {
    grid = make({ groupBy: ['date:monthOfYear'] });
    expect(labels()).toEqual(['January', 'February', 'April']);
    grid.setGroupBy(['date:quarter']);
    expect(labels()).toEqual(['Q1 2025', 'Q2 2025', 'Q1 2026']);
  });

  it('pivots by intervals, in time order, with translated labels', () => {
    grid = make({
      localeText: { intervalQuarterYearLabel: 'Quý {quarter}/{year}', intervalYear: 'năm' },
    });
    const p = grid.computePivot({
      rows: ['date:year'],
      columns: ['date:quarter'],
      values: ['amount'],
    });
    expect(p.columns[0].header).toBe('Date (năm)');
    expect(p.columns[1].children!.map((c) => c.header)).toEqual([
      'Quý 1/2025',
      'Quý 2/2025',
      'Quý 1/2026',
      'Total',
    ]);
    expect(p.rows.map((r) => r['pivot:0:*'])).toEqual([180, 220]);
  });

  it('accepts intervals from the query assistant', async () => {
    grid = make({ queryAssistant: async () => ({ groupBy: ['date:year'] }) });
    const result = await grid.ask('by year');
    expect(result.errors).toEqual([]);
    expect(result.applied).toBe(true);
    expect(grid.getGroupBy()).toEqual(['date:year']);
  });

  it('works on the server side of a pivot', () => {
    const res = serverPivot(SALES, {
      startRow: 0,
      endRow: 100,
      sort: [],
      filter: {},
      groupKeys: [],
      groupBy: [],
      pivot: {
        rows: ['date:year'],
        columns: ['date:monthOfYear'],
        values: [{ field: 'amount', aggregate: 'sum' }],
        rowTotals: true,
      },
    } as never);
    expect(res.pivotKeys).toEqual([[1], [2], [4]]);
    expect(res.rows.map((r) => r['pivot:0:1'])).toEqual([100, 200]);
  });
});

describe('show values as', () => {
  it('gives shares of the grand, row and column totals', () => {
    grid = make();
    const p = grid.computePivot({
      rows: ['region'],
      columns: ['date:year'],
      values: [
        { field: 'amount', showAs: 'percentOfTotal', id: 'total' },
        { field: 'amount', showAs: 'percentOfRow', id: 'row' },
        { field: 'amount', showAs: 'percentOfColumn', id: 'col' },
      ],
    });
    const y25 = encodeURIComponent(d(2025, 1, 1).toISOString());
    const north = p.rows[0];
    expect(north[`pivot:0:${y25}`]).toBeCloseTo(180 / 400);
    expect(north['pivot:0:*']).toBeCloseTo(180 / 400);
    expect(north[`pivot:1:${y25}`]).toBe(1);
    expect(north[`pivot:2:${y25}`]).toBe(1);
    expect(north['pivot:2:*']).toBeCloseTo(180 / 400);
    // the footer: the whole is 100 %
    expect(p.totals['pivot:0:*']).toBe(1);
    expect(p.totals[`pivot:2:${y25}`]).toBe(1);
    expect(p.totals[`pivot:0:${y25}`]).toBeCloseTo(180 / 400);
    // shown as percents
    const leaf = p.columns.flatMap((c) => c.children ?? [c]).flatMap((c) => c.children ?? [c]);
    expect(leaf.find((c) => c.colId === 'pivot:0:*')!.numberFormat).toMatchObject({
      style: 'percent',
    });
  });

  it('keeps subtotals exact and running totals restart per group', () => {
    grid = make();
    grid.setPivot({
      rows: ['region', 'city'],
      values: [
        { field: 'amount', showAs: 'percentOfTotal' },
        { field: 'amount', id: 'run', showAs: 'runningTotal' },
      ],
    });
    grid.expandAll();
    const rows = grid.getDisplayedRows() as unknown as Record<string, unknown>[];
    // Haiphong 30, Hanoi 150 under North; Saigon 220 under South
    const cities = rows.filter((r) => r.city);
    expect(cities.map((r) => r['pivot:1:*'])).toEqual([30, 180, 220]);
    const text = [...host.querySelectorAll('.gn-row-group')].map((r) => r.textContent).join('|');
    // North subtotal: 45 % of the total, running total ends at its own total
    expect(text).toContain('45%');
    expect(text).toContain('180');
  });
});

describe('calculated values', () => {
  it('works out values from the other values, totals included', () => {
    grid = make();
    const p = grid.computePivot({
      rows: ['region'],
      values: [
        { field: 'amount', id: 'revenue' },
        { field: 'cost', hidden: true },
        { id: 'margin', calculate: (v) => (v.revenue ?? 0) - (v.cost ?? 0) },
        {
          id: 'rate',
          header: 'Margin %',
          calculate: (v) => (v.margin === null || !v.revenue ? null : v.margin / v.revenue),
          numberFormat: { style: 'percent' },
        },
      ],
    });
    expect(p.columns.map((c) => c.header)).toEqual([
      'Region',
      'Sum of Amount',
      'margin',
      'Margin %',
    ]);
    expect(p.rows).toEqual([
      { region: 'North', 'pivot:0:*': 180, 'pivot:2:*': 90, 'pivot:3:*': 0.5 },
      { region: 'South', 'pivot:0:*': 220, 'pivot:2:*': 65, 'pivot:3:*': 65 / 220 },
    ]);
    // the total margin rate comes from the total margin and revenue, not from adding rates
    expect(p.totals['pivot:3:*']).toBeCloseTo(155 / 400);
    expect(p.totals['pivot:2:*']).toBe(155);
  });

  it('shows a calculation error as a blank, and is left out of the saved state', () => {
    grid = make();
    grid.setPivot({
      rows: ['region'],
      values: [
        'amount',
        {
          id: 'bad',
          calculate: () => {
            throw new Error('no');
          },
        },
        { id: 'inf', calculate: () => 1 / 0 },
      ],
    });
    const r = grid.getDisplayedRows()[0] as unknown as Record<string, unknown>;
    expect(r['pivot:1:*']).toBeNull();
    expect(r['pivot:2:*']).toBeNull();
    expect(grid.getState().pivot!.values).toEqual(['amount']);
  });
});

describe('drill-down', () => {
  const cell = (r: number, colId: string) =>
    host.querySelector<HTMLElement>(
      `.gn-row[data-r="${r}"] .gn-cell[data-col-id="${colId}"], .gn-row[data-r="${r}"] [data-col-id="${colId}"]`,
    );

  it('gives the source rows of a cell, a subtotal and the grand total', () => {
    grid = make();
    expect(grid.getPivotCellRows(null, 'pivot:0:*')).toBeNull();
    grid.setPivot({ rows: ['region', 'city'], columns: ['date:year'], values: ['amount'] });
    grid.expandAll();
    const ids = (list: Sale[] | null) => list?.map((r) => r.id).sort();
    expect(ids(grid.getPivotCellRows(null, 'pivot:0:*'))).toEqual([1, 2, 3, 4, 5]);
    const y25 = encodeURIComponent(d(2025, 1, 1).toISOString());
    expect(ids(grid.getPivotCellRows(null, `pivot:0:${y25}`))).toEqual([1, 2, 3]);
    // a row field is not a value
    expect(grid.getPivotCellRows(null, 'region')).toBeNull();
    // a group row: the rows of its pivot rows; a pivot row: its own
    const north = grid.getNodeAt(0)!;
    expect(north.group).toBeTruthy();
    expect(ids(grid.getPivotCellRows(north.id, 'pivot:0:*'))).toEqual([1, 2, 3]);
    const haiphong = grid.getNodeAt(1)!;
    expect(ids(grid.getPivotCellRows(haiphong.id, 'pivot:0:*'))).toEqual([3]);
    expect(ids(grid.getPivotCellRows(haiphong.id, `pivot:0:${y25}`))).toEqual([3]);
    expect(grid.getPivotCellRows('nope', 'pivot:0:*')).toBeNull();
  });

  it('opens a dialog of the rows on double-click, and calls a function instead', () => {
    const seen: PivotDrillDownParams<Sale>[] = [];
    grid = make({ pivotDrillDown: true });
    grid.setPivot({ rows: ['region'], columns: ['date:year'], values: ['amount'] });
    const target = cell(0, 'pivot:0:*');
    expect(target).not.toBeNull();
    target!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const dialog = host.querySelector('.gn-pivot-drill')!;
    expect(dialog).not.toBeNull();
    expect(dialog.querySelector('h2')!.textContent).toBe('North · Sum of Amount · Total: 3 rows');
    expect(dialog.querySelectorAll('.gn-pivot-drill-grid .gn-row').length).toBe(3);
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(host.querySelector('.gn-pivot-drill')).toBeNull();

    // footer total
    const foot = host.querySelector<HTMLElement>('.gn-footer-cell[data-col-id="pivot:0:*"]')!;
    foot.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(host.querySelector('.gn-pivot-drill h2')!.textContent).toContain('All rows');
    grid.closePivotDrillDown();

    grid.setOptions({ pivotDrillDown: (p: PivotDrillDownParams<Sale>) => void seen.push(p) });
    cell(1, 'pivot:0:*')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(host.querySelector('.gn-pivot-drill')).toBeNull();
    expect(seen).toHaveLength(1);
    expect(seen[0].rowKeys).toEqual(['South']);
    expect(seen[0].columnKeys).toBeNull();
    expect(seen[0].cellValue).toBe(220);
    expect(seen[0].rows.map((r) => r.id)).toEqual([4, 5]);
  });

  it('is off by default: double-click does nothing, the API still opens it', () => {
    grid = make();
    grid.setPivot({ rows: ['region'], values: ['amount'] });
    cell(0, 'pivot:0:*')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(host.querySelector('.gn-pivot-drill')).toBeNull();
    expect(grid.openPivotDrillDown(null, 'pivot:0:*')).toBe(true);
    expect(host.querySelector('.gn-pivot-drill h2')!.textContent).toBe(
      'All rows · Sum of Amount: 5 rows',
    );
    grid.setPivot(null);
    expect(host.querySelector('.gn-pivot-drill')).toBeNull();
  });
});

describe('pivot tab pickers', () => {
  it('picks a date interval for a row field and a show-as for a value', () => {
    grid = make({ sidePanel: { panels: ['pivot'], open: 'pivot' } });
    grid.setPivot({ rows: ['date'], values: ['amount'] });
    choose(host.querySelector('.gn-side-interval')!, 'year');
    expect(grid.getPivot()!.rows).toEqual(['date:year']);
    expect(host.querySelector('.gn-side-pivot-zone .gn-side-chip-label')!.textContent).toBe(
      'Date (year)',
    );
    choose(host.querySelector('.gn-side-show-as')!, 'percentOfTotal');
    expect(grid.getPivot()!.values).toEqual([{ field: 'amount', showAs: 'percentOfTotal' }]);
    choose(host.querySelector('.gn-side-agg')!, 'max');
    expect(grid.getPivot()!.values).toEqual([
      { field: 'amount', showAs: 'percentOfTotal', aggregate: 'max' },
    ]);
    choose(host.querySelector('.gn-side-show-as')!, '');
    expect(grid.getPivot()!.values).toEqual([{ field: 'amount', aggregate: 'max' }]);
    choose(host.querySelector('.gn-side-interval')!, '');
    expect(grid.getPivot()!.rows).toEqual(['date']);
    // only date fields get the interval picker
    expect(host.querySelectorAll('.gn-side-interval')).toHaveLength(1);
  });
});

describe('with a data source', () => {
  it('leaves calculated values and shares out of the server request', async () => {
    const asked: unknown[] = [];
    const warn = console.warn;
    const warned: unknown[] = [];
    console.warn = (...a: unknown[]) => void warned.push(a);
    try {
      host = document.createElement('div');
      document.body.appendChild(host);
      grid = createGrid<Sale>(host, {
        columns: [
          { field: 'region', header: 'Region' },
          { field: 'amount', header: 'Amount', type: 'number' },
        ],
        dataSource: {
          getRows: (p) => {
            asked.push(p.pivot);
            return p.pivot
              ? (serverPivot(SALES, p) as never)
              : { rows: SALES.slice(p.startRow, p.endRow), rowCount: SALES.length };
          },
        },
        getRowId: (r) => r.id,
      });
      for (let i = 0; i < 100; i++) await Promise.resolve();
      grid.setPivot({
        rows: ['region'],
        values: [
          'amount',
          { field: 'amount', showAs: 'percentOfTotal' },
          { id: 'x', calculate: () => 1 },
        ],
      });
      for (let i = 0; i < 100; i++) await Promise.resolve();
      expect(asked.at(-1)).toMatchObject({ values: [{ field: 'amount', aggregate: 'sum' }] });
      expect(warned).toHaveLength(1);
      expect(grid.getPivotCellRows(null, 'pivot:0:*')).toBeNull();
    } finally {
      console.warn = warn;
    }
  });
});
