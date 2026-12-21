import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';
import { vi as viText } from '../src/locales/vi';

/* Single-pointer alternatives to drags (roadmap item 98, WCAG 2.5.7): moving rows from a
   menu, moving columns and setting their width from the header menu. */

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

const rightClick = (target: Element) => {
  const e = new MouseEvent('contextmenu', {
    bubbles: true,
    cancelable: true,
    clientX: 10,
    clientY: 10,
  });
  target.dispatchEvent(e);
  return e;
};
const menuIds = () =>
  [...document.querySelectorAll<HTMLElement>('.gn-menu .gn-menu-item')].map((i) => i.dataset.id);
const item = (id: string) =>
  document.querySelector<HTMLElement>(`.gn-menu .gn-menu-item[data-id="${id}"]`)!;
const disabled = (id: string) => item(id).getAttribute('aria-disabled') === 'true';
const said = () => {
  vi.advanceTimersByTime(1000);
  return host.querySelector('.gn-live')!.textContent;
};
const rowEl = (id: number) => host.querySelector(`.gn-row[data-row-id="${id}"]`)!;
const cellEl = (id: number, colId: string) =>
  rowEl(id).querySelector(`.gn-cell[data-col-id="${colId}"]`)!;
const header = (colId: string) =>
  host.querySelector<HTMLElement>(`.gn-header-leaf[data-col-id="${colId}"]`)!;

const rows = () => [
  { id: 1, name: 'Ann', qty: 1 },
  { id: 2, name: 'Bob', qty: 2 },
  { id: 3, name: 'Cid', qty: 3 },
  { id: 4, name: 'Dan', qty: 4 },
];

describe('moving rows from a menu', () => {
  const rowGrid = (options: Partial<GridOptions<Row>> = {}) =>
    make({
      columns: [{ field: 'name', rowDrag: true }, { field: 'qty' }],
      rowData: rows(),
      ...options,
    });
  const names = () => grid!.getDisplayedRows().map((r) => r.name);
  const handle = (id: number) => rowEl(id).querySelector('.gn-row-drag')!;

  it('a right click on the drag handle offers the moves, which move the row', () => {
    vi.useFakeTimers();
    rowGrid();
    const moved = vi.fn();
    grid!.on('rowsMoved', moved);
    expect(rightClick(handle(1)).defaultPrevented).toBe(true);
    expect(menuIds()).toEqual(['moveRowUp', 'moveRowDown', 'moveRowToTop', 'moveRowToBottom']);
    // already first
    expect(disabled('moveRowUp')).toBe(true);
    expect(disabled('moveRowToTop')).toBe(true);
    item('moveRowDown').click();
    expect(names()).toEqual(['Bob', 'Ann', 'Cid', 'Dan']);
    expect(moved).toHaveBeenCalledTimes(1);
    expect(said()).toBe('Row moved to position 2 of 4');
    expect(grid!.getFocusedCell()).toMatchObject({ rowIndex: 1, colId: 'name' });
    rightClick(handle(1));
    item('moveRowToBottom').click();
    expect(names()).toEqual(['Bob', 'Cid', 'Dan', 'Ann']);
    rightClick(handle(3));
    item('moveRowToTop').click();
    expect(names()).toEqual(['Cid', 'Bob', 'Dan', 'Ann']);
    rightClick(handle(2));
    item('moveRowUp').click();
    expect(names()).toEqual(['Bob', 'Cid', 'Dan', 'Ann']);
    grid!.undo();
    expect(names()).toEqual(['Cid', 'Bob', 'Dan', 'Ann']);
  });

  it('leaves other cells to the browser, and offers nothing while rows cannot move', () => {
    rowGrid();
    expect(rightClick(cellEl(1, 'qty')).defaultPrevented).toBe(false);
    grid!.setSortModel([{ colId: 'qty', dir: 'desc' }]);
    // sorted: the handle shows no menu of moves (the browser's menu instead)
    const h = handle(1);
    if (h) expect(rightClick(h).defaultPrevented).toBe(false);
  });

  it('takes the selected rows along, and adds the moves to a cell menu the grid shows', () => {
    vi.useFakeTimers();
    rowGrid({ rowSelection: 'multiple', notes: true });
    grid!.selectRows([2, 3]);
    rightClick(cellEl(2, 'qty'));
    expect(menuIds()).toEqual(
      expect.arrayContaining(['addNote', 'moveRowUp', 'moveRowDown', 'moveRowToBottom']),
    );
    item('moveRowToBottom').click();
    expect(names()).toEqual(['Ann', 'Dan', 'Bob', 'Cid']);
    expect(said()).toBe('2 rows moved to position 3 of 4');
  });

  it('offers no moves in a cell menu of a grid without row drag', () => {
    make({ columns: [{ field: 'name' }, { field: 'qty' }], rowData: rows(), notes: true });
    rightClick(cellEl(1, 'qty'));
    expect(menuIds()).not.toContain('moveRowUp');
  });

  it('puts the moves in the row-number menu of spreadsheet mode, for the selected rows', () => {
    rowGrid({ spreadsheet: true, editable: true });
    const num = (id: number) => rowEl(id).querySelector('.gn-cell[data-col-id="__rownum"]')!;
    grid!.setFocusedCell(1, 'name');
    grid!.setSelectedRange({ startRow: 1, endRow: 2, startCol: 1, endCol: 2 });
    rightClick(num(2));
    expect(menuIds()).toEqual(
      expect.arrayContaining(['insertRowAbove', 'moveRowUp', 'moveRowDown', 'hideRows']),
    );
    item('moveRowUp').click();
    expect(names()).toEqual(['Bob', 'Cid', 'Ann', 'Dan']);
  });
});

describe('the fill handle without a drag', () => {
  it('a right click on the handle offers Fill series for the range', () => {
    make({
      columns: [{ field: 'n', type: 'number' }],
      rowData: [{ id: 1, n: 1 }, { id: 2, n: 2 }, { id: 3 }, { id: 4 }],
      editable: true,
    });
    grid!.setSelectedRange({ startRow: 0, endRow: 3, startCol: 0, endCol: 0 });
    const knob = host.querySelector('.gn-range-handle')!;
    expect(rightClick(knob).defaultPrevented).toBe(true);
    expect(menuIds()).toEqual(['fillSeries']);
    item('fillSeries').click();
    expect(grid!.getRowData().map((r) => r.n)).toEqual([1, 2, 3, 4]);
  });

  it('leaves the handle alone with cellMenu: false', () => {
    make({
      columns: [{ field: 'n', type: 'number' }],
      rowData: [{ id: 1, n: 1 }, { id: 2 }],
      editable: true,
      cellMenu: false,
    });
    grid!.setSelectedRange({ startRow: 0, endRow: 1, startCol: 0, endCol: 0 });
    expect(rightClick(host.querySelector('.gn-range-handle')!).defaultPrevented).toBe(false);
  });
});

describe('moving columns from the header menu', () => {
  const colGrid = (options: Partial<GridOptions<Row>> = {}) =>
    make({
      columns: [{ field: 'a' }, { field: 'b' }, { field: 'c' }],
      rowData: [{ id: 1, a: 1, b: 2, c: 3 }],
      ...options,
    });
  const order = () => grid!.getColumns().map((c) => c.colId);

  it('moves a column left and right past the next one, as seen', () => {
    colGrid();
    const moved = vi.fn();
    grid!.on('columnMoved', moved);
    rightClick(header('a'));
    expect(disabled('moveLeft')).toBe(true);
    item('moveRight').click();
    expect(order()).toEqual(['b', 'a', 'c']);
    expect(moved).toHaveBeenCalledWith(expect.objectContaining({ colId: 'a', toIndex: 1 }));
    rightClick(header('a'));
    item('moveRight').click();
    expect(order()).toEqual(['b', 'c', 'a']);
    rightClick(header('a'));
    expect(disabled('moveRight')).toBe(true);
    item('moveLeft').click();
    expect(order()).toEqual(['b', 'a', 'c']);
  });

  it('keeps pinned columns on their side, skips hidden ones and honours movable: false', () => {
    colGrid({
      columns: [
        { field: 'a', pinned: 'left' },
        { field: 'b' },
        { field: 'h', hidden: true },
        { field: 'c' },
        { field: 'd', movable: false },
      ],
    });
    rightClick(header('b'));
    expect(disabled('moveLeft')).toBe(true);
    item('moveRight').click();
    expect(order().filter((c) => c !== 'h')).toEqual(['a', 'c', 'b', 'd']);
    rightClick(header('d'));
    expect(menuIds()).not.toContain('moveLeft');
  });

  it('swaps left and right in a right-to-left grid', () => {
    colGrid({ rtl: true });
    rightClick(header('a'));
    const ids = menuIds();
    expect(ids.indexOf('moveLeft')).toBeLessThan(ids.indexOf('moveRight'));
    // the first column is the rightmost: it can only go left (later in the order)
    expect(disabled('moveRight')).toBe(true);
    item('moveLeft').click();
    expect(order()).toEqual(['b', 'a', 'c']);
  });
});

describe('column width dialog', () => {
  const widthGrid = (options: Partial<GridOptions<Row>> = {}) =>
    make({
      columns: [{ field: 'a', width: 100, minWidth: 50, maxWidth: 400 }, { field: 'b' }],
      rowData: [{ id: 1, a: 1, b: 2 }],
      ...options,
    });
  const dialog = () => host.querySelector<HTMLElement>('.gn-width-dialog');
  const input = () => dialog()!.querySelector('input')!;
  const width = (colId: string) => grid!.getColumns().find((c) => c.colId === colId)!.width;
  const key = (target: Element, k: string, init: KeyboardEventInit = {}) =>
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }),
    );

  it('opens from the header menu, labelled, with the width and its limits', () => {
    widthGrid();
    rightClick(header('a'));
    item('columnWidth').click();
    const d = dialog()!;
    expect(d.getAttribute('role')).toBe('dialog');
    expect(d.getAttribute('aria-label')).toBe('Width of a');
    expect(document.activeElement).toBe(input());
    expect(input().value).toBe('100');
    // the grid's number box: a text box that takes only a number, its limits for assistive tech
    expect(input().getAttribute('aria-valuemin')).toBe('50');
    expect(input().getAttribute('aria-valuemax')).toBe('400');
    const hint = document.getElementById(input().getAttribute('aria-describedby')!)!;
    expect(hint.textContent).toBe('From 50 to 400 pixels');
    expect(host.querySelector(`label[for="${input().id}"]`)!.textContent).toBe('Width in pixels');
  });

  it('sets the width on Enter, within the limits, and reads it out', () => {
    vi.useFakeTimers();
    widthGrid();
    const resized = vi.fn();
    grid!.on('columnResized', resized);
    rightClick(header('a'));
    item('columnWidth').click();
    input().value = '180';
    key(input(), 'Enter');
    expect(dialog()).toBeNull();
    expect(width('a')).toBe(180);
    expect(resized).toHaveBeenCalledWith(expect.objectContaining({ colId: 'a', width: 180 }));
    expect(said()).toBe('a, 180 pixels wide');
    // the focus goes back to the grid
    expect(host.contains(document.activeElement)).toBe(true);
    rightClick(header('a'));
    item('columnWidth').click();
    input().value = '9000';
    dialog()!.querySelectorAll('button')[1].click(); // OK
    expect(width('a')).toBe(400);
  });

  it('leaves the width on Escape, Cancel or a press outside; keeps a wrong entry open', () => {
    widthGrid();
    const open = () => {
      rightClick(header('a'));
      item('columnWidth').click();
    };
    open();
    input().value = '300';
    key(input(), 'Escape');
    expect(dialog()).toBeNull();
    open();
    input().value = '300';
    dialog()!.querySelectorAll('button')[0].click(); // Cancel
    expect(dialog()).toBeNull();
    open();
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(dialog()).toBeNull();
    expect(width('a')).toBe(100);
    open();
    input().value = '';
    key(input(), 'Enter');
    expect(dialog()).not.toBeNull();
    expect(input().getAttribute('aria-invalid')).toBe('true');
  });

  it('keeps Tab inside the dialog', () => {
    widthGrid();
    rightClick(header('a'));
    item('columnWidth').click();
    const [cancel, ok] = dialog()!.querySelectorAll('button');
    key(input(), 'Tab');
    expect(document.activeElement).toBe(cancel);
    key(cancel, 'Tab');
    expect(document.activeElement).toBe(ok);
    key(ok, 'Tab');
    expect(document.activeElement).toBe(input());
    key(input(), 'Tab', { shiftKey: true });
    expect(document.activeElement).toBe(ok);
  });

  it('is not offered for a column that cannot be resized; translated', () => {
    widthGrid({
      columns: [{ field: 'a', resizable: false }, { field: 'b' }],
      localeText: viText,
    });
    rightClick(header('a'));
    expect(menuIds()).not.toContain('columnWidth');
    grid!.closeMenu();
    rightClick(header('b'));
    expect(item('columnWidth').textContent).toContain('Độ rộng cột…');
  });
});
