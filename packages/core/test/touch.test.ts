import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  name: string;
  qty: number;
}

let host: HTMLElement;
let grid: Grid<Row>;
const RH = 34;

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [
      { field: 'name', rowDrag: true },
      { field: 'qty', type: 'number' },
    ],
    rowData: [
      { id: 1, name: 'Ann', qty: 3 },
      { id: 2, name: 'Bob', qty: 1 },
      { id: 3, name: 'Cid', qty: 2 },
    ],
    getRowId: (r) => r.id,
    editable: true,
    ...options,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A touch pointer event (jsdom has no PointerEvent constructor everywhere). */
function touch(target: EventTarget, type: string, x = 0, y = 0): PointerEvent {
  const e = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    clientX: x,
    clientY: y,
  }) as PointerEvent;
  Object.defineProperties(e, {
    pointerType: { value: 'touch' },
    pointerId: { value: 7 },
    isPrimary: { value: true },
  });
  target.dispatchEvent(e);
  return e;
}

const cell = (r: number, c: number) =>
  host.querySelector<HTMLElement>(`.gn-row[data-r="${r}"] .gn-cell[data-c="${c}"]`)!;
const names = () => grid.getDisplayedRows().map((r) => r.name);

describe('touch', () => {
  it('a tap focuses the cell, a double tap edits it', () => {
    grid = make();
    const down = touch(cell(1, 1), 'pointerdown');
    expect(down.defaultPrevented).toBe(true); // no emulated mouse events
    expect(grid.getFocusedCell()).toBeNull(); // nothing until the finger lifts
    touch(cell(1, 1), 'pointerup');
    expect(grid.getFocusedCell()).toMatchObject({ rowIndex: 1, colIndex: 1 });
    expect(grid.isEditing).toBe(false);
    touch(cell(1, 1), 'pointerdown');
    touch(cell(1, 1), 'pointerup');
    expect(grid.isEditing).toBe(true);
  });

  it('a finger that moves at once scrolls instead of selecting', () => {
    vi.useFakeTimers();
    grid = make();
    touch(cell(0, 0), 'pointerdown', 10, 10);
    touch(document, 'pointermove', 10, 60);
    vi.advanceTimersByTime(1000);
    touch(document, 'pointerup', 10, 60);
    expect(grid.getFocusedCell()).toBeNull();
    expect(grid.getSelectedRange()).toBeNull();
  });

  it('a long press then a drag selects a range', () => {
    vi.useFakeTimers();
    grid = make();
    touch(cell(0, 0), 'pointerdown', 10, 10);
    vi.advanceTimersByTime(500);
    expect(grid.getFocusedCell()).toMatchObject({ rowIndex: 0, colIndex: 0 });
    // the page must not scroll while the finger selects
    const move = new Event('touchmove', { cancelable: true });
    document.dispatchEvent(move);
    expect(move.defaultPrevented).toBe(true);
    const target = cell(2, 1);
    document.elementFromPoint = () => target;
    touch(document, 'pointermove', 120, 2 * RH + 10);
    touch(document, 'pointerup', 120, 2 * RH + 10);
    expect(grid.getSelectedRange()).toEqual({ startRow: 0, endRow: 2, startCol: 0, endCol: 1 });
  });

  it('a long press released in place is a context menu', () => {
    vi.useFakeTimers();
    grid = make();
    const onMenu = vi.fn();
    grid.on('cellContextMenu', onMenu);
    touch(cell(2, 1), 'pointerdown', 50, 80);
    vi.advanceTimersByTime(500);
    touch(document, 'pointerup', 51, 80);
    expect(onMenu).toHaveBeenCalledTimes(1);
    expect(onMenu.mock.calls[0][0].row.name).toBe('Cid');
    // the browser's own long-press menu is dropped
    const native = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    cell(2, 1).dispatchEvent(native);
    expect(native.defaultPrevented).toBe(true);
    expect(onMenu).toHaveBeenCalledTimes(1);
  });

  it('a header tap sorts, a long press opens the header menu', () => {
    vi.useFakeTimers();
    grid = make();
    // the header redraws after a sort: look it up each time
    const head = () => host.querySelector<HTMLElement>('.gn-header-leaf[data-col-id="qty"]')!;
    touch(head(), 'pointerdown');
    touch(head(), 'pointerup');
    expect(names()).toEqual(['Bob', 'Cid', 'Ann']);
    touch(head(), 'pointerdown', 5, 5);
    vi.advanceTimersByTime(500);
    touch(document, 'pointerup', 5, 5);
    expect(document.querySelector('.gn-menu')).not.toBeNull();
    expect(names()).toEqual(['Bob', 'Cid', 'Ann']); // the long press did not sort again
  });

  it('drags a row by its handle at once', () => {
    grid = make();
    const handle = host.querySelector<HTMLElement>('.gn-row[data-r="0"] .gn-row-drag')!;
    touch(handle, 'pointerdown', 5, 5);
    touch(document, 'pointermove', 5, 2 * RH + 30);
    touch(document, 'pointerup', 5, 2 * RH + 30);
    expect(names()).toEqual(['Bob', 'Cid', 'Ann']);
  });
});
