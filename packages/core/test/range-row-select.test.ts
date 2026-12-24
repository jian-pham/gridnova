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

  it('selects the row at the press, so the earlier row never shows under the new focus', () => {
    grid = make();
    down(0, 0);
    up();
    down(1, 0);
    expect(selected()).toEqual([2]); // still pressed
    up();
    expect(selected()).toEqual([2]);
  });

  it('selects the pressed row again when the drag returns to its first cell', () => {
    grid = make();
    let target = cell(3, 1);
    const original = document.elementFromPoint;
    document.elementFromPoint = () => target;
    const move = () =>
      document.dispatchEvent(
        new MouseEvent('mousemove', { bubbles: true, clientX: 5, clientY: 5 }),
      );
    down(1, 0);
    move();
    expect(selected()).toEqual([]);
    target = cell(1, 0);
    move();
    expect(selected()).toEqual([2]);
    up();
    expect(selected()).toEqual([2]);
    document.elementFromPoint = original;
  });

  it('selects no row when the press is dragged into a range', () => {
    grid = make();
    drag([1, 0], [3, 1]);
    expect(selected()).toEqual([]);
    expect(host.querySelectorAll('.gn-row-selected')).toHaveLength(0);
  });

  it('drops the row an earlier click selected when a range is dragged', () => {
    grid = make();
    down(0, 0);
    up();
    drag([1, 0], [3, 1]);
    expect(selected()).toEqual([]);
    expect(host.querySelectorAll('.gn-row-selected')).toHaveLength(0);
  });

  it('drops the earlier row as soon as the drag leaves the first cell', () => {
    grid = make();
    down(0, 0);
    up();
    const target = cell(3, 1);
    const original = document.elementFromPoint;
    document.elementFromPoint = () => target;
    down(1, 0);
    document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 5, clientY: 5 }));
    expect(selected()).toEqual([]); // still pressed
    up();
    document.elementFromPoint = original;
  });

  it('keeps the rows selected before when a range is dragged with Ctrl', () => {
    grid = make();
    down(0, 0);
    up();
    const target = cell(3, 1);
    const original = document.elementFromPoint;
    document.elementFromPoint = () => target;
    down(1, 0, { ctrlKey: true });
    document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 5, clientY: 5 }));
    up();
    document.elementFromPoint = original;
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

describe('the clicked row follows the keyboard focus', () => {
  afterEach(() => {
    grid.destroy();
    host.remove();
  });

  const key = (key: string, init: KeyboardEventInit = {}) => {
    const target = (document.activeElement as HTMLElement | null) ?? host;
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...init }));
  };

  it('moves the selected row with the arrows and Tab', () => {
    grid = make({ enableRangeSelection: false });
    down(1, 0);
    up();
    key('ArrowDown');
    expect(selected()).toEqual([3]);
    key('Tab');
    key('Tab'); // past the last column: on to the next row
    expect(grid.getFocusedCell()?.rowIndex).toBe(3);
    expect(selected()).toEqual([4]);
  });

  it('moves the selected row when Enter closes an editor', () => {
    grid = make({ enableRangeSelection: false, editable: true });
    down(1, 0);
    up();
    grid.startEditing(1, 0);
    const editor = host.querySelector<HTMLElement>('.gn-editor')!;
    editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(grid.getFocusedCell()?.rowIndex).toBe(2);
    expect(selected()).toEqual([3]);
  });

  it('selects no row while Shift+arrows grow a range', () => {
    grid = make();
    down(1, 0);
    up();
    key('ArrowDown', { shiftKey: true });
    expect(selected()).toEqual([]);
  });

  it('leaves the selection to the checkboxes when there is a checkbox column', () => {
    grid = make({ checkboxColumn: true, rowSelection: 'multiple' });
    grid.selectRows([1, 2]);
    grid.setFocusedCell(0, 'name');
    key('ArrowDown');
    expect(selected()).toEqual([1, 2]);
  });
});
