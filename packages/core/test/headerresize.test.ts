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

  it("resizes a group header's columns in proportion, announced; not in the cells", () => {
    make([
      { field: 'id', width: 100 },
      {
        header: 'Sales',
        children: [
          { field: 'north', width: 100 },
          { field: 'south', width: 300 },
          { field: 'fixed', width: 80, resizable: false },
        ],
      },
    ]);
    const resized = vi.fn();
    grid!.on('columnResized', resized);
    onHeader('north');
    press('ArrowUp'); // the group's cell
    expect(press('ArrowRight', { altKey: true })).toBe(true);
    // 10 px shared 1 : 3 (rounded to whole pixels that add up), the fixed column left alone
    expect([width('north'), width('south'), width('fixed')]).toEqual([103, 307, 80]);
    expect(resized).toHaveBeenCalledTimes(2);
    expect(said()).toBe('Sales, 490 pixels wide');
    press('ArrowLeft', { altKey: true, shiftKey: true });
    expect(width('north') + width('south')).toBe(360);
    expect(width('id')).toBe(100);
    // the keyboard stays on the group's cell
    expect(host.querySelector('.gn-header-focused')!.classList).toContain('gn-header-group');
    press('Escape');
    grid!.setFocusedCell(0, 'north');
    press('ArrowRight', { altKey: true });
    expect(width('north') + width('south')).toBe(360);
  });

  it('keeps each column of a group within its limits', () => {
    make([
      {
        header: 'Sales',
        children: [
          { field: 'north', width: 100, minWidth: 98 },
          { field: 'south', width: 100 },
        ],
      },
    ]);
    onHeader('north');
    press('ArrowUp');
    press('ArrowLeft', { altKey: true, shiftKey: true });
    expect([width('north'), width('south')]).toEqual([98, 75]);
    expect(said()).toBe('Sales, 173 pixels wide');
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
