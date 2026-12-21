import { afterEach, describe, expect, it } from 'vitest';
import {
  createGrid,
  serverPivot,
  serverPivotDrillDown,
  type DataSourceParams,
  type Grid,
  type GridOptions,
  type PivotConfig,
  type PivotDrillDownParams,
} from '../src';

interface Sale {
  id: number;
  region: string;
  city: string;
  year: number;
  date: Date;
  amount: number;
  cost: number;
}

const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);
const SALES: Sale[] = [
  { id: 1, region: 'North', city: 'Hanoi', year: 2025, date: d(2025, 1, 5), amount: 100, cost: 60 },
  { id: 2, region: 'North', city: 'Hanoi', year: 2026, date: d(2026, 2, 3), amount: 50, cost: 20 },
  {
    id: 3,
    region: 'North',
    city: 'Haiphong',
    year: 2025,
    date: d(2025, 4, 1),
    amount: 30,
    cost: 10,
  },
  { id: 4, region: 'North', city: 'Hue', year: 2026, date: d(2026, 3, 9), amount: 70, cost: 30 },
  {
    id: 5,
    region: 'South',
    city: 'Saigon',
    year: 2025,
    date: d(2025, 6, 9),
    amount: 200,
    cost: 150,
  },
  { id: 6, region: 'South', city: 'Saigon', year: 2026, date: d(2026, 7, 2), amount: 20, cost: 5 },
  { id: 7, region: 'South', city: 'Cantho', year: 2026, date: d(2026, 8, 8), amount: 90, cost: 40 },
];

const COLUMNS: GridOptions<Sale>['columns'] = [
  { field: 'region', header: 'Region' },
  { field: 'city', header: 'City' },
  { field: 'year', header: 'Year' },
  { field: 'date', header: 'Date', type: 'date' },
  { field: 'amount', header: 'Amount', type: 'number' },
  { field: 'cost', header: 'Cost', type: 'number' },
];

const hosts: HTMLElement[] = [];
const grids: Grid<Sale>[] = [];

function make(extra: Partial<GridOptions<Sale>> = {}): Grid<Sale> {
  const host = document.createElement('div');
  document.body.appendChild(host);
  hosts.push(host);
  const grid = createGrid<Sale>(host, {
    columns: COLUMNS,
    getRowId: (r) => r.id,
    groupDefaultExpanded: true,
    ...(extra.dataSource ? {} : { rowData: SALES.map((r) => ({ ...r })) }),
    ...extra,
  });
  grids.push(grid);
  return grid;
}

/** A data source over SALES that answers through JSON, as a real server would. */
function server(support: { showAs?: boolean; calculate?: boolean; drillDown?: boolean } = {}) {
  const asked: DataSourceParams[] = [];
  return {
    asked,
    source: {
      pivotSupport: support,
      getRows: (p: DataSourceParams) => {
        asked.push(p);
        const wire = JSON.parse(JSON.stringify({ ...p, signal: undefined }));
        const answer = p.pivot
          ? serverPivot(SALES, wire)
          : { rows: SALES.slice(p.startRow, p.endRow), rowCount: SALES.length };
        return JSON.parse(JSON.stringify(answer));
      },
    },
  };
}

const settle = async () => {
  for (let i = 0; i < 300; i++) await Promise.resolve();
};

/** What the grid shows: each displayed row's keys and value cells, and the footer totals. */
function shown(grid: Grid<Sale>) {
  const core = (grid as any).core;
  const valueCols = core.columns.all.filter((c: any) => c.colId.startsWith('pivot:'));
  const round = (v: unknown) => (typeof v === 'number' ? Math.round(v * 1e9) / 1e9 : (v ?? null));
  const rows = core.display.rows.map((n: any) =>
    n.group
      ? ['group', n.group.key, ...valueCols.map((c: any) => round(n.group.aggregates[c.colId]))]
      : [
          'row',
          core.columns.find('region')?.getValue(n.data) ?? null,
          core.columns.find('city')?.getValue(n.data) ?? null,
          ...valueCols.map((c: any) => round(c.getValue(n.data))),
        ],
  );
  const totals = valueCols.map((c: any) => round(core.display.totals[c.colId]));
  return { cols: valueCols.map((c: any) => c.colId), rows, totals };
}

afterEach(() => {
  grids.splice(0).forEach((g) => g.destroy());
  hosts.splice(0).forEach((h) => h.remove());
  document.querySelectorAll('dialog').forEach((x) => x.remove());
});

const ANALYSIS: PivotConfig<Sale> = {
  rows: ['region', 'city'],
  columns: ['year'],
  values: [
    'amount',
    { field: 'cost', hidden: true },
    { field: 'amount', id: 'share', showAs: 'percentOfTotal' },
    { field: 'amount', id: 'parent', showAs: 'percentOfParentRow' },
    { field: 'amount', id: 'run', showAs: 'runningTotal' },
    { field: 'amount', id: 'change', showAs: { differenceFrom: 'year' } },
    { field: 'amount', id: 'rank', showAs: 'rank' },
    { id: 'margin', calculate: 'amount - cost' },
    { id: 'rate', calculate: 'IF(amount = 0, 0, margin / amount)', showAs: 'percentOfColumn' },
  ],
};

describe('calculated values as expressions', () => {
  it('work out as the same function would', () => {
    const grid = make();
    const values: PivotConfig<Sale>['values'] = [
      'amount',
      'cost',
      { id: 'margin', calculate: 'amount - cost' },
      { id: 'rate', calculate: 'margin / amount' },
    ];
    const byText = grid.computePivot({ rows: ['region'], values });
    const byCode = grid.computePivot({
      rows: ['region'],
      values: [
        'amount',
        'cost',
        { id: 'margin', calculate: (v) => v.amount! - v.cost! },
        { id: 'rate', calculate: (v) => v.margin! / v.amount! },
      ],
    });
    expect(byText.rows).toEqual(byCode.rows);
    expect(byText.totals).toEqual(byCode.totals);
    expect(byText.rows[0]['pivot:2:*']).toBe(130);
    expect(byText.columns.map((c) => c.header)).toContain('margin');
  });

  it('give a blank for unknown names, bad syntax and errors', () => {
    const grid = make();
    const p = grid.computePivot({
      rows: ['region'],
      values: [
        'amount',
        { id: 'a', calculate: 'nothing + 1' },
        { id: 'b', calculate: 'amount +' },
        { id: 'c', calculate: 'amount / 0' },
        { id: 'd', calculate: 'ROUND([amount] / 3, 1)' },
        { id: 'e', calculate: 'AMOUNT * 2' },
      ],
    });
    const north = p.rows[0];
    expect([north['pivot:1:*'], north['pivot:2:*'], north['pivot:3:*']]).toEqual([
      null,
      null,
      null,
    ]);
    expect(north['pivot:4:*']).toBe(83.3);
    expect(north['pivot:5:*']).toBe(500);
  });
});

describe('pivot values on the server', () => {
  it('sends showAs, hidden values and expressions when the data source works them out', async () => {
    const { source, asked } = server({ showAs: true, calculate: true });
    const grid = make({ dataSource: source });
    await settle();
    grid.setPivot(ANALYSIS);
    await settle();
    const pivot = asked.at(-1)!.pivot!;
    expect(pivot.values[0]).toEqual({ field: 'amount', aggregate: 'sum' });
    expect(pivot.values[1]).toEqual({ field: 'cost', aggregate: 'sum', hidden: true });
    expect(pivot.values[2]).toEqual({
      field: 'amount',
      aggregate: 'sum',
      id: 'share',
      showAs: 'percentOfTotal',
    });
    expect(pivot.values[7]).toEqual({
      field: '',
      aggregate: '',
      id: 'margin',
      calculate: 'amount - cost',
    });
  });

  it('shows the same rows, subtotals and totals as in memory', async () => {
    const memory = make();
    memory.setPivot(ANALYSIS);
    const { source } = server({ showAs: true, calculate: true });
    const remote = make({ dataSource: source });
    await settle();
    remote.setPivot(ANALYSIS);
    await settle();
    const a = shown(memory);
    const b = shown(remote);
    expect(b.cols).toEqual(a.cols);
    expect(b.cols.length).toBeGreaterThan(10);
    expect(b.rows).toEqual(a.rows);
    expect(b.totals).toEqual(a.totals);
    // the formats follow the value as in memory
    const fmt = (g: Grid<Sale>) =>
      (g as any).core.columns.all.map((c: any) => JSON.stringify(c.def.numberFormat ?? null));
    expect(fmt(remote)).toEqual(fmt(memory));
  });

  it('keeps the warning and leaves values out without support, and functions always', async () => {
    const warn = console.warn;
    const warned: unknown[] = [];
    console.warn = (...a: unknown[]) => void warned.push(a);
    try {
      const plain = server();
      const g1 = make({ dataSource: plain.source });
      await settle();
      g1.setPivot(ANALYSIS);
      await settle();
      expect(plain.asked.at(-1)!.pivot!.values).toEqual([{ field: 'amount', aggregate: 'sum' }]);
      expect(warned).toHaveLength(1);

      const calc = server({ calculate: true });
      const g2 = make({ dataSource: calc.source });
      await settle();
      g2.setPivot({
        rows: ['region'],
        values: [
          'amount',
          { id: 'fn', calculate: () => 1 },
          { id: 'text', calculate: 'amount * 2' },
          { field: 'amount', showAs: 'percentOfTotal' },
        ],
      });
      await settle();
      expect(calc.asked.at(-1)!.pivot!.values.map((v) => v.id ?? v.field)).toEqual([
        'amount',
        'text',
      ]);
      expect(warned).toHaveLength(2);
      expect(shown(g2).rows[0]).toEqual(['row', 'North', null, 250, 500]);
    } finally {
      console.warn = warn;
    }
  });
});

describe('pivot drill-down on the server', () => {
  it('asks getRows with the cell keys and hands a data source to the hook', async () => {
    const { source, asked } = server({ drillDown: true });
    const got: PivotDrillDownParams<Sale>[] = [];
    const grid = make({ dataSource: source, pivotDrillDown: (p) => void got.push(p) });
    await settle();
    grid.setPivot({ rows: ['region', 'city'], columns: ['date:year'], values: ['amount'] });
    await settle();
    expect(grid.getPivotCellRows(null, 'pivot:0:*')).toBeNull();
    const core = (grid as any).core;
    const hanoi = core.display.rows.find((n: any) => !n.group && n.data.city === 'Hanoi');
    // the 2026 column (keys of date intervals are dates, sent as text)
    const colId = core.columns.all.filter(
      (c: any) => c.colId.startsWith('pivot:0:') && !c.colId.endsWith('*'),
    )[1].colId;
    expect(core.pivot.drillDown(hanoi, colId)).toBe(true);
    const p = got[0];
    expect(p.rows).toEqual([]);
    expect(p.rowKeys).toEqual(['North', 'Hanoi']);
    expect(p.columnKeys).toHaveLength(1);
    expect(p.cellValue).toBe(50);
    const answer = await p.dataSource!.getRows({
      startRow: 0,
      endRow: 100,
      sort: [],
      filter: {},
      quickFilter: '',
      groupBy: [],
      groupKeys: [],
      signal: new AbortController().signal,
    });
    expect(asked.at(-1)!.pivotDrillDown).toMatchObject({
      valueIndex: 0,
      rowKeys: ['North', 'Hanoi'],
    });
    expect(answer.rows.map((r) => r.id)).toEqual([2]);

    // a subtotal, then the grand total of a column
    const north = core.display.rows.find((n: any) => n.group?.key === 'North');
    core.pivot.drillDown(north, colId);
    const rows = await got[1].dataSource!.getRows({ ...asked[0], startRow: 0, endRow: 100 });
    expect(got[1].rowKeys).toEqual(['North']);
    expect(rows.rows.map((r) => r.id)).toEqual([2, 4]);
    core.pivot.drillDown(null, colId);
    const all = await got[2].dataSource!.getRows({ ...asked[0], startRow: 0, endRow: 100 });
    expect(all.rowCount).toBe(4);
  });

  it('is off without drillDown support', async () => {
    const { source } = server({ showAs: true });
    const got: unknown[] = [];
    const grid = make({ dataSource: source, pivotDrillDown: (p) => void got.push(p) });
    await settle();
    grid.setPivot({ rows: ['region'], values: ['amount'] });
    await settle();
    expect((grid as any).core.pivot.drillDown(null, 'pivot:0:*')).toBe(false);
    expect(got).toEqual([]);
  });

  it('shows the server rows in the built-in dialog', async () => {
    const { source } = server({ drillDown: true });
    const grid = make({ dataSource: source, pivotDrillDown: true });
    await settle();
    grid.setPivot({ rows: ['region'], values: ['amount'] });
    await settle();
    expect(grid.openPivotDrillDown(null, 'pivot:0:*')).toBe(true);
    const dialog = document.querySelector('.gn-pivot-drill')!;
    expect(dialog.querySelector('h2')!.textContent).toContain('…');
    await settle();
    expect(dialog.querySelector('h2')!.textContent).toContain('7');
    const inner = (grid as any).core.pivot.drill.grid as Grid<Sale>;
    expect(inner.getRowData().length).toBe(7);
  });

  it('serverPivotDrillDown sorts and pages, keys sent as JSON', () => {
    const params = JSON.parse(
      JSON.stringify({
        startRow: 0,
        endRow: 2,
        sort: [{ colId: 'amount', dir: 'desc' }],
        filter: {},
        quickFilter: '',
        groupBy: [],
        groupKeys: [],
        pivot: { rows: ['region'], columns: ['date:year'], values: [], rowTotals: true },
        pivotDrillDown: {
          colId: 'x',
          valueIndex: 0,
          rowKeys: ['South'],
          columnKeys: [d(2026, 1, 1)],
        },
      }),
    );
    const res = serverPivotDrillDown(SALES, params);
    expect(res.rowCount).toBe(2);
    expect(res.rows.map((r) => r.id)).toEqual([7, 6]);
  });
});
