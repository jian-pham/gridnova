import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid } from '../src';

interface Sale {
  id: number;
  region: string;
  city: string;
  month: string;
  product: string;
  amount: number;
  qty: number;
}

const SALES: Sale[] = [
  { id: 1, region: 'North', city: 'Hanoi', month: 'Jan', product: 'Pen', amount: 100, qty: 1 },
  { id: 2, region: 'North', city: 'Hanoi', month: 'Feb', product: 'Pen', amount: 50, qty: 2 },
  { id: 3, region: 'North', city: 'Haiphong', month: 'Jan', product: 'Cup', amount: 30, qty: 3 },
  { id: 4, region: 'South', city: 'Saigon', month: 'Jan', product: 'Pen', amount: 200, qty: 4 },
  { id: 5, region: 'South', city: 'Saigon', month: 'Feb', product: 'Cup', amount: 10, qty: 5 },
];

let host: HTMLElement;
let grid: Grid<Sale>;

function make(): Grid<Sale> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Sale>(host, {
    columns: [
      { field: 'region', header: 'Region' },
      { field: 'city', header: 'City' },
      { field: 'month', header: 'Month' },
      { field: 'product', header: 'Product' },
      { field: 'amount', header: 'Amount', type: 'number' },
      { field: 'qty', header: 'Qty', type: 'number' },
      { colId: 'avgPrice', header: 'Unit', type: 'number', formula: 'amount / qty' },
    ],
    rowData: SALES.map((r) => ({ ...r })),
    getRowId: (r) => r.id,
    editable: true,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

/** Displayed rows as [first cell text, …values of the given columns]. */
const shown = (ids: string[]) =>
  grid
    .getDisplayedRows()
    .map((r) => ids.map((id) => (r as unknown as Record<string, unknown>)[id] ?? null));
const headers = () =>
  [...host.querySelectorAll('.gn-header-leaf .gn-header-label')].map((h) => h.textContent);

describe('computePivot', () => {
  it('turns values of a field into columns', () => {
    grid = make();
    const p = grid.computePivot({ rows: ['region'], columns: ['month'], values: ['amount'] });
    expect(p.rows).toEqual([
      { region: 'North', 'pivot:0:Feb': 50, 'pivot:0:Jan': 130, 'pivot:0:*': 180 },
      { region: 'South', 'pivot:0:Feb': 10, 'pivot:0:Jan': 200, 'pivot:0:*': 210 },
    ]);
    expect(p.totals).toEqual({ 'pivot:0:Feb': 60, 'pivot:0:Jan': 330, 'pivot:0:*': 390 });
    // one value: its name on top, the months under it, then the row total
    const top = p.columns[1];
    expect(top.header).toBe('Sum of Amount');
    expect(top.children!.map((c) => c.header)).toEqual(['Feb', 'Jan', 'Total']);
  });

  it('works out several values, counts and formula columns', () => {
    grid = make();
    const p = grid.computePivot({
      rows: ['product'],
      values: ['amount', 'region', { field: 'avgPrice', aggregate: 'max', header: 'Top unit' }],
    });
    expect(p.columns.map((c) => c.header)).toEqual([
      'Product',
      'Sum of Amount',
      'Count of Region',
      'Top unit',
    ]);
    expect(p.rows).toEqual([
      { product: 'Cup', 'pivot:0:*': 40, 'pivot:1:*': 2, 'pivot:2:*': 10 },
      { product: 'Pen', 'pivot:0:*': 350, 'pivot:1:*': 3, 'pivot:2:*': 100 },
    ]);
  });

  it('nests header groups for two column fields', () => {
    grid = make();
    const p = grid.computePivot({
      rows: ['region'],
      columns: ['month', 'product'],
      values: ['amount', 'qty'],
      rowTotals: false,
    });
    const jan = p.columns.find((c) => c.header === 'Jan')!;
    expect(jan.children!.map((c) => c.header)).toEqual(['Cup', 'Pen']);
    expect(jan.children![1].children!.map((c) => c.header)).toEqual([
      'Sum of Amount',
      'Sum of Qty',
    ]);
    expect(p.rows[1]['pivot:1:Jan/Pen']).toBe(4);
  });
});

describe('pivot mode', () => {
  it('shows the pivot and gives the rows back', () => {
    grid = make();
    grid.setSortModel([{ colId: 'amount', dir: 'desc' }]);
    grid.setPivot({ rows: ['region'], columns: ['month'], values: ['amount'] });
    expect(headers()).toEqual(['Region', 'Feb', 'Jan', 'Total']);
    expect(shown(['region', 'pivot:0:*'])).toEqual([
      ['North', 180],
      ['South', 210],
    ]);
    expect(host.querySelector('.gn-footer')!.textContent).toContain('390');
    expect(grid.getRowData()).toHaveLength(5); // the rows themselves are untouched

    grid.setPivot(null);
    expect(headers()[0]).toBe('Region');
    expect(headers()).toContain('Amount');
    expect(grid.getSortModel()).toEqual([{ colId: 'amount', dir: 'desc' }]);
    expect(grid.getDisplayedRows()[0].id).toBe(4);
  });

  it('is read-only, and sorts and filters the pivot rows', () => {
    grid = make();
    grid.setPivot({ rows: ['region'], values: ['amount'] });
    expect(grid.startEditing(0, 1)).toBe(false);
    grid.setSortModel([{ colId: 'pivot:0:*', dir: 'desc' }]);
    expect(shown(['region'])).toEqual([['South'], ['North']]);
    grid.setFilterModel({ 'pivot:0:*': { op: 'lt', value: 200 } });
    expect(shown(['region'])).toEqual([['North']]);
  });

  it('follows changes to the rows', async () => {
    grid = make();
    grid.setPivot({ rows: ['region'], columns: ['month'], values: ['amount'] });
    grid.setValue(1, 'amount', 1000);
    grid.addRows([
      { id: 6, region: 'West', city: 'Hue', month: 'Mar', product: 'Pen', amount: 5, qty: 1 },
    ]);
    await Promise.resolve();
    expect(shown(['region', 'pivot:0:*'])).toEqual([
      ['North', 1080],
      ['South', 210],
      ['West', 5],
    ]);
    expect(headers()).toEqual(['Region', 'Feb', 'Jan', 'Mar', 'Total']);
  });

  it('groups by the leading row fields with exact subtotals', () => {
    grid = make();
    grid.setPivot({
      rows: ['region', 'city'],
      values: [{ field: 'amount', aggregate: 'avg' }],
    });
    expect(grid.getGroupBy()).toEqual(['region']);
    const north = [...host.querySelectorAll('.gn-row-group[data-r="0"]')]
      .map((r) => r.textContent)
      .join('|');
    // average of the three North sales, not of the two city averages
    expect(north).toContain('60');
  });

  it('keeps pivot mode in the saved state', () => {
    grid = make();
    grid.setPivot({ rows: ['product'], values: ['qty'], filter: (r) => r.qty > 1 });
    const state = grid.getState();
    expect(state.pivot).toEqual({ rows: ['product'], columns: [], values: ['qty'] });
    grid.setPivot(null);
    expect(grid.getState().pivot).toBeNull();
    grid.setState({ pivot: state.pivot });
    expect(grid.getPivot()!.rows).toEqual(['product']);
    expect(shown(['product', 'pivot:0:*'])).toEqual([
      ['Cup', 8],
      ['Pen', 7],
    ]);
  });
});

describe('pivot tab of the side panel', () => {
  it('builds a pivot from the field buttons', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid<Sale>(host, {
      columns: [
        { field: 'region', header: 'Region' },
        { field: 'month', header: 'Month' },
        { field: 'amount', header: 'Amount', type: 'number' },
      ],
      rowData: SALES.map((r) => ({ ...r })),
      getRowId: (r) => r.id,
      sidePanel: { panels: ['columns', 'pivot'], open: 'pivot' },
    });
    const press = (colId: string, kind: string) =>
      host
        .querySelector<HTMLButtonElement>(`[data-col-id="${colId}"] .gn-side-pivot-${kind}`)!
        .click();
    press('region', 'rows');
    expect(grid.getPivot()).toBeNull(); // no value yet
    press('amount', 'values');
    expect(grid.getPivot()).toMatchObject({ rows: ['region'], values: ['amount'] });
    press('month', 'columns');
    expect(headers()).toEqual(['Region', 'Feb', 'Jan', 'Total']);

    const agg = host.querySelector<HTMLSelectElement>('.gn-side-agg')!;
    agg.value = 'max';
    agg.dispatchEvent(new Event('change'));
    expect(grid.getPivot()!.values).toEqual([{ field: 'amount', aggregate: 'max' }]);

    const mode = host.querySelector<HTMLInputElement>('.gn-side-pivot-mode input')!;
    mode.click();
    expect(grid.getPivot()).toBeNull();
    expect(headers()).toEqual(['Region', 'Month', 'Amount']);
    expect(host.querySelector<HTMLInputElement>('.gn-side-pivot-mode input')!.checked).toBe(false);
  });
});

describe('pivot with a data source', () => {
  it('asks the server for the pivot and builds columns from its keys', async () => {
    const { serverPivot } = await import('../src');
    const asked: unknown[] = [];
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid<Sale>(host, {
      columns: [
        { field: 'region', header: 'Region' },
        { field: 'city', header: 'City' },
        { field: 'month', header: 'Month' },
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
      groupDefaultExpanded: true,
    });
    const settle = async () => {
      for (let i = 0; i < 200; i++) await Promise.resolve();
    };
    await settle();
    grid.setPivot({ rows: ['region', 'city'], columns: ['month'], values: ['amount'] });
    await settle();
    expect(asked.at(-1)).toEqual({
      rows: ['region', 'city'],
      columns: ['month'],
      values: [{ field: 'amount', aggregate: 'sum' }],
      rowTotals: true,
    });
    expect(headers()).toEqual(['Region', 'City', 'Feb', 'Jan', 'Total']);
    // North group with the server's subtotals, then its cities
    expect(host.querySelector('.gn-row-group')!.textContent).toContain('North');
    expect(host.querySelector('.gn-footer')!.textContent).toContain('390');
    const north = grid.getDisplayedRows()[0] as unknown as Record<string, unknown>;
    expect(north.city).toBe('Haiphong');
    expect(north['pivot:0:Jan']).toBe(30);

    grid.setPivot(null);
    await settle();
    expect(asked.at(-1)).toBeUndefined();
    expect(headers()).toEqual(['Region', 'City', 'Month', 'Amount']);
  });
});

describe('pivot work', () => {
  it('builds the pivot once per change of the rows, not on every redraw', () => {
    grid = make();
    const pivot = (grid as any).core.pivot;
    let builds = 0;
    const compute = pivot.compute.bind(pivot);
    pivot.compute = (c: unknown) => (builds++, compute(c));
    grid.setPivot({ rows: ['region'], columns: ['month'], values: ['amount'] });
    expect(builds).toBe(1);
    grid.setSortModel([{ colId: 'region', dir: 'desc' }]);
    grid.expandAll();
    (grid as any).core.renderer.refresh(); // a redraw (grid.refresh() rereads the rows on purpose)
    expect(builds).toBe(1);
    grid.setValue(1, 'amount', 1000);
    grid.setSortModel([]);
    expect(builds).toBe(2);
  });
});
