import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type ColumnDef, type Grid } from '../src';
import { sparkValues } from '../src/ui/sparkline';

interface Row {
  id: number;
  trend: Array<number | null> | string;
  score: number;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(columns: ColumnDef<Row>[], rows?: Row[]): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns,
    rowData: rows ?? [
      { id: 1, trend: [1, 4, 2, 8], score: 50 },
      { id: 2, trend: [3, null, 5], score: 100 },
      { id: 3, trend: '2, -1, 3', score: -25 },
    ],
    getRowId: (r) => r.id,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const cell = (r: number) => host.querySelector<HTMLElement>(`.gn-row[data-r="${r}"] .gn-cell`)!;

describe('sparkline renderer', () => {
  it('reads arrays and text', () => {
    expect(sparkValues([1, '2', null])).toEqual([1, 2, null]);
    expect(sparkValues('1, 2;3')).toEqual([1, 2, 3]);
    expect(sparkValues(undefined)).toEqual([]);
  });

  it('draws a line with markers and a tooltip per point', () => {
    grid = make([
      {
        field: 'trend',
        width: 120,
        renderer: 'sparkline',
        sparkline: { labels: ['Q1', 'Q2', 'Q3', 'Q4'] },
      },
    ]);
    const svg = cell(0).querySelector('svg.gn-spark')!;
    expect(svg).not.toBeNull();
    expect(svg.getAttribute('width')).toBe('100'); // the column width less the padding
    expect(svg.querySelectorAll('polyline')).toHaveLength(1);
    expect(svg.querySelector('.gn-spark-high')).not.toBeNull();
    expect(svg.querySelector('.gn-spark-last')).not.toBeNull();
    const tips = [...svg.querySelectorAll('.gn-spark-hit title')].map((t) => t.textContent);
    expect(tips).toEqual(['Q1: 1', 'Q2: 4', 'Q3: 2', 'Q4: 8']);
    expect(svg.getAttribute('aria-label')).toBe('1, 4, 2, 8');
  });

  it('breaks the line at gaps', () => {
    grid = make([{ field: 'trend', renderer: 'sparkline' }]);
    const svg = cell(1).querySelector('svg')!;
    expect(svg.querySelectorAll('polyline')).toHaveLength(0); // two single points
    expect(svg.querySelectorAll('.gn-spark-dot')).toHaveLength(2);
  });

  it('draws bars, negatives in their own color', () => {
    grid = make([{ field: 'trend', renderer: 'sparkline', sparkline: { type: 'bar' } }]);
    const bars = cell(2).querySelectorAll('.gn-spark-bar');
    expect(bars).toHaveLength(3);
    expect(bars[1].classList.contains('gn-spark-neg')).toBe(true);
  });

  it('exports and copies as a list of numbers', () => {
    grid = make([{ field: 'trend', renderer: 'sparkline' }]);
    expect(grid.getCsv()).toContain('"1, 4, 2, 8"');
  });

  it('gives way to a renderer registered under the same name', () => {
    grid = make([{ field: 'trend', renderer: 'sparkline' }]);
    grid.registerRenderer('sparkline', () => 'mine');
    expect(cell(0).textContent).toBe('mine');
  });
});

describe('data bar renderer', () => {
  it('scales to the column and shows the value', () => {
    grid = make([{ field: 'score', type: 'number', renderer: 'bar' }]);
    const fill = (r: number) => cell(r).querySelector<HTMLElement>('.gn-databar-fill')!;
    // scale -25 … 100: zero sits at 20%
    expect(fill(1).style.left).toBe('20%');
    expect(fill(1).style.width).toBe('80%');
    expect(fill(0).style.width).toBe('40%');
    expect(fill(2).style.left).toBe('0%');
    expect(fill(2).classList.contains('gn-spark-neg')).toBe(true);
    expect(cell(1).querySelector('.gn-databar-text')!.textContent).toBe('100');
  });

  it('follows edits and takes a fixed scale', () => {
    grid = make([
      { field: 'score', type: 'number', renderer: 'bar', dataBar: { min: 0, max: 200 } },
    ]);
    const fill = () => cell(1).querySelector<HTMLElement>('.gn-databar-fill')!;
    expect(fill().style.width).toBe('50%');
    grid.setValue(2, 'score', 150);
    expect(fill().style.width).toBe('75%');
  });
});
