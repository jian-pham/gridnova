import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  name: string;
  qty: number;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(extra: Partial<GridOptions<Row>> = {}) {
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    columns: [{ field: 'name' }, { field: 'qty', type: 'number' }],
    rowData: [
      { id: 1, name: 'Ann', qty: 1 },
      { id: 2, name: 'Bob', qty: 2 },
    ],
    getRowId: (r) => r.id,
    editable: true,
    ...extra,
  });
  grid.setFocusedCell(0, 'name');
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

function press(target: EventTarget, key: string, init: KeyboardEventInit = {}): boolean {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e.defaultPrevented;
}

const editorInput = () => host.querySelector<HTMLInputElement>('.gn-editor')!;

describe('registerShortcut inEditors', () => {
  it('does not fire inside an editor by default', () => {
    make();
    const save = vi.fn();
    grid.registerShortcut('Mod+S', save);
    grid.startEditing();
    expect(press(editorInput(), 's', { ctrlKey: true })).toBe(false);
    expect(save).not.toHaveBeenCalled();
    expect(grid.isEditing).toBe(true);
  });

  it('fires inside a cell editor before its keys, and the editor stays open', () => {
    make();
    const seen: boolean[] = [];
    grid.registerShortcut('Mod+S', () => void seen.push(grid.isEditing), { inEditors: true });
    // Enter is the editor's key; a shortcut on it wins inside the editor
    grid.registerShortcut('Mod+Enter', () => void grid.stopEditing(), { inEditors: true });
    grid.startEditing();
    editorInput().value = 'Anna';
    expect(press(editorInput(), 's', { ctrlKey: true })).toBe(true);
    expect(seen).toEqual([true]);
    expect(grid.isEditing).toBe(true);
    press(editorInput(), 'Enter', { ctrlKey: true });
    expect(grid.isEditing).toBe(false);
    expect(grid.getValue(1, 'name')).toBe('Anna');
    // and it still fires on the grid itself
    expect(press(grid.elements.scroller, 's', { ctrlKey: true })).toBe(true);
    expect(seen).toEqual([true, false]);
  });

  it('a handler returning false leaves the key to the editor', () => {
    make();
    grid.registerShortcut('Escape', () => false, { inEditors: true });
    grid.startEditing();
    editorInput().value = 'X';
    press(editorInput(), 'Escape');
    expect(grid.isEditing).toBe(false);
    expect(grid.getValue(1, 'name')).toBe('Ann'); // cancelled as usual
  });

  it('fires in full-row editing', () => {
    make({ editType: 'row' });
    const fn = vi.fn();
    grid.registerShortcut('F9', fn, { inEditors: true });
    grid.startRowEdit(1);
    const eds = host.querySelectorAll<HTMLElement>('.gn-editor');
    expect(eds.length).toBeGreaterThan(1);
    expect(press(eds[1], 'F9')).toBe(true);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(grid.isRowEditing).toBe(true);
  });

  it('fires in the find bar, and its removal works', () => {
    make({ findBar: true });
    const fn = vi.fn();
    const off = grid.registerShortcut('Mod+G', fn, { inEditors: true });
    press(grid.elements.scroller, 'f', { ctrlKey: true });
    const input = host.querySelector<HTMLInputElement>('.gn-find-input')!;
    expect(input).toBeTruthy();
    expect(press(input, 'g', { ctrlKey: true })).toBe(true);
    expect(fn).toHaveBeenCalledTimes(1);
    off();
    expect(press(input, 'g', { ctrlKey: true })).toBe(false);
    expect(fn).toHaveBeenCalledTimes(1);
    // the find bar keeps its own keys
    press(input, 'Escape');
    expect(host.querySelector('.gn-find')?.hasAttribute('hidden') ?? true).toBe(true);
  });
});
