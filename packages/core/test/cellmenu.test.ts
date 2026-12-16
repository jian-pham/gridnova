import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions, type MenuItem } from '../src';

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
    rowData: [
      { id: 1, name: 'Ann', qty: 3 },
      { id: 2, name: 'Bob', qty: 1 },
    ],
    getRowId: (r) => r.id,
    ...options,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const cellOf = (r: number, c: number) =>
  host.querySelector<HTMLElement>(`.gn-body .gn-row[data-r="${r}"] .gn-cell[data-c="${c}"]`)!;
const rightClick = (target: HTMLElement) => {
  const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5 });
  target.dispatchEvent(e);
  return e;
};
const ids = () =>
  [...host.querySelectorAll<HTMLElement>('.gn-menu-item')].map((el) => el.dataset.id);

describe('cellMenu option', () => {
  it('keeps the browser menu by default when no built-in feature is on', () => {
    grid = make();
    expect(rightClick(cellOf(0, 0)).defaultPrevented).toBe(false);
    expect(host.querySelector('.gn-menu')).toBeNull();
  });

  it('adds app items with the cell, the event and the built-in items', () => {
    const run = vi.fn();
    const seen: Array<[unknown, string, number, number]> = [];
    grid = make({
      notes: true,
      cellMenu: (p) => {
        seen.push([p.node.id, p.column.colId, p.rowIndex, p.items.length]);
        return [...p.items, 'separator', { id: 'open', label: 'Open order', action: run }];
      },
    });
    const e = rightClick(cellOf(1, 1));
    expect(e.defaultPrevented).toBe(true);
    expect(seen).toEqual([['2', 'qty', 1, 2]]);
    expect(ids()).toEqual(['addNote', 'deleteNote', 'open']);
    host.querySelector<HTMLElement>('.gn-menu-item[data-id="open"]')!.click();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('gives a menu without notes or formats, and an empty list leaves the browser menu', () => {
    grid = make({
      cellMenu: ({ value }): MenuItem[] =>
        value === 'Ann' ? [{ id: 'hello', label: `Hello ${String(value)}` }] : [],
    });
    expect(rightClick(cellOf(0, 0)).defaultPrevented).toBe(true);
    expect(ids()).toEqual(['hello']);
    grid.closeMenu();
    expect(rightClick(cellOf(1, 0)).defaultPrevented).toBe(false);
  });

  it('false turns the built-in cell menu off', () => {
    grid = make({ notes: true, userFormatting: true, cellMenu: false });
    expect(rightClick(cellOf(0, 0)).defaultPrevented).toBe(false);
    expect(host.querySelector('.gn-menu')).toBeNull();
  });

  it('can be set later with setOptions, and a cellContextMenu handler still wins', () => {
    grid = make();
    grid.setOptions({ cellMenu: (p) => [{ id: 'x', label: p.column.header }] });
    grid.on('cellContextMenu', (p) => {
      if (p.column.colId === 'qty') p.event.preventDefault();
    });
    expect(rightClick(cellOf(0, 0)).defaultPrevented).toBe(true);
    expect(ids()).toEqual(['x']);
    const e = rightClick(cellOf(0, 1));
    expect(e.defaultPrevented).toBe(true); // by the handler, which shows its own menu
  });
});
