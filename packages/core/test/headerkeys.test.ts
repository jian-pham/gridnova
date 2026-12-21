import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createGrid, type ColumnDef, type Grid, type GridOptions } from '../src';

type Row = Record<string, number | string>;

let host: HTMLElement;
let grid: Grid<Row> | undefined;

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
});

afterEach(() => {
  grid?.destroy();
  grid = undefined;
  host.remove();
});

function make(columns: ColumnDef<Row>[], options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  grid = createGrid<Row>(host, {
    columns,
    rowData: [
      { id: 2, region: 'B', total: 30, q1: 10, q2: 20, note: 'x' },
      { id: 1, region: 'A', total: 5, q1: 2, q2: 3, note: 'y' },
    ],
    ...options,
  });
  return grid;
}

function press(key: string, init: KeyboardEventInit = {}): boolean {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  grid!.elements.scroller.dispatchEvent(e);
  return e.defaultPrevented;
}

const focused = () => host.querySelector<HTMLElement>('.gn-header-focused');
const pointed = () => {
  const id = grid!.elements.scroller.getAttribute('aria-activedescendant');
  return id ? document.getElementById(id) : null;
};

const year: ColumnDef<Row> = {
  header: '2026',
  children: [
    { field: 'total', columnGroupShow: 'closed' },
    { field: 'q1', columnGroupShow: 'open' },
    { field: 'q2', columnGroupShow: 'open' },
    { field: 'note' },
  ],
};

describe('header keyboard', () => {
  it('↑ on the first row moves into the header; ↓ goes back to the rows', () => {
    make([{ field: 'id' }, { field: 'region' }]);
    grid!.setFocusedCell(1, 'region');
    press('ArrowUp');
    expect(grid!.getFocusedCell()!.rowIndex).toBe(0);
    expect(focused()).toBeNull();
    press('ArrowUp');
    expect(focused()!.dataset.colId).toBe('region');
    expect(pointed()).toBe(focused());
    // ← → move along the headers, and the cells do not move meanwhile
    press('ArrowLeft');
    expect(focused()!.dataset.colId).toBe('id');
    expect(grid!.getFocusedCell()!.colId).toBe('region');
    press('ArrowDown');
    expect(focused()).toBeNull();
    expect(grid!.getFocusedCell()).toMatchObject({ rowIndex: 0, colId: 'id' });
    expect(pointed()!.classList).toContain('gn-cell');
  });

  it('Enter sorts, Shift+Enter adds to the sort, and the focus stays on the header', () => {
    make([{ field: 'id' }, { field: 'region' }]);
    grid!.setFocusedCell(0, 'id');
    press('ArrowUp');
    press('Enter');
    expect(grid!.getSortModel()).toEqual([{ colId: 'id', dir: 'asc' }]);
    // the header was drawn again: the mark follows
    expect(focused()!.dataset.colId).toBe('id');
    expect(pointed()).toBe(focused());
    press('ArrowRight');
    press('Enter', { shiftKey: true });
    expect(grid!.getSortModel()).toEqual([
      { colId: 'id', dir: 'asc' },
      { colId: 'region', dir: 'asc' },
    ]);
  });

  it('Enter on a group that does not collapse sorts by its first column', () => {
    make([{ field: 'id' }, { header: 'Sales', children: [{ field: 'q1' }, { field: 'q2' }] }]);
    grid!.setFocusedCell(0, 'q2');
    press('ArrowUp');
    press('ArrowUp');
    expect(focused()!.classList).toContain('gn-header-group');
    press('Enter');
    expect(grid!.getSortModel()).toEqual([{ colId: 'q1', dir: 'asc' }]);
    expect(focused()!.classList).toContain('gn-header-group');
  });

  it('opens and closes a collapsible column group from its header', () => {
    make([{ field: 'id' }, year]);
    grid!.setFocusedCell(0, 'total');
    press('ArrowUp');
    expect(focused()!.dataset.colId).toBe('total');
    press('ArrowUp');
    expect(focused()!.classList).toContain('gn-header-group');
    expect(grid!.isColumnGroupOpened('2026')).toBe(false);
    press('Enter');
    expect(grid!.isColumnGroupOpened('2026')).toBe(true);
    expect(focused()!.classList).toContain('gn-header-group');
    expect(focused()!.querySelector('.gn-group-expand')!.getAttribute('aria-expanded')).toBe(
      'true',
    );
    // ← from the group goes to the column left of it, which has no group: its own header
    press('ArrowLeft');
    expect(focused()!.dataset.colId).toBe('id');
    press('ArrowRight');
    expect(focused()!.dataset.colId).toBe('q1');
    press('Escape');
    expect(focused()).toBeNull();
  });

  it('Space toggles the select-all checkbox; a click on a cell takes the keyboard back', () => {
    make([{ field: 'id' }], { rowSelection: 'multiple', checkboxColumn: true });
    grid!.setFocusedCell(0, 0);
    press('ArrowUp');
    press(' ');
    expect(grid!.getSelectedRows()).toHaveLength(2);
    press(' ');
    expect(grid!.getSelectedRows()).toHaveLength(0);
    grid!.setFocusedCell(1, 'id');
    expect(focused()).toBeNull();
    press('ArrowDown');
    expect(grid!.getFocusedCell()!.rowIndex).toBe(1);
  });

  it('Shift+F10 opens the header menu', () => {
    make([{ field: 'id' }, { field: 'region' }]);
    grid!.setFocusedCell(0, 'region');
    press('ArrowUp');
    press('F10', { shiftKey: true });
    expect(document.querySelector('.gn-menu')).not.toBeNull();
  });
});

describe('Alt+↑ to the group row', () => {
  it('moves to the row’s group, then to the group above it', () => {
    make([{ field: 'region' }, { field: 'note' }, { field: 'total', aggregate: 'sum' }], {
      groupBy: ['region', 'note'],
      groupDefaultExpanded: true,
      stickyGroupRows: true,
    });
    // A, y, 1, B, x, 2
    grid!.setFocusedCell(5, 'total');
    expect(grid!.getNodeAt(5)!.group).toBeUndefined();
    press('ArrowUp', { altKey: true });
    expect(grid!.getFocusedCell()!.rowIndex).toBe(4);
    const tree = grid!.getFocusedCell()!.colId;
    expect(tree).not.toBe('total');
    press('ArrowUp', { altKey: true });
    expect(grid!.getFocusedCell()!.rowIndex).toBe(3);
    // a top group has none: the focus stays
    press('ArrowUp', { altKey: true });
    expect(grid!.getFocusedCell()!.rowIndex).toBe(3);
    // and ← then closes it, as a click on its sticky copy does
    press('ArrowLeft');
    expect(grid!.getNodeAt(3)!.expanded).toBe(false);
  });
});
