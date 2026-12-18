import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  name: string;
  qty: number;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [{ field: 'name' }, { field: 'qty', type: 'number' }],
    rowData: Array.from({ length: 5 }, (_, i) => ({ id: i + 1, name: `Item ${i + 1}`, qty: i })),
    getRowId: (r) => r.id,
    ...options,
  });
}

const cell = (row: number, col: number) =>
  host.querySelector<HTMLElement>(`.gn-row[data-r="${row}"] .gn-cell[data-c="${col}"]`)!;
const selected = () => grid.getSelectedRows().map((r) => r.id);
const down = (row: number, col: number, init: MouseEventInit = {}) =>
  cell(row, col).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, ...init }));
const up = () => document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));

/** Drags from one cell to another (jsdom has no layout: elementFromPoint is stubbed). */
function drag(from: [number, number], to: [number, number]) {
  const target = cell(...to);
  const original = document.elementFromPoint;
  document.elementFromPoint = () => target;
  down(...from);
  document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 5, clientY: 5 }));
  up();
  document.elementFromPoint = original;
}

describe('row selection by clicking a cell, with range selection', () => {
  afterEach(() => {
    grid.destroy();
    host.remove();
  });

  it('selects the row when the press is released on the same cell', () => {
    grid = make();
    down(1, 0);
    expect(selected()).toEqual([]); // not yet: the press may still become a drag
    up();
    expect(selected()).toEqual([2]);
  });

  it('selects no row when the press is dragged into a range', () => {
    grid = make();
    drag([1, 0], [3, 1]);
    expect(selected()).toEqual([]);
    expect(host.querySelectorAll('.gn-row-selected')).toHaveLength(0);
  });

  it('keeps the rows selected before when a range is dragged', () => {
    grid = make();
    down(0, 0);
    up();
    drag([1, 0], [3, 1]);
    expect(selected()).toEqual([1]);
  });

  it('adds the row with Ctrl when released in place', () => {
    grid = make();
    down(0, 0);
    up();
    down(2, 1, { ctrlKey: true });
    up();
    expect(selected()).toEqual([1, 3]);
  });

  it('selects the row at once without range selection', () => {
    grid = make({ enableRangeSelection: false });
    down(1, 0);
    expect(selected()).toEqual([2]);
    up();
    expect(selected()).toEqual([2]);
  });
});
