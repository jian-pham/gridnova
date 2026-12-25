import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createGrid, type ColumnDef, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  a: string;
  b: string;
  c: string;
}

let host: HTMLElement;
let grid: Grid<Row> | undefined;
let viewport = 1000;
const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');

beforeEach(() => {
  viewport = 1000;
  // jsdom has no layout: give the grid's scroller a width
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains('gn-scroller') ? viewport : 0;
    },
  });
  host = document.createElement('div');
  document.body.appendChild(host);
});

afterEach(() => {
  grid?.destroy();
  grid = undefined;
  host.remove();
  if (original) Object.defineProperty(HTMLElement.prototype, 'clientWidth', original);
});

const columns: ColumnDef<Row>[] = [
  { field: 'a', width: 100 },
  { field: 'b', width: 200 },
  { field: 'c', width: 100 },
];

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  grid = createGrid<Row>(host, {
    columns,
    rowData: [{ id: 1, a: 'x', b: 'y', c: 'z' }],
    getRowId: (r) => r.id,
    ...options,
  });
  return grid;
}

const widths = (g: Grid<Row>) => g.getColumns().map((c) => c.width);
const total = (g: Grid<Row>) => widths(g).reduce((s, w) => s + w, 0);

describe('flex', () => {
  it('fills the grid to the pixel, whatever the shares round to', () => {
    const flex = (...shares: number[]) => shares.map((n, i) => ({ colId: `c${i}`, flex: n }));
    for (const shares of [
      [1, 1, 1],
      [1, 1, 1, 1, 1, 1, 1],
      [2, 1, 3, 0.5],
    ]) {
      for (viewport of [1000, 1001, 997, 731]) {
        const g = make({ columns: [{ field: 'a', width: 90 }, ...flex(...shares)] });
        expect(total(g)).toBe(viewport);
        g.destroy();
      }
    }
  });
});

describe('fitColumns', () => {
  it('grows the columns to the grid width by default, in proportion', () => {
    const g = make();
    expect(total(g)).toBe(1000);
    expect(widths(g)).toEqual([250, 500, 250]);
  });

  it('keeps the asked widths when turned off', () => {
    const g = make({ fitColumns: false });
    expect(widths(g)).toEqual([100, 200, 100]);
  });

  it('never shrinks columns below their width: a wider set scrolls', () => {
    viewport = 300;
    const g = make();
    expect(widths(g)).toEqual([100, 200, 100]);
  });

  it('follows the grid width when it changes', () => {
    const g = make();
    viewport = 600;
    g.refresh();
    expect(total(g)).toBe(600);
    viewport = 200;
    g.refresh();
    expect(widths(g)).toEqual([100, 200, 100]);
  });

  it('leaves flex columns in charge when there are any', () => {
    const g = make({
      columns: [
        { field: 'a', width: 100 },
        { field: 'b', flex: 1 },
        { field: 'c', width: 100 },
      ],
    });
    expect(widths(g)).toEqual([100, 800, 100]);
  });

  it('respects maxWidth and gives the rest to the other columns', () => {
    const g = make({
      columns: [
        { field: 'a', width: 100, maxWidth: 150 },
        { field: 'b', width: 200 },
        { field: 'c', width: 100 },
      ],
    });
    expect(widths(g)[0]).toBe(150);
    expect(total(g)).toBe(1000);
  });

  it('keeps a width set in code and fits the others around it', () => {
    const g = make();
    g.setColumnWidth('a', 120);
    expect(widths(g)[0]).toBe(120);
    expect(total(g)).toBe(1000);
  });

  it('leaves pinned columns at their width', () => {
    const g = make({
      columns: [
        { field: 'a', width: 100, pinned: 'left' },
        { field: 'b', width: 200 },
        { field: 'c', width: 100 },
      ],
    });
    expect(widths(g)[0]).toBe(100);
    expect(total(g)).toBe(1000);
  });

  it('saves the asked width, not the grown one, in the state', () => {
    const g = make();
    expect(g.getState().columns?.map((c) => c.width)).toEqual([100, 200, 100]);
  });
});
