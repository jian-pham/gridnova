import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';

/* Keyboard paths for the pointer-only features (roadmap item 83): the group panel, the fill
   handle and row drag. */

type Row = Record<string, any>;

let host: HTMLElement;
let grid: Grid<Row> | undefined;

afterEach(() => {
  grid?.destroy();
  grid = undefined;
  host?.remove();
  vi.useRealTimers();
});

function make(options: Partial<GridOptions<Row>>): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, { getRowId: (r) => r.id, ...options } as GridOptions<Row>);
  return grid;
}

function press(target: EventTarget, key: string, init: KeyboardEventInit = {}): boolean {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e.defaultPrevented;
}

const scroller = () => grid!.elements.scroller;
const said = () => {
  vi.advanceTimersByTime(1000);
  return host.querySelector('.gn-live')!.textContent;
};

describe('group panel by keys', () => {
  const groupGrid = (options: Partial<GridOptions<Row>> = {}) =>
    make({
      columns: [
        { field: 'region', header: 'Region' },
        { field: 'product', header: 'Product' },
        { field: 'size', header: 'Size' },
        { field: 'qty', header: 'Qty', type: 'number' },
      ],
      rowData: [
        { id: 1, region: 'North', product: 'Pen', size: 'S', qty: 1 },
        { id: 2, region: 'South', product: 'Cup', size: 'L', qty: 2 },
      ],
      groupPanel: true,
      groupBy: ['region', 'product', 'size'],
      ...options,
    });
  const buttons = () => [...host.querySelectorAll<HTMLElement>('.gn-group-chip-remove')];
  const chipOf = (b: Element | null) => b?.closest<HTMLElement>('.gn-group-chip')?.dataset.id;
  const active = () => chipOf(document.activeElement);

  it('is a toolbar with one Tab stop; arrows, Home and End move between the chips', () => {
    groupGrid();
    expect(host.querySelector('.gn-group-panel')!.getAttribute('role')).toBe('toolbar');
    expect(buttons().map((b) => b.tabIndex)).toEqual([0, -1, -1]);
    expect(buttons()[0].getAttribute('aria-keyshortcuts')).toBe(
      'Delete Backspace Alt+ArrowLeft Alt+ArrowRight',
    );
    buttons()[0].focus();
    expect(press(document.activeElement!, 'ArrowRight')).toBe(true);
    expect(active()).toBe('product');
    // the Tab stop follows the focus
    expect(buttons().map((b) => b.tabIndex)).toEqual([-1, 0, -1]);
    press(document.activeElement!, 'End');
    expect(active()).toBe('size');
    press(document.activeElement!, 'ArrowRight'); // no wrap
    expect(active()).toBe('size');
    press(document.activeElement!, 'Home');
    expect(active()).toBe('region');
  });

  it('reorders with Alt+arrows and removes with Delete, keeping the keyboard on the chips', () => {
    vi.useFakeTimers();
    groupGrid();
    buttons()[0].focus();
    expect(press(document.activeElement!, 'ArrowRight', { altKey: true })).toBe(true);
    expect(grid!.getState().groupBy).toEqual(['product', 'region', 'size']);
    expect(active()).toBe('region');
    expect(said()).toBe('Grouped by Product, Region, Size');
    press(document.activeElement!, 'ArrowLeft', { altKey: true });
    expect(grid!.getState().groupBy).toEqual(['region', 'product', 'size']);
    // at the start: nothing moves, and Alt+← never reaches the browser (Back)
    expect(press(document.activeElement!, 'ArrowLeft', { altKey: true })).toBe(true);
    expect(grid!.getState().groupBy).toEqual(['region', 'product', 'size']);
    press(document.activeElement!, 'Delete');
    expect(grid!.getState().groupBy).toEqual(['product', 'size']);
    expect(active()).toBe('product');
    press(document.activeElement!, 'End');
    press(document.activeElement!, 'Backspace');
    expect(active()).toBe('product');
    press(document.activeElement!, 'Delete');
    expect(grid!.getState().groupBy).toEqual([]);
    // the last chip went: back to the rows
    expect(document.activeElement).toBe(scroller());
    expect(said()).toBe('Grouping removed');
  });

  it('mirrors the arrows right to left', () => {
    groupGrid({ rtl: true });
    buttons()[0].focus();
    press(document.activeElement!, 'ArrowLeft'); // the chips run from the right
    expect(active()).toBe('product');
    press(document.activeElement!, 'ArrowRight', { altKey: true }); // towards the first
    expect(grid!.getState().groupBy).toEqual(['product', 'region', 'size']);
  });

  it('takes keyBindings', () => {
    groupGrid({ keyBindings: { ungroup: 'Mod+Delete', groupLater: 'Alt+Shift+L' } });
    buttons()[0].focus();
    expect(buttons()[0].getAttribute('aria-keyshortcuts')).toBe(
      'Control+Delete Alt+ArrowLeft Alt+Shift+L',
    );
    press(document.activeElement!, 'Delete'); // no longer bound
    expect(grid!.getState().groupBy).toEqual(['region', 'product', 'size']);
    press(document.activeElement!, 'L', { altKey: true, shiftKey: true, code: 'KeyL' });
    expect(grid!.getState().groupBy).toEqual(['product', 'region', 'size']);
    press(document.activeElement!, 'Delete', { ctrlKey: true });
    expect(grid!.getState().groupBy).toEqual(['product', 'size']);
  });

  it('keeps the chip focused through a redraw', () => {
    groupGrid();
    buttons()[1].focus();
    grid!.setRowData([{ id: 3, region: 'East', product: 'Ink', size: 'M', qty: 4 }]);
    grid!.refresh();
    expect(active()).toBe('product');
  });
});

describe('fill series by keys and the cell menu', () => {
  const fillGrid = (options: Partial<GridOptions<Row>> = {}) =>
    make({
      columns: [{ field: 'n', type: 'number' }, { field: 'code' }],
      rowData: [
        { id: 1, n: 1, code: 'A01' },
        { id: 2, n: 3, code: null },
        { id: 3, n: null, code: null },
        { id: 4, n: null, code: null },
      ],
      editable: true,
      ...options,
    });
  const col = (field: string) => grid!.getDisplayedRows().map((r) => r[field]);

  it('continues the leading values of the range into the rest of it, as one undo step', () => {
    fillGrid();
    grid!.setSelectedRange({ startRow: 0, endRow: 3, startCol: 0, endCol: 1 });
    const fill = vi.fn();
    grid!.on('fill', fill);
    expect(grid!.fillSeries()).toBe(true);
    // the source is the rows holding values (two): 1, 3 → 5, 7; "A01", blank repeats
    expect(col('n')).toEqual([1, 3, 5, 7]);
    expect(col('code')).toEqual(['A01', null, 'A01', null]);
    expect(fill).toHaveBeenCalledTimes(1);
    grid!.undo();
    expect(col('n')).toEqual([1, 3, null, null]);
  });

  it('fills right from the leading columns, and says false with nothing to fill', () => {
    make({
      columns: [{ field: 'a' }, { field: 'b' }, { field: 'c' }],
      rowData: [{ id: 1, a: 'Item 1', b: null, c: null }],
      editable: true,
    });
    grid!.setSelectedRange({ startRow: 0, endRow: 0, startCol: 0, endCol: 2 });
    expect(grid!.fillSeries()).toBe(true);
    expect(grid!.getDisplayedRows()[0]).toMatchObject({ b: 'Item 2', c: 'Item 3' });
    // every cell holds a value now
    expect(grid!.fillSeries()).toBe(false);
    grid!.setSelectedRange({ startRow: 0, endRow: 0, startCol: 0, endCol: 0 });
    expect(grid!.fillSeries()).toBe(false);
  });

  it('has no keys until bound; then the key fills in any mode', () => {
    fillGrid();
    grid!.setSelectedRange({ startRow: 0, endRow: 3, startCol: 0, endCol: 0 });
    expect(press(scroller(), 'e', { ctrlKey: true })).toBe(false);
    expect(col('n')).toEqual([1, 3, null, null]);
    grid!.setOptions({ keyBindings: { fillSeries: 'Mod+E' } });
    expect(press(scroller(), 'e', { ctrlKey: true })).toBe(true);
    expect(col('n')).toEqual([1, 3, 5, 7]);
  });

  it('is a cell menu item where the grid has a menu, opened by Shift+F10 or the menu key', () => {
    fillGrid({ userFormatting: true });
    grid!.setSelectedRange({ startRow: 0, endRow: 3, startCol: 0, endCol: 0 });
    const opened = vi.fn();
    grid!.on('cellContextMenu', opened);
    expect(press(scroller(), 'F10', { shiftKey: true })).toBe(true);
    expect(opened).toHaveBeenCalledTimes(1);
    const item = host.querySelector<HTMLElement>('.gn-menu-item[data-id="fillSeries"]')!;
    expect(item.textContent).toContain('Fill series');
    expect(item.getAttribute('aria-disabled')).not.toBe('true');
    item.click();
    expect(col('n')).toEqual([1, 3, 5, 7]);
    // filled: the item stays, disabled
    press(scroller(), 'ContextMenu');
    const again = host.querySelector<HTMLElement>('.gn-menu-item[data-id="fillSeries"]')!;
    expect(again.getAttribute('aria-disabled')).toBe('true');
  });

  it('adds no menu of its own: the browser keeps its menu where the grid has none', () => {
    fillGrid();
    grid!.setSelectedRange({ startRow: 0, endRow: 3, startCol: 0, endCol: 0 });
    expect(press(scroller(), 'F10', { shiftKey: true })).toBe(false);
    expect(host.querySelector('.gn-menu')).toBeNull();
    // and no item without a fill handle
    grid!.setOptions({ userFormatting: true, fillHandle: false });
    press(scroller(), 'ContextMenu');
    expect(host.querySelector('.gn-menu-item[data-id="fillSeries"]')).toBeNull();
    expect(host.querySelector('.gn-menu-item[data-id="bold"]')).not.toBeNull();
  });
});

describe('row drag by keys', () => {
  const rowGrid = (options: Partial<GridOptions<Row>> = {}) =>
    make({
      columns: [{ field: 'name', rowDrag: true }, { field: 'qty' }],
      rowData: [
        { id: 1, name: 'Ann' },
        { id: 2, name: 'Bob' },
        { id: 3, name: 'Cid' },
        { id: 4, name: 'Dan' },
      ],
      ...options,
    });
  const names = () => grid!.getDisplayedRows().map((r) => r.name);
  const up = () => press(scroller(), 'ArrowUp', { altKey: true, shiftKey: true });
  const down = () => press(scroller(), 'ArrowDown', { altKey: true, shiftKey: true });

  it('moves the focused row with Alt+Shift+arrows, focus following, undoable, announced', () => {
    vi.useFakeTimers();
    rowGrid();
    const moved = vi.fn();
    grid!.on('rowsMoved', moved);
    grid!.setFocusedCell(1, 'qty');
    expect(down()).toBe(true);
    expect(names()).toEqual(['Ann', 'Cid', 'Bob', 'Dan']);
    expect(grid!.getFocusedCell()).toMatchObject({ rowIndex: 2, colId: 'qty' });
    expect(moved).toHaveBeenCalledTimes(1);
    expect(said()).toBe('Row moved to position 3 of 4');
    down();
    down(); // already last
    expect(names()).toEqual(['Ann', 'Cid', 'Dan', 'Bob']);
    up();
    expect(names()).toEqual(['Ann', 'Cid', 'Bob', 'Dan']);
    grid!.undo();
    expect(names()).toEqual(['Ann', 'Cid', 'Dan', 'Bob']);
  });

  it('moves the selected rows, or the rows of the range, together', () => {
    vi.useFakeTimers();
    rowGrid({ rowSelection: 'multiple' });
    grid!.selectRows([2, 4]);
    grid!.setFocusedCell(3, 'name'); // Dan, selected
    up();
    expect(names()).toEqual(['Bob', 'Dan', 'Ann', 'Cid']);
    expect(grid!.getFocusedCell()).toMatchObject({ rowIndex: 1 });
    expect(said()).toBe('2 rows moved to position 1 of 4');
    up(); // Bob is first already
    expect(names()).toEqual(['Bob', 'Dan', 'Ann', 'Cid']);
    grid!.selectRows([2, 4], false);
    grid!.setSelectedRange({ startRow: 1, endRow: 2, startCol: 0, endCol: 1 });
    down();
    expect(names()).toEqual(['Bob', 'Cid', 'Dan', 'Ann']);
    // the range follows its rows
    expect(grid!.getSelectedRange()).toMatchObject({ startRow: 2, endRow: 3 });
  });

  it('keeps tree rows among their siblings', () => {
    rowGrid({
      rowData: [
        { id: 1, name: 'A', parentId: null },
        { id: 2, name: 'A1', parentId: 1 },
        { id: 3, name: 'A2', parentId: 1 },
        { id: 4, name: 'B', parentId: null },
      ],
      treeData: { parentIdField: 'parentId' },
      columns: [{ field: 'name', rowDrag: true, tree: true }],
    });
    grid!.expandAll();
    expect(names()).toEqual(['A', 'A1', 'A2', 'B']);
    grid!.setFocusedCell(2, 'name'); // A2
    down(); // the last child: stays a child
    expect(names()).toEqual(['A', 'A1', 'A2', 'B']);
    up();
    expect(names()).toEqual(['A', 'A2', 'A1', 'B']);
    grid!.setFocusedCell(0, 'name'); // A, with its children
    down();
    expect(names()).toEqual(['B', 'A', 'A2', 'A1']);
  });

  it('leaves Alt+Shift+arrows to the range without a rowDrag column, or while sorted', () => {
    rowGrid({ columns: [{ field: 'name' }, { field: 'qty' }] });
    grid!.setFocusedCell(1, 'name');
    down();
    expect(names()).toEqual(['Ann', 'Bob', 'Cid', 'Dan']);
    expect(grid!.getSelectedRange()).toMatchObject({ startRow: 1, endRow: 2 });
    grid!.destroy();
    rowGrid({ initialState: { sort: [{ colId: 'name', dir: 'desc' }] } });
    grid!.setFocusedCell(1, 'name');
    down();
    expect(names()).toEqual(['Dan', 'Cid', 'Bob', 'Ann']);
  });

  it('moves to other keys with keyBindings', () => {
    rowGrid({ keyBindings: { moveRowsDown: 'Mod+Shift+ArrowDown', moveRowsUp: null } });
    grid!.setFocusedCell(0, 'name');
    down(); // the old key extends the range again
    expect(names()).toEqual(['Ann', 'Bob', 'Cid', 'Dan']);
    expect(grid!.getSelectedRange()).toMatchObject({ startRow: 0, endRow: 1 });
    press(scroller(), 'Escape'); // the focus alone, on Bob
    press(scroller(), 'ArrowDown', { ctrlKey: true, shiftKey: true });
    expect(names()).toEqual(['Ann', 'Cid', 'Bob', 'Dan']);
  });
});
