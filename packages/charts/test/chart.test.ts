import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid } from 'gridnova';

interface Row {
  id: number;
  month: string;
  north: number;
  south: number | null;
}

let host: HTMLElement;
let grid: Grid<Row>;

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
    editable: true,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const ALL = { startRow: 0, endRow: 2, startCol: 0, endCol: 2 };

describe('range charts', () => {
  it('read categories from a text column and series from number columns', () => {
    grid = make();
    expect(grid.getChartData(ALL)).toEqual({
      categories: ['Jan', 'Feb', 'Mar'],
      series: [
        { colId: 'north', name: 'North', values: [10, 20, 15] },
        { colId: 'south', name: 'South', values: [4, null, 8] },
      ],
    });
    // numbers only: the rows are numbered
    expect(grid.getChartData({ ...ALL, startCol: 1, endCol: 1 })!.categories).toEqual([
      '1',
      '2',
      '3',
    ]);
  });

  it('opens a bar chart panel with a legend and tooltips, and switches type', () => {
    grid = make();
    const chart = grid.openChart({ range: ALL })!;
    const panel = host.querySelector('.gn-chart')!;
    expect(panel).toBe(chart.element);
    expect(panel.querySelector('.gn-chart-title')!.textContent).toBe('North, South');
    expect(panel.querySelectorAll('rect.gn-chart-mark')).toHaveLength(5); // a gap stays empty
    expect(panel.querySelectorAll('.gn-chart-legend-text')).toHaveLength(2);
    expect(panel.querySelector('rect.gn-chart-mark title')!.textContent).toBe('Jan · North: 10');

    chart.setType('line');
    expect(panel.querySelectorAll('path.gn-chart-line')).toHaveLength(2);
    expect(panel.querySelectorAll('.gn-chart-dot')).toHaveLength(5);
    panel.querySelector<HTMLButtonElement>('[data-type="pie"]')!.click();
    expect(chart.type).toBe('pie');
    expect(panel.querySelectorAll('path.gn-chart-mark')).toHaveLength(3); // the first series
    expect(panel.querySelector('path.gn-chart-mark title')!.textContent).toBe('Jan: 10 (22%)');

    panel.querySelector<HTMLButtonElement>('.gn-chart-close')!.click();
    expect(host.querySelector('.gn-chart')).toBeNull();
  });

  it('follows edits and draws into a container', async () => {
    grid = make();
    const box = document.createElement('div');
    document.body.appendChild(box);
    const chart = grid.openChart({ range: ALL, container: box, type: 'bar' })!;
    expect(box.querySelector('.gn-chart-inline')).not.toBeNull();
    expect(box.querySelector('.gn-chart-close')).toBeNull();
    grid.setValue(2, 'south', 30);
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    expect(chart.getData().series[1].values).toEqual([4, 30, 8]);
    expect(box.querySelectorAll('rect.gn-chart-mark')).toHaveLength(6);
    chart.close();
    box.remove();
  });

  it('is null without a range', () => {
    grid = make();
    expect(grid.openChart()).toBeNull();
  });
});
