import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid } from 'gridnova';
import { pivotChartData, type RangeChartData } from '../src';
import { drawChart } from '../src/RangeChart';

interface Row {
  id: number;
  month: string;
  region: string;
  sales: number;
  margin: number | null;
}

let host: HTMLElement;
let grid: Grid<Row>;

const ROWS: Row[] = [
  { id: 1, month: 'Jan', region: 'North', sales: 100, margin: 0.2 },
  { id: 2, month: 'Jan', region: 'South', sales: 60, margin: 0.3 },
  { id: 3, month: 'Feb', region: 'North', sales: 80, margin: null },
  { id: 4, month: 'Feb', region: 'South', sales: 120, margin: 0.25 },
];

function make(): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [
      { field: 'month' },
      { field: 'region' },
      { field: 'sales', header: 'Sales', type: 'number' },
      { field: 'margin', header: 'Margin', type: 'number' },
    ],
    rowData: ROWS.map((r) => ({ ...r })),
    getRowId: (r) => r.id,
    editable: true,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const DATA: RangeChartData = {
  categories: ['Q1', 'Q2', 'Q3'],
  series: [
    { colId: 'a', name: 'A', values: [10, 20, 30] },
    { colId: 'b', name: 'B', values: [30, 20, null] },
  ],
};
const draw = (type: Parameters<typeof drawChart>[1], opts = {}, data = DATA) =>
  drawChart(data, type, 400, 240, 'en', opts);
const heights = (svgEl: SVGSVGElement) =>
  [...svgEl.querySelectorAll('rect.gn-chart-mark')].map((r) => Number(r.getAttribute('height')));

describe('chart types', () => {
  it('stacks bars: one bar per category, segments end to end', () => {
    const s = draw('stackedBar');
    const rects = [...s.querySelectorAll('rect.gn-chart-mark')];
    expect(rects).toHaveLength(5); // the empty segment is not drawn
    // Q1: A (10) sits right under B (30), in the same column
    const q1 = rects.filter((r) => r.querySelector('title')!.textContent!.startsWith('Q1'));
    expect(q1[0].getAttribute('x')).toBe(q1[1].getAttribute('x'));
    const a = Number(q1[0].getAttribute('y'));
    const b = Number(q1[1].getAttribute('y')) + Number(q1[1].getAttribute('height'));
    expect(Math.abs(a - b)).toBeLessThan(0.01);
  });

  it('scales a 100% bar to the same height in every category', () => {
    const s = draw(
      'percentBar',
      {},
      {
        categories: ['x', 'y'],
        series: [
          { colId: 'a', name: 'A', values: [1, 30] },
          { colId: 'b', name: 'B', values: [3, 10] },
        ],
      },
    );
    const h = heights(s);
    expect(h[0] + h[2]).toBeCloseTo(h[1] + h[3], 5);
    expect(s.querySelector('rect.gn-chart-mark title')!.textContent).toBe('x · A: 1 (25%)');
    expect([...s.querySelectorAll('.gn-chart-tick-y')].map((t) => t.textContent)).toContain('100%');
  });

  it('draws areas, filled to the axis or stacked', () => {
    expect(draw('area').querySelectorAll('path.gn-chart-area')).toHaveLength(2);
    const stacked = draw('stackedArea');
    expect(stacked.querySelectorAll('path.gn-chart-area')).toHaveLength(2);
    expect(stacked.querySelectorAll('.gn-chart-dot')).toHaveLength(5);
  });

  it('draws a combo: the first series as bars, the others as lines', () => {
    const s = draw('combo');
    expect(s.querySelectorAll('rect.gn-chart-mark')).toHaveLength(3);
    expect(s.querySelectorAll('path.gn-chart-line')).toHaveLength(1);
    // series options pick the kind per series in any chart
    const own = draw('bar', { b: { type: 'area' } });
    expect(own.querySelectorAll('rect.gn-chart-mark')).toHaveLength(3);
    expect(own.querySelectorAll('path.gn-chart-area')).toHaveLength(1);
  });

  it('puts a series on a second axis at the right', () => {
    const data: RangeChartData = {
      categories: ['Q1', 'Q2'],
      series: [
        { colId: 'sales', name: 'Sales', values: [1000, 2000] },
        { colId: 'rate', name: 'Rate', values: [0.1, 0.4] },
      ],
    };
    const one = draw('combo', {}, data);
    expect(one.querySelectorAll('.gn-chart-tick-y2')).toHaveLength(0);
    const two = draw('combo', { rate: { axis: 'secondary' } }, data);
    const right = [...two.querySelectorAll('.gn-chart-tick-y2')].map((t) => t.textContent);
    expect(right).toContain('0.4');
    expect(two.querySelector('.gn-chart-secondary')).not.toBeNull();
    // the rate line uses the plot's full height, not a flat line at the bottom
    const dots = [...two.querySelectorAll('.gn-chart-dot')].map((d) =>
      Number(d.getAttribute('cy')),
    );
    expect(Math.abs(dots[0] - dots[1])).toBeGreaterThan(50);
    expect([...two.querySelectorAll('.gn-chart-legend-text')].map((t) => t.textContent)).toEqual([
      'Sales',
      'Rate (→)',
    ]);
  });

  it('plots the first series as x in a scatter', () => {
    const s = draw('scatter');
    const points = s.querySelectorAll('.gn-chart-point');
    expect(points).toHaveLength(2); // B is y; its third value is missing
    expect(points[0].querySelector('title')!.textContent).toBe('Q1 · A: 10, B: 30');
    const one = draw('scatter', {}, { categories: ['a', 'b', 'c'], series: [DATA.series[0]] });
    expect(one.querySelectorAll('.gn-chart-point')).toHaveLength(3);
  });

  it('offers the chosen type buttons in a range chart', () => {
    grid = make();
    const chart = grid.openChart({
      range: { startRow: 0, endRow: 3, startCol: 0, endCol: 3 },
      types: ['combo', 'stackedBar', 'scatter'],
      type: 'combo',
      series: { margin: { axis: 'secondary' } },
    })!;
    const buttons = [...chart.element.querySelectorAll<HTMLButtonElement>('.gn-chart-type')];
    expect(buttons.map((b) => b.textContent)).toEqual(['Combo', 'Stacked', 'Scatter']);
    expect(buttons[0].getAttribute('aria-pressed')).toBe('true');
    expect(chart.element.querySelectorAll('.gn-chart-tick-y2').length).toBeGreaterThan(0);
    buttons[1].click();
    expect(chart.type).toBe('stackedBar');
    chart.setSeries({});
    chart.close();
  });
});

describe('pivot charts', () => {
  it('chart the pivot rows as categories and its columns as series', () => {
    grid = make();
    const result = grid.computePivot({ rows: ['month'], columns: ['region'], values: ['sales'] });
    const data = pivotChartData(result);
    expect(data.categories).toEqual(['Feb', 'Jan']);
    expect(data.series.map((s) => s.name)).toEqual(['North', 'South']);
    expect(data.series[0].values).toEqual([80, 100]);
  });

  it('name series by value and column when there are several values', () => {
    grid = make();
    const data = pivotChartData(
      grid.computePivot({ rows: ['region'], columns: ['month'], values: ['sales', 'margin'] }),
    );
    expect(data.series).toHaveLength(4);
    expect(data.series[0].name).toMatch(/Feb · Sum of Sales/);
  });

  it('keep the value columns when there are no column fields', () => {
    grid = make();
    const data = pivotChartData(grid.computePivot({ rows: ['region'], values: ['sales'] }));
    expect(data).toEqual({
      categories: ['North', 'South'],
      series: [expect.objectContaining({ values: [180, 180] })],
    });
  });

  it('opens on the grid pivot and follows it', async () => {
    grid = make();
    expect(grid.openPivotChart()).toBeNull();
    grid.setPivot({ rows: ['month'], columns: ['region'], values: ['sales'] });
    const chart = grid.openPivotChart({ type: 'stackedBar' })!;
    expect(chart.element.querySelectorAll('rect.gn-chart-mark')).toHaveLength(4);
    expect(chart.getData().categories).toEqual(['Feb', 'Jan']);
    grid.setPivot({ rows: ['region'], values: ['sales'] });
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    expect(chart.getData().categories).toEqual(['North', 'South']);
    expect(chart.element.querySelectorAll('rect.gn-chart-mark')).toHaveLength(2);
    chart.close();
  });

  it('chart a pivot of their own, and follow edits of the rows', async () => {
    grid = make();
    const box = document.createElement('div');
    document.body.appendChild(box);
    const chart = grid.openPivotChart({
      pivot: { rows: ['region'], values: ['sales'] },
      container: box,
    })!;
    expect(chart.getData().series[0].values).toEqual([180, 180]);
    grid.setValue(1, 'sales', 200);
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    expect(chart.getData().series[0].values).toEqual([280, 180]);
    chart.setPivot({ rows: ['month'], values: ['sales'] });
    expect(chart.getData().categories).toEqual(['Feb', 'Jan']);
    chart.close();
    box.remove();
  });
});
