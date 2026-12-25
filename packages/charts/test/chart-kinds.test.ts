import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid } from 'gridnova';
import type { RangeChartData } from '../src';
import { drawChart, svgDocument } from '../src/RangeChart';
import { boxStats, squarify } from '../src/kinds';

interface Row {
  id: number;
  region: string;
  sales: number;
  cost: number;
}

let host: HTMLElement;
let grid: Grid<Row>;

const ROWS: Row[] = [
  { id: 1, region: 'North', sales: 40, cost: 10 },
  { id: 2, region: 'South', sales: 25, cost: 20 },
  { id: 3, region: 'East', sales: 20, cost: 5 },
  { id: 4, region: 'West', sales: 15, cost: 30 },
];
const ALL = { startRow: 0, endRow: 3, startCol: 0, endCol: 2 };

function make(): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [
      { field: 'region', header: 'Region' },
      { field: 'sales', header: 'Sales', type: 'number' },
      { field: 'cost', header: 'Cost', type: 'number' },
    ],
    rowData: ROWS.map((r) => ({ ...r })),
    getRowId: (r) => r.id,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const DATA: RangeChartData = {
  categories: ['A', 'B', 'C', 'D'],
  series: [
    { colId: 'x', name: 'X', values: [40, -10, 25, null] },
    { colId: 'y', name: 'Y', values: [5, 15, 10, 20] },
  ],
};
const draw = (type: Parameters<typeof drawChart>[1], format = {}, data = DATA) =>
  drawChart(data, type, 400, 260, 'en', {}, format);
const texts = (s: Element, sel: string) => [...s.querySelectorAll(sel)].map((t) => t.textContent);
const titles = (s: Element, sel = '.gn-chart-mark') =>
  [...s.querySelectorAll(sel)].map((m) => m.querySelector('title')?.textContent);

describe('chart kinds', () => {
  it('draws a doughnut: a ring of slices with the total in the hole', () => {
    const s = draw('doughnut');
    expect(s.querySelectorAll('path.gn-chart-mark')).toHaveLength(2); // B is negative, D empty
    expect(texts(s, '.gn-chart-center-value')).toEqual(['65']);
    expect(titles(s)[0]).toBe('A: 40 (62%)');
    // the legend sits at the right and names the categories
    expect(texts(s, '.gn-chart-legend-text')).toEqual(['A', 'C']);
  });

  it('counts values into bins on round edges in a histogram', () => {
    const values = [1, 2, 2, 3, 3, 3, 4, 4, 9];
    const s = draw(
      'histogram',
      {},
      {
        categories: values.map(String),
        series: [{ colId: 'v', name: 'V', values }],
      },
    );
    const bins = [...s.querySelectorAll('rect.gn-chart-bin')];
    const counts = titles(s, 'rect.gn-chart-bin').map((t) => Number(t!.split(': ').pop()));
    expect(counts.reduce((a, b) => a + b, 0)).toBe(values.length);
    expect(bins.length).toBeGreaterThan(2);
    expect(titles(s, 'rect.gn-chart-bin')[0]).toMatch(/^V · 0 to 2: 1$/);
  });

  it('adds up steps to a total in a waterfall', () => {
    const s = draw('waterfall');
    const bars = [...s.querySelectorAll('rect.gn-chart-mark')];
    expect(bars).toHaveLength(5); // four steps and the total
    expect(bars.map((b) => b.getAttribute('class')!.split(' ').pop())).toEqual([
      'gn-chart-increase',
      'gn-chart-decrease',
      'gn-chart-increase',
      'gn-chart-increase',
      'gn-chart-total',
    ]);
    expect(titles(s)[1]).toBe('B: -10 → 30');
    expect(titles(s)[4]).toBe('Total: 55');
    expect(s.querySelectorAll('.gn-chart-connector')).toHaveLength(4);
    expect(texts(s, '.gn-chart-legend-text')).toEqual(['Increase', 'Decrease', 'Total']);
  });

  it('lays out a treemap whose boxes fill the area in proportion', () => {
    const tiles = squarify(
      [
        { i: 0, name: 'a', value: 6 },
        { i: 1, name: 'b', value: 3 },
        { i: 2, name: 'c', value: 1 },
      ],
      { x: 0, y: 0, width: 100, height: 50 },
    );
    const area = tiles.reduce((t, b) => t + b.w * b.h, 0);
    expect(area).toBeCloseTo(5000, 5);
    expect(tiles.find((t) => t.name === 'a')!.w * tiles.find((t) => t.name === 'a')!.h).toBeCloseTo(
      3000,
      5,
    );
    const s = draw('treemap');
    expect(s.querySelectorAll('rect.gn-chart-tile')).toHaveLength(2); // the positive values
    expect(texts(s, '.gn-chart-tile-label:not(.gn-chart-tile-value)')).toContain('A');
  });

  it('colors every value of a heatmap, categories down and series across', () => {
    const s = draw('heatmap');
    expect(s.querySelectorAll('rect.gn-chart-heat')).toHaveLength(7);
    expect(s.querySelectorAll('rect.gn-chart-heat-empty')).toHaveLength(1);
    expect(texts(s, '.gn-chart-tick-x')).toEqual(['X', 'Y']);
    expect(titles(s, 'rect.gn-chart-heat')[0]).toBe('A · X: 40');
  });

  it('draws each series round the categories in a radar', () => {
    const s = draw('radar');
    expect(s.querySelectorAll('path.gn-chart-radar-area')).toHaveLength(2);
    expect(texts(s, '.gn-chart-tick-spoke')).toEqual(['A', 'B', 'C', 'D']);
    expect(s.querySelectorAll('.gn-chart-dot')).toHaveLength(7);
  });

  it('draws quartiles, whiskers and outliers in a box plot', () => {
    const st = boxStats([1, 2, 3, 4, 5, 6, 7, 8, 100]);
    expect(st.median).toBe(5);
    expect(st.q1).toBe(3);
    expect(st.q3).toBe(7);
    expect(st.high).toBe(8);
    expect(st.outliers).toEqual([100]);
    const s = draw(
      'boxPlot',
      {},
      {
        categories: [],
        series: [{ colId: 'v', name: 'V', values: [1, 2, 3, 4, 5, 6, 7, 8, 100] }],
      },
    );
    // categories are not needed: the boxes are the series
    expect(s.querySelector('.gn-chart-empty')).not.toBeNull();
    const t = draw(
      'boxPlot',
      {},
      {
        categories: ['1', '2', '3', '4', '5', '6', '7', '8', '9'],
        series: [{ colId: 'v', name: 'V', values: [1, 2, 3, 4, 5, 6, 7, 8, 100] }],
      },
    );
    expect(t.querySelectorAll('rect.gn-chart-box-body')).toHaveLength(1);
    expect(t.querySelectorAll('.gn-chart-outlier')).toHaveLength(1);
    expect(titles(t, 'rect.gn-chart-box-body')[0]).toBe('V: min 1, Q1 3, median 5, Q3 7, max 100');
  });

  it('marks the marks of each category for cross-filtering', () => {
    for (const type of ['bar', 'line', 'pie', 'treemap', 'heatmap', 'waterfall'] as const) {
      const s = draw(type);
      const first = s.querySelector('[data-i="0"]');
      expect(first, type).not.toBeNull();
    }
  });
});

describe('chart format', () => {
  it('hides series and keeps the colors of the others', () => {
    const s = draw('bar', { hidden: ['x'] });
    expect(titles(s).every((t) => t!.includes(' · Y: '))).toBe(true);
    const fill = (s.querySelector('rect.gn-chart-mark') as SVGElement).style.fill;
    expect(fill).toBe('var(--gn-chart-2)');
  });

  it('takes colors by series, category or role', () => {
    const bar = draw('bar', { colors: { x: 'rgb(1, 2, 3)' } });
    expect((bar.querySelector('rect.gn-chart-mark') as SVGElement).style.fill).toBe('rgb(1, 2, 3)');
    const pie = draw('pie', { colors: { C: 'rgb(4, 5, 6)' } });
    expect((pie.querySelectorAll('path.gn-chart-mark')[1] as SVGElement).style.fill).toBe(
      'rgb(4, 5, 6)',
    );
    const fall = draw('waterfall', { colors: { total: 'rgb(7, 8, 9)' } });
    expect((fall.querySelector('.gn-chart-total') as SVGElement).style.fill).toBe('rgb(7, 8, 9)');
  });

  it('puts the legend where asked, or leaves it out', () => {
    const top = draw('bar');
    const y = (s: SVGSVGElement) =>
      Number(s.querySelector('.gn-chart-legend-text')!.getAttribute('y'));
    expect(y(top)).toBeLessThan(30);
    expect(y(draw('bar', { legend: 'bottom' }))).toBeGreaterThan(230);
    const right = draw('bar', { legend: 'right' });
    expect(Number(right.querySelector('.gn-chart-legend-text')!.getAttribute('x'))).toBeGreaterThan(
      250,
    );
    expect(draw('bar', { legend: 'none' }).querySelector('.gn-chart-legend')).toBeNull();
  });

  it('writes data labels, axis titles and a fixed value range', () => {
    const s = draw('bar', {
      dataLabels: true,
      xTitle: 'Quarter',
      yTitle: 'Amount',
      yMin: 0,
      yMax: 100,
    });
    expect(texts(s, '.gn-chart-label')).toContain('40');
    expect(texts(s, '.gn-chart-axis-title')).toEqual(['Quarter', 'Amount']);
    const ticks = texts(s, '.gn-chart-tick-y');
    expect(ticks[0]).toBe('0');
    expect(ticks[ticks.length - 1]).toBe('100');
    // B is below the axis minimum: its bar stays inside the plot
    const tops = [...s.querySelectorAll('rect.gn-chart-mark')].map((r) =>
      Number(r.getAttribute('y')),
    );
    expect(Math.min(...tops)).toBeGreaterThanOrEqual(0);
  });
});

describe('chart panel', () => {
  it('edits the format in its panel and reports it', () => {
    grid = make();
    const chart = grid.openChart({ range: ALL })!;
    const panel = chart.element;
    panel.querySelector<HTMLButtonElement>('.gn-chart-format-btn')!.click();
    const side = panel.querySelector('.gn-chart-side')!;
    expect(side).not.toBeNull();
    const boxes = side.querySelectorAll<HTMLInputElement>(
      '.gn-chart-side-series input[type=checkbox]',
    );
    expect(boxes).toHaveLength(2);
    boxes[1].click();
    expect(chart.getFormat().hidden).toEqual(['cost']);
    expect(titles(panel).every((t) => t!.includes(' · Sales: '))).toBe(true);
    const legend = side.querySelector<HTMLSelectElement>('.gn-chart-side-legend')!;
    legend.value = 'none';
    legend.dispatchEvent(new Event('change'));
    expect(chart.getFormat().legend).toBe('none');
    const title = side.querySelector<HTMLInputElement>('.gn-chart-side-yTitle')!;
    title.value = 'EUR';
    title.dispatchEvent(new Event('input'));
    expect(texts(panel, '.gn-chart-axis-title')).toEqual(['EUR']);
    // the panel stays open, the input keeps its place
    expect(panel.querySelector('.gn-chart-side-yTitle')).toBe(title);
    chart.setFormat({ yTitle: undefined, dataLabels: true });
    expect(chart.getFormat()).toEqual({ hidden: ['cost'], legend: 'none', dataLabels: true });
    expect(panel.querySelectorAll('.gn-chart-label').length).toBeGreaterThan(0);
  });

  it('switches to the new kinds from its buttons', () => {
    grid = make();
    const chart = grid.openChart({ range: ALL, types: ['bar', 'doughnut', 'treemap'] })!;
    chart.element.querySelector<HTMLButtonElement>('[data-type="treemap"]')!.click();
    expect(chart.type).toBe('treemap');
    expect(chart.element.querySelectorAll('rect.gn-chart-tile')).toHaveLength(4);
    expect(texts(chart.element, '.gn-chart-type')).toEqual(['Bar', 'Doughnut', 'Treemap']);
  });

  it('exports a standalone SVG and offers PNG and SVG downloads', () => {
    grid = make();
    const chart = grid.openChart({ range: ALL })!;
    const doc = chart.toSvg();
    expect(doc.startsWith('<svg')).toBe(true);
    expect(doc).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(doc).not.toContain('style=');
    expect(doc).toContain('<title>North · Sales: 40</title>');
    const svgEl = chart.element.querySelector<SVGSVGElement>('svg.gn-chart-svg')!;
    expect(svgDocument(svgEl, '#fff')).toContain('<rect width="100%" height="100%" fill="#fff"');
    const btn = chart.element.querySelector<HTMLButtonElement>('.gn-chart-download-btn')!;
    btn.click();
    expect(texts(chart.element, '.gn-chart-download-item')).toEqual(['PNG image', 'SVG image']);
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    btn.click();
    expect(chart.element.querySelector('.gn-chart-download-menu')).toBeNull();
    expect(
      grid.openChart({ range: ALL, tools: false })!.element.querySelector('.gn-chart-tool'),
    ).toBeNull();
  });

  it('cross-filters the grid by the category clicked, and keeps showing every category', () => {
    grid = make();
    const chart = grid.openChart({ range: ALL, crossFilter: true })!;
    const bar = () => chart.element.querySelector<SVGElement>('rect.gn-chart-mark[data-i="1"]')!;
    bar().dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(grid.getDisplayedRows().map((r) => r.region)).toEqual(['South']);
    expect(chart.getData().categories).toEqual(['North', 'South', 'East', 'West']);
    expect(chart.element.querySelectorAll('.gn-chart-dim').length).toBeGreaterThan(0);
    expect(bar().classList.contains('gn-chart-dim')).toBe(false);
    // the same category again clears the filter
    bar().dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(grid.getDisplayedRows()).toHaveLength(4);
    expect(chart.element.querySelectorAll('.gn-chart-dim')).toHaveLength(0);
    // a filter cleared elsewhere lets the chart go of its highlight
    bar().dispatchEvent(new MouseEvent('click', { bubbles: true }));
    grid.setFilterModel({});
    expect(chart.element.querySelectorAll('.gn-chart-dim')).toHaveLength(0);
  });
});
