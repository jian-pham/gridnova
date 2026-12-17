import { afterEach, describe, expect, it, vi } from 'vitest';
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
    columns: [
      { field: 'name', editable: true },
      { field: 'qty', type: 'number' },
    ],
    rowData: [
      { id: 1, name: 'Ann', qty: 3 },
      { id: 2, name: 'Bob', qty: 1 },
    ],
    getRowId: (r) => r.id,
    ...options,
  });
}

afterEach(() => {
  vi.useRealTimers();
  grid?.destroy();
  host?.remove();
});

const cellOf = (r: number, colId: string) => {
  const c = grid.getColumns().findIndex((x) => x.colId === colId);
  return host.querySelector<HTMLElement>(
    `.gn-body .gn-row[data-r="${r}"] .gn-cell[data-c="${c}"]`,
  )!;
};
const rightClick = (target: HTMLElement) => {
  const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5 });
  target.dispatchEvent(e);
  return e;
};
const item = (id: string) => host.querySelector<HTMLElement>(`.gn-menu-item[data-id="${id}"]`);
const editor = () => host.querySelector<HTMLElement>('.gn-note-editor');
const key = (target: EventTarget, k: string, init: KeyboardEventInit = {}) =>
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }),
  );

describe('cell notes', () => {
  it('starts with cellNotes, marks the cell, and lists them', () => {
    grid = make({ cellNotes: [{ rowId: 2, colId: 'qty', text: 'Check stock' }] });
    expect(grid.getNote(2, 'qty')).toBe('Check stock');
    expect(grid.getNote(1, 'qty')).toBeNull();
    expect(cellOf(1, 'qty').classList.contains('gn-cell-has-note')).toBe(true);
    expect(cellOf(0, 'qty').classList.contains('gn-cell-has-note')).toBe(false);
    expect(grid.getNotes()).toEqual([{ rowId: '2', colId: 'qty', text: 'Check stock' }]);
  });

  it('sets and deletes with setNote, emits noteChanged, and blank text deletes', () => {
    grid = make();
    const seen: unknown[] = [];
    grid.on('noteChanged', (e) => seen.push([e.rowId, e.colId, e.oldText, e.text, e.source]));
    grid.setNote(1, 'name', 'VIP');
    expect(cellOf(0, 'name').classList.contains('gn-cell-has-note')).toBe(true);
    grid.setNote(1, 'name', 'VIP'); // same text: nothing
    grid.setNote(1, 'name', '   ');
    expect(grid.getNote(1, 'name')).toBeNull();
    expect(cellOf(0, 'name').classList.contains('gn-cell-has-note')).toBe(false);
    expect(seen).toEqual([
      ['1', 'name', null, 'VIP', 'api'],
      ['1', 'name', 'VIP', null, 'api'],
    ]);
  });

  it('follows the row through sorting', () => {
    grid = make({ cellNotes: [{ rowId: 1, colId: 'name', text: 'first' }] });
    grid.setSortModel([{ colId: 'qty', dir: 'asc' }]);
    expect(cellOf(1, 'name').classList.contains('gn-cell-has-note')).toBe(true);
    expect(cellOf(0, 'name').classList.contains('gn-cell-has-note')).toBe(false);
  });

  it('is undone and redone, without marking the row changed', () => {
    grid = make();
    grid.setNote(1, 'name', 'a');
    grid.setNote(1, 'name', 'b');
    expect(grid.hasChanges()).toBe(false);
    grid.undo();
    expect(grid.getNote(1, 'name')).toBe('a');
    grid.undo();
    expect(grid.getNote(1, 'name')).toBeNull();
    grid.redo();
    expect(grid.getNote(1, 'name')).toBe('a');
    const sources: string[] = [];
    grid.on('noteChanged', (e) => sources.push(e.source));
    grid.redo();
    expect(grid.getNote(1, 'name')).toBe('b');
    expect(sources).toEqual(['redo']);
  });

  it('keeps notes of rows still there after setRowData, drops the others', () => {
    grid = make({
      cellNotes: [
        { rowId: 1, colId: 'name', text: 'keep' },
        { rowId: 2, colId: 'name', text: 'drop' },
      ],
    });
    grid.setRowData([
      { id: 1, name: 'Ann', qty: 3 },
      { id: 3, name: 'Cy', qty: 2 },
    ]);
    expect(grid.getNotes()).toEqual([{ rowId: '1', colId: 'name', text: 'keep' }]);
  });

  it('leaves the notes of a removed new row out of getNotes, and brings them back on undo', () => {
    grid = make();
    const [node] = grid.addRows([{ id: 9, name: 'New', qty: 0 }]);
    grid.setNote(node.id, 'name', 'fresh');
    grid.deleteRows([node.id]); // an unsaved new row goes away at once
    expect(grid.getNotes()).toEqual([]);
    grid.undo();
    expect(grid.getNotes()).toEqual([{ rowId: '9', colId: 'name', text: 'fresh' }]);
  });

  it('shows the note as a tooltip; an error message wins', () => {
    vi.useFakeTimers();
    grid = make({ cellNotes: [{ rowId: 1, colId: 'name', text: 'Call back' }] });
    cellOf(0, 'name').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    vi.advanceTimersByTime(600);
    const tip = host.querySelector('.gn-tooltip')!;
    expect(tip.textContent).toBe('Call back');
    expect(tip.classList.contains('gn-tooltip-note')).toBe(true);
    grid.getNode(1)!.errors = { name: 'Bad name' };
    grid.refreshCells();
    cellOf(0, 'qty').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    cellOf(0, 'name').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    vi.advanceTimersByTime(600);
    expect(host.querySelector('.gn-tooltip')!.textContent).toBe('Bad name');
  });

  it('offers no cell menu unless notes is on', () => {
    grid = make();
    const e = rightClick(cellOf(0, 'name'));
    expect(e.defaultPrevented).toBe(false);
    expect(host.querySelector('.gn-menu')).toBeNull();
  });

  it('adds, edits and deletes a note from the cell menu', () => {
    grid = make({ notes: true });
    expect(rightClick(cellOf(0, 'name')).defaultPrevented).toBe(true);
    expect(item('deleteNote')!.classList.contains('gn-disabled')).toBe(true);
    item('addNote')!.click();
    const area = editor()!.querySelector('textarea')!;
    area.value = 'Hello';
    key(area, 'Enter', { ctrlKey: true });
    expect(editor()).toBeNull();
    expect(grid.getNote(1, 'name')).toBe('Hello');

    rightClick(cellOf(0, 'name'));
    item('editNote')!.click();
    expect(editor()!.querySelector('textarea')!.value).toBe('Hello');
    key(editor()!.querySelector('textarea')!, 'Escape');
    expect(grid.getNote(1, 'name')).toBe('Hello');

    rightClick(cellOf(0, 'name'));
    item('deleteNote')!.click();
    expect(grid.getNote(1, 'name')).toBeNull();
  });

  it('lets a cellContextMenu handler replace the menu', () => {
    grid = make({ notes: true });
    grid.on('cellContextMenu', (e) => e.event.preventDefault());
    rightClick(cellOf(0, 'name'));
    expect(host.querySelector('.gn-menu')).toBeNull();
  });

  it('opens the editor with Shift+F2 and saves on a press outside', () => {
    grid = make({ notes: true });
    grid.setFocusedCell(1, 'qty');
    key(grid.elements.scroller, 'F2', { shiftKey: true });
    const area = editor()!.querySelector('textarea')!;
    area.value = 'outside';
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(grid.getNote(2, 'qty')).toBe('outside');
    expect(editor()).toBeNull();
  });

  it('ignores Shift+F2 without notes, but openNoteEditor still works', () => {
    grid = make();
    grid.setFocusedCell(0, 'name');
    key(grid.elements.scroller, 'F2', { shiftKey: true });
    expect(editor()).toBeNull();
    expect(grid.openNoteEditor()).toBe(true);
    expect(editor()).not.toBeNull();
  });
});
