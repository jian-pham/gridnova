import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type ColumnDef, type Grid, type GridOptions } from '../src';

type Row = Record<string, number | string>;

let host: HTMLElement;
let grid: Grid<Row> | undefined;

beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement('div');
  document.body.appendChild(host);
});

afterEach(() => {
  grid?.destroy();
  grid = undefined;
  host.remove();
  vi.useRealTimers();
});

function make(
  columns: ColumnDef<Row>[] = [
    { field: 'id', width: 100 },
    { field: 'amount', header: 'Amount', width: 120, minWidth: 100, maxWidth: 170 },
  ],
  options: Partial<GridOptions<Row>> = {},
): Grid<Row> {
  grid = createGrid<Row>(host, {
    columns,
    rowData: [{ id: 1, amount: 5 }],
    fitColumns: false,
    ...options,
  });
  return grid;
}

function press(key: string, init: KeyboardEventInit = {}): boolean {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  grid!.elements.scroller.dispatchEvent(e);
  return e.defaultPrevented;
}

/** Puts the keyboard on a column's header. */
function onHeader(colId: string): void {
  grid!.setFocusedCell(0, colId);
  press('ArrowUp');
}

const width = (colId: string) => grid!.getColumns().find((c) => c.colId === colId)!.width;
const said = () => {
  vi.advanceTimersByTime(1000);
  return host.querySelector('.gn-live')!.textContent;
};

describe('keyboard column resize', () => {
  it('Alt+→ / Alt+← widen and narrow the column, Shift by more, within its limits', () => {
    make();
    const resized = vi.fn();
    grid!.on('columnResized', resized);
    onHeader('amount');
    expect(press('ArrowRight', { altKey: true })).toBe(true);
    expect(width('amount')).toBe(130);
    expect(resized).toHaveBeenLastCalledWith(
      expect.objectContaining({ colId: 'amount', width: 130 }),
    );
    expect(said()).toBe('Amount, 130 pixels wide');
    press('ArrowRight', { altKey: true, shiftKey: true });
    expect(width('amount')).toBe(170); // maxWidth
    press('ArrowLeft', { altKey: true });
    expect(width('amount')).toBe(160);
    press('ArrowLeft', { altKey: true, shiftKey: true });
    press('ArrowLeft', { altKey: true, shiftKey: true });
    expect(width('amount')).toBe(100); // minWidth
    // the header keeps the keyboard, on the same column
    expect(host.querySelector('.gn-header-focused')!.getAttribute('data-col-id')).toBe('amount');
    expect(
      host.querySelector<HTMLElement>('.gn-header-leaf[data-col-id="amount"]')!.style.width,
    ).toBe('100px');
  });

  it('mirrors the arrows right to left', () => {
    make(undefined, { rtl: true });
    onHeader('amount');
    press('ArrowLeft', { altKey: true });
    expect(width('amount')).toBe(130);
    press('ArrowRight', { altKey: true });
    expect(width('amount')).toBe(120);
  });

  it('leaves a column that is not resizable, and keeps Alt+← from the browser', () => {
    make([{ field: 'id', width: 100, resizable: false }]);
    onHeader('id');
    expect(press('ArrowLeft', { altKey: true })).toBe(true);
    expect(width('id')).toBe(100);
  });

  it('does nothing on a group header or in the cells', () => {
    make([{ header: 'Group', children: [{ field: 'amount', width: 120 }] }]);
    onHeader('amount');
    press('ArrowUp'); // the group's cell
    press('ArrowRight', { altKey: true });
    expect(width('amount')).toBe(120);
    press('Escape');
    grid!.setFocusedCell(0, 'amount');
    press('ArrowRight', { altKey: true });
    expect(width('amount')).toBe(120);
  });

  it('moves to other keys with keyBindings', () => {
    make(undefined, { keyBindings: { widenColumn: 'Mod+Shift+ArrowRight', narrowColumn: null } });
    onHeader('amount');
    press('ArrowRight', { altKey: true });
    press('ArrowLeft', { altKey: true }); // now a plain move, to the column on the left
    expect(width('amount')).toBe(120);
    expect(width('id')).toBe(100);
    onHeader('amount');
    press('ArrowRight', { ctrlKey: true, shiftKey: true });
    expect(width('amount')).toBe(170); // Shift is held: the larger step
  });
});
