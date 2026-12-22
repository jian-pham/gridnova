import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid } from '../src';
import { fillValues } from '../src/model/fill';

describe('fillValues', () => {
  it('continues numbers with a constant step and copies the rest', () => {
    expect(fillValues([1, 2], 3)).toEqual([3, 4, 5]);
    expect(fillValues([10, 7], 2)).toEqual([4, 1]);
    expect(fillValues([0.1, 0.2], 2)).toEqual([0.3, 0.4]);
    expect(fillValues([5], 3)).toEqual([5, 5, 5]);
    expect(fillValues([1, 2, 4], 4)).toEqual([1, 2, 4, 1]); // no constant step: repeat
    expect(fillValues(['a', 'b'], 3)).toEqual(['a', 'b', 'a']);
  });

  it('fills backwards from the nearest cell out', () => {
    expect(fillValues([3, 4], 2, true)).toEqual([2, 1]);
    expect(fillValues(['a', 'b', 'c'], 4, true)).toEqual(['c', 'b', 'a', 'c']);
  });

  it('counts on text that ends in a number', () => {
    expect(fillValues(['Item 1'], 2)).toEqual(['Item 2', 'Item 3']);
    expect(fillValues(['A08'], 3)).toEqual(['A09', 'A10', 'A11']);
    expect(fillValues(['Q1', 'Q3'], 2)).toEqual(['Q5', 'Q7']);
    expect(fillValues(['x1', 'y2'], 2)).toEqual(['x1', 'y2']); // different prefixes: repeat
  });

  it('continues dates by their step in days', () => {
    expect(fillValues(['2026-01-30', '2026-01-31'], 2)).toEqual(['2026-02-01', '2026-02-02']);
    const out = fillValues([new Date(2026, 0, 1), new Date(2026, 0, 8)], 1) as Date[];
    expect(out[0]).toBeInstanceOf(Date);
    expect([out[0].getFullYear(), out[0].getMonth(), out[0].getDate()]).toEqual([2026, 0, 15]);
  });

  it('swaps copy and series with Ctrl', () => {
    expect(fillValues([5], 2, false, true)).toEqual([6, 7]);
    expect(fillValues([1, 2], 3, false, true)).toEqual([1, 2, 1]);
    expect(fillValues(['Item 1'], 1, false, true)).toEqual(['Item 1']);
  });
});

interface Row {
  id: number;
  name: string;
  qty: number;
  done: boolean;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(editable = true): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [
      { field: 'name' },
      { field: 'qty', type: 'number' },
      { field: 'done', type: 'boolean', editable: false },
    ],
    rowData: Array.from({ length: 6 }, (_, i) => ({
      id: i + 1,
      name: `Item ${i + 1}`,
      qty: i < 2 ? (i + 1) * 10 : 0,
      done: false,
    })),
    getRowId: (r) => r.id,
    editable,
  });
}

const cell = (row: number, col: number) =>
  host.querySelector<HTMLElement>(`.gn-row[data-r="${row}"] .gn-cell[data-c="${col}"]`)!;
const handle = () =>
  [...host.querySelectorAll<HTMLElement>('.gn-range-handle')].find((h) => !h.hidden);

/** Drags the fill handle to a cell (jsdom has no layout: elementFromPoint is stubbed). */
function dragHandleTo(row: number, col: number, ctrlKey = false) {
  const target = cell(row, col);
  const original = document.elementFromPoint;
  document.elementFromPoint = () => target;
  handle()!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
  document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 5, clientY: 5 }));
  const preview = [...host.querySelectorAll<HTMLElement>('.gn-fill-box')].filter((b) => !b.hidden);
  document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, ctrlKey }));
  document.elementFromPoint = original;
  return preview.length;
}

const column = (field: keyof Row) => grid.getDisplayedRows().map((r) => r[field]);

describe('fill handle', () => {
  afterEach(() => {
    grid.destroy();
    host.remove();
  });

  it('continues a series down and selects what it filled', () => {
    grid = make();
    grid.setSelectedRange({ startRow: 0, endRow: 1, startCol: 1, endCol: 1 });
    expect(dragHandleTo(4, 1)).toBe(1);
    expect(column('qty')).toEqual([10, 20, 30, 40, 50, 0]);
    expect(grid.getSelectedRange()).toEqual({ startRow: 0, endRow: 4, startCol: 1, endCol: 1 });
    expect(host.querySelectorAll('.gn-fill-box:not([hidden])')).toHaveLength(0);
    grid.undo(); // one step
    expect(column('qty')).toEqual([10, 20, 0, 0, 0, 0]);
  });

  it('fills from one cell, upwards, and copies with Ctrl', () => {
    grid = make();
    grid.setFocusedCell(5, 0);
    dragHandleTo(3, 0); // "Item 6" upwards: 5, 4
    expect(column('name').slice(3)).toEqual(['Item 4', 'Item 5', 'Item 6']);
    grid.setFocusedCell(5, 0);
    dragHandleTo(4, 0, true);
    expect(column('name')[4]).toBe('Item 6');
  });

  it('skips read-only cells and has no handle on a read-only grid', () => {
    grid = make();
    grid.setFocusedCell(0, 2);
    dragHandleTo(2, 2);
    grid.setFocusedCell(0, 2);
    expect(column('done')).toEqual([false, false, false, false, false, false]);
    grid.destroy();
    host.remove();
    grid = make(false);
    grid.setFocusedCell(0, 1);
    expect(handle()).toBeUndefined();
  });

  it('turns the handle inward on the last column and row, so it adds no scroll area', () => {
    grid = make();
    const box = () => handle()!.parentElement!;
    const edges = () => [
      box().classList.contains('gn-range-edge-right'),
      box().classList.contains('gn-range-edge-bottom'),
    ];
    grid.setFocusedCell(0, 0);
    expect(edges()).toEqual([false, false]);
    grid.setFocusedCell(0, 2); // the last column
    expect(edges()).toEqual([true, false]);
    grid.setFocusedCell(5, 0); // the last row
    expect(edges()).toEqual([false, true]);
    grid.setSelectedRange({ startRow: 3, endRow: 5, startCol: 1, endCol: 2 });
    expect(edges()).toEqual([true, true]);
    // one row fewer: the same cell is no longer on the edge
    grid.setSelectedRange({ startRow: 3, endRow: 4, startCol: 0, endCol: 1 });
    expect(edges()).toEqual([false, false]);
  });

  it('keeps the inward handle in the right pinned pane', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid<Row>(host, {
      columns: [
        { field: 'name', pinned: 'left' },
        { field: 'qty' },
        { field: 'done', pinned: 'right' },
      ],
      rowData: [{ id: 1, name: 'a', qty: 1, done: false }],
      getRowId: (r) => r.id,
      editable: true,
    });
    grid.setFocusedCell(0, 1);
    expect(handle()!.parentElement!.classList.contains('gn-range-edge-right')).toBe(false);
    grid.setFocusedCell(0, 2);
    const box = host.querySelector<HTMLElement>('.gn-body .gn-pane-right > .gn-range-box')!;
    expect(box.hidden).toBe(false);
    expect(box.querySelector<HTMLElement>('.gn-range-handle')!.hidden).toBe(false);
    expect(box.classList.contains('gn-range-edge-right')).toBe(true);
    expect(box.classList.contains('gn-range-edge-bottom')).toBe(true);
  });
});
