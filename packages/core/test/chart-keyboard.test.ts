import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid } from '../src';
import { nextMark } from '../src/ui/RangeChart';

interface Row {
  id: number;
  month: string;
  north: number;
  south: number | null;
}

interface Sale {
  id: number;
  region: string;
  city: string;
  amount: number;
}

let host: HTMLElement;
let grid: Grid<any>;

function make(): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [
      { field: 'month' },
      { field: 'north', header: 'North', type: 'number' },
      { field: 'south', header: 'South', type: 'number' },
    ],
    rowData: [
      { id: 1, month: 'Jan', north: 10, south: 4 },
      { id: 2, month: 'Feb', north: 20, south: null },
      { id: 3, month: 'Mar', north: 15, south: 8 },
    ],
    getRowId: (r) => r.id,
  });
}

const SALES: Sale[] = [
  { id: 1, region: 'North', city: 'Hanoi', amount: 100 },
  { id: 2, region: 'North', city: 'Hanoi', amount: 50 },
  { id: 3, region: 'North', city: 'Haiphong', amount: 30 },
  { id: 4, region: 'South', city: 'Saigon', amount: 200 },
  { id: 5, region: 'South', city: 'Hanoi', amount: 5 },
];

function makeSales(): Grid<Sale> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Sale>(host, {
    columns: [
      { field: 'region', header: 'Region' },
      { field: 'city', header: 'City' },
      { field: 'amount', header: 'Amount', type: 'number' },
    ],
    rowData: SALES.map((r) => ({ ...r })),
    getRowId: (r) => r.id,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const ALL = { startRow: 0, endRow: 2, startCol: 0, endCol: 2 };

const press = (target: Element, key: string) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

function plotOf(chart: { element: HTMLElement }) {
  const plot = chart.element.querySelector<HTMLElement>('.gn-chart-plot')!;
  const live = chart.element.querySelector('.gn-chart-live')!;
  const focused = () => plot.querySelector('.gn-chart-focus > title')?.textContent;
  return { plot, live, focused };
}

describe('chart keyboard', () => {
  it('is one Tab stop; the arrows move along a series and across the series', () => {
    grid = make();
    const chart = grid.openChart({ range: ALL, type: 'bar' })!;
    const { plot, live, focused } = plotOf(chart);
    expect(plot.tabIndex).toBe(0);
    expect(plot.getAttribute('role')).toBe('group');
    expect(plot.getAttribute('aria-label')).toBe('Chart values: the arrow keys move between them');
    expect(live.getAttribute('aria-live')).toBe('polite');
    plot.focus();
    expect(focused()).toBe('Jan · North: 10');
    expect(live.textContent).toBe('Jan · North: 10');
    press(plot, 'ArrowRight');
    expect(focused()).toBe('Feb · North: 20');
    // Feb has no South bar: Down stays
    press(plot, 'ArrowDown');
    expect(focused()).toBe('Feb · North: 20');
    press(plot, 'ArrowLeft');
    press(plot, 'ArrowDown');
    expect(focused()).toBe('Jan · South: 4');
    press(plot, 'ArrowRight');
    expect(focused()).toBe('Mar · South: 8');
    press(plot, 'ArrowUp');
    expect(focused()).toBe('Mar · North: 15');
    expect(live.textContent).toBe('Mar · North: 15');
    press(plot, 'Home');
    expect(focused()).toBe('Jan · North: 10');
    press(plot, 'End');
    expect(focused()).toBe('Mar · South: 8');
    // one outlined mark; it goes on blur
    expect(plot.querySelectorAll('.gn-chart-focus')).toHaveLength(1);
    plot.blur();
    expect(plot.querySelectorAll('.gn-chart-focus')).toHaveLength(0);
    // and the export does not carry it
    plot.focus();
    expect(chart.toSvg()).not.toContain('gn-chart-focus');
    expect(plot.querySelectorAll('.gn-chart-focus')).toHaveLength(1);
  });

  it('keeps the arrows away from the grid', () => {
    grid = make();
    const chart = grid.openChart({ range: ALL, type: 'bar' })!;
    const { plot } = plotOf(chart);
    let reached = false;
    host.addEventListener('keydown', () => (reached = true));
    plot.focus();
    press(plot, 'ArrowDown');
    expect(reached).toBe(false);
  });

  it('cross-filters with Enter and says so', () => {
    grid = make();
    const chart = grid.openChart({ range: ALL, type: 'bar', crossFilter: true })!;
    const { plot, live } = plotOf(chart);
    expect(plot.getAttribute('aria-label')).toBe(
      'Chart values: the arrow keys move between them, Enter filters the grid',
    );
    plot.focus();
    press(plot, 'ArrowRight');
    press(plot, 'Enter');
    expect(grid.getDisplayedRows().map((r) => r.month)).toEqual(['Feb']);
    expect(live.textContent).toBe('Grid filtered to Feb');
    expect(plot.querySelectorAll('.gn-chart-dim').length).toBeGreaterThan(0);
    press(plot, ' ');
    expect(grid.getDisplayedRows()).toHaveLength(3);
    expect(live.textContent).toBe('Chart filter cleared');
  });

  it('moves down the rows of a heatmap with Up / Down, across its series with Left / Right', () => {
    grid = make();
    const chart = grid.openChart({ range: ALL, type: 'heatmap' })!;
    const { plot, focused } = plotOf(chart);
    plot.focus();
    expect(focused()).toBe('Jan · North: 10');
    press(plot, 'ArrowDown');
    expect(focused()).toBe('Feb · North: 20');
    press(plot, 'ArrowRight');
    expect(focused()).toBe('Feb · South: –'); // an empty cell is a stop too
    press(plot, 'ArrowDown');
    expect(focused()).toBe('Mar · South: 8');
    press(plot, 'ArrowDown');
    expect(focused()).toBe('Mar · South: 8');
    press(plot, 'ArrowUp');
    press(plot, 'ArrowUp');
    expect(focused()).toBe('Jan · South: 4');
    press(plot, 'ArrowLeft');
    expect(focused()).toBe('Jan · North: 10');
  });

  it('moves in drawing order where marks have no series', () => {
    const marks = [0, 1, 2].map((i) => {
      const m = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      m.setAttribute('data-i', String(i));
      return m;
    });
    expect(nextMark(marks, 0, 'ArrowRight')).toBe(1);
    expect(nextMark(marks, 1, 'ArrowDown')).toBe(2);
    expect(nextMark(marks, 2, 'ArrowRight')).toBe(2);
    expect(nextMark(marks, 0, 'ArrowLeft')).toBe(0);
    expect(nextMark(marks, -1, 'End')).toBe(2);
    expect(nextMark([], 0, 'ArrowRight')).toBe(-1);
  });
});

describe('pivot chart cross-filter', () => {
  it('filters the pivot on every row field of the category, in pivot mode', () => {
    grid = makeSales();
    grid.setPivot({ rows: ['region', 'city'], values: ['amount'] });
    grid.expandAll();
    const box = document.createElement('div');
    host.appendChild(box);
    const chart = grid.openPivotChart({ container: box, crossFilter: true })!;
    const categories = chart.getData().categories;
    expect(categories).toEqual([
      'North / Haiphong',
      'North / Hanoi',
      'South / Hanoi',
      'South / Saigon',
    ]);
    const mark = (i: number) => box.querySelector(`rect.gn-chart-mark[data-i="${i}"]`)!;
    mark(2).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(grid.getFilterModel()).toEqual({
      region: { op: 'in', values: ['South'] },
      city: { op: 'in', values: ['Hanoi'] },
    });
    expect(grid.getDisplayedRows().map((r) => r.city)).toEqual(['Hanoi']);
    // the chart still shows every category
    expect(chart.getData().categories).toEqual(categories);
    expect(mark(2).classList.contains('gn-chart-dim')).toBe(false);
    expect(mark(0).classList.contains('gn-chart-dim')).toBe(true);
    // another category moves the filter; the same one again clears it
    mark(1).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(grid.getFilterModel().region).toEqual({ op: 'in', values: ['North'] });
    mark(1).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(grid.getFilterModel()).toEqual({});
    expect(box.querySelectorAll('.gn-chart-dim')).toHaveLength(0);
    // cleared elsewhere: the chart lets go
    mark(3).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    grid.setFilterModel({});
    expect(box.querySelectorAll('.gn-chart-dim')).toHaveLength(0);
  });

  it("filters the grid's own rows for a pivot given to the chart, and keeps other filters", () => {
    grid = makeSales();
    grid.setFilterModel({ amount: { op: 'gt', value: 1 } });
    const box = document.createElement('div');
    host.appendChild(box);
    const chart = grid.openPivotChart({
      container: box,
      crossFilter: true,
      pivot: { rows: ['region', 'city'], values: ['amount'] },
    })!;
    const { plot } = plotOf(chart);
    plot.focus();
    press(plot, 'ArrowRight');
    press(plot, 'Enter');
    expect(grid.getDisplayedRows().map((r) => r.id)).toEqual([1, 2]);
    expect(grid.getFilterModel().amount).toEqual({ op: 'gt', value: 1 });
    press(plot, 'Enter');
    expect(grid.getFilterModel()).toEqual({ amount: { op: 'gt', value: 1 } });
    expect(grid.getDisplayedRows()).toHaveLength(5);
  });

  it('is off by default', () => {
    grid = makeSales();
    grid.setPivot({ rows: ['region'], values: ['amount'] });
    const box = document.createElement('div');
    host.appendChild(box);
    grid.openPivotChart({ container: box });
    box
      .querySelector('rect.gn-chart-mark[data-i="0"]')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(grid.getFilterModel()).toEqual({});
    expect(box.querySelector('.gn-chart-cross-filter')).toBeNull();
  });
});
