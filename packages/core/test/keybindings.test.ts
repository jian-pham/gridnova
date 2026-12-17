import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, DEFAULT_KEY_BINDINGS, type Grid, type GridOptions } from '../src';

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

/** Presses a key on the grid; returns whether its default was prevented. */
function press(key: string, init: KeyboardEventInit = {}): boolean {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  grid.elements.scroller.dispatchEvent(e);
  return e.defaultPrevented;
}

const findOpen = () => !!host.querySelector('.gn-find');

describe('keyBindings', () => {
  it('keeps the current keys by default', () => {
    make();
    expect(DEFAULT_KEY_BINDINGS.redo).toEqual(['Mod+Y', 'Mod+Shift+Z']);
    grid.setValue(1, 'name', 'Anna');
    press('z', { ctrlKey: true });
    expect(grid.getValue(1, 'name')).toBe('Ann');
    press('Z', { metaKey: true, shiftKey: true });
    expect(grid.getValue(1, 'name')).toBe('Anna');
    press('Delete');
    expect(grid.getValue(1, 'name')).toBe('');
    press('F2');
    expect(grid.isEditing).toBe(true);
  });

  it('moves an action to other keys', () => {
    make({ keyBindings: { find: 'Mod+Shift+F', undo: ['Alt+Backspace', 'Mod+Z'] } });
    expect(press('f', { ctrlKey: true })).toBe(false); // the browser's own find
    expect(findOpen()).toBe(false);
    expect(press('F', { ctrlKey: true, shiftKey: true })).toBe(true);
    expect(findOpen()).toBe(true);
    grid.closeFind();
    grid.setValue(1, 'name', 'Anna');
    // Alt changes what a letter types on a Mac; Backspace is a named key
    press('Backspace', { altKey: true });
    expect(grid.getValue(1, 'name')).toBe('Ann');
  });

  it('matches letters by their place when Alt changes them', () => {
    make({ keyBindings: { selectAll: 'Alt+A' } });
    expect(press('å', { altKey: true, code: 'KeyA' })).toBe(true);
    expect(grid.getSelectedRange()).toMatchObject({ startRow: 0, endRow: 1 });
  });

  it('turns actions off with null', () => {
    make({ keyBindings: { clear: null, undo: [] } });
    press('Delete');
    expect(grid.getValue(1, 'name')).toBe('Ann');
    grid.setValue(1, 'name', 'Anna');
    press('z', { ctrlKey: true });
    expect(grid.getValue(1, 'name')).toBe('Anna');
  });

  it('modifiers match exactly', () => {
    make();
    grid.setValue(1, 'name', 'Anna');
    press('z', { ctrlKey: true, altKey: true });
    expect(grid.getValue(1, 'name')).toBe('Anna');
  });

  it('copy turned off ignores the clipboard events; moved copy blocks the old keys', async () => {
    make();
    const copied: string[] = [];
    grid.on('copy', (e) => copied.push(e.text));
    const copyEvent = () => {
      grid.root.focus();
      const e = new Event('copy', { bubbles: true, cancelable: true });
      document.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(copyEvent()).toBe(true);
    expect(copied).toEqual(['Ann']);
    grid.setOptions({ keyBindings: { copy: null } });
    grid.setFocusedCell(0, 'name');
    expect(copyEvent()).toBe(false);
    expect(copied).toEqual(['Ann']);
    grid.setOptions({ keyBindings: { copy: 'Mod+Shift+C' } });
    grid.setFocusedCell(0, 'name');
    expect(press('c', { ctrlKey: true })).toBe(true);
    const write = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: write },
      configurable: true,
    });
    expect(press('C', { ctrlKey: true, shiftKey: true })).toBe(true);
    expect(write).toHaveBeenCalledWith('Ann');
    await new Promise((r) => setTimeout(r, 0));
    expect(copied).toEqual(['Ann', 'Ann']);
  });

  it('can be changed with setOptions', () => {
    make();
    grid.setOptions({ keyBindings: { edit: 'Mod+E' } });
    press('F2');
    expect(grid.isEditing).toBe(false);
    press('e', { ctrlKey: true });
    expect(grid.isEditing).toBe(true);
  });

  it('warns about a combination it cannot read', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    make({ keyBindings: { find: 'Hyper+F' } });
    press('f', { ctrlKey: true });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Hyper+F'));
    warn.mockRestore();
  });
});

describe('registerShortcut', () => {
  it('runs before the grid actions and can be removed', () => {
    make();
    const calls: string[] = [];
    const off = grid.registerShortcut(['Mod+S', 'F9'], () => void calls.push('save'));
    const undo = grid.registerShortcut('Mod+Z', () => void calls.push('mine'));
    expect(press('s', { metaKey: true })).toBe(true);
    press('F9');
    grid.setValue(1, 'name', 'Anna');
    press('z', { ctrlKey: true });
    expect(grid.getValue(1, 'name')).toBe('Anna'); // the shortcut took Ctrl+Z
    expect(calls).toEqual(['save', 'save', 'mine']);
    undo();
    off();
    press('z', { ctrlKey: true });
    expect(grid.getValue(1, 'name')).toBe('Ann');
    expect(press('s', { metaKey: true })).toBe(false);
    expect(calls).toHaveLength(3);
  });

  it('returning false leaves the key to the grid', () => {
    make();
    let seen = 0;
    grid.registerShortcut('Delete', () => {
      seen++;
      return false;
    });
    press('Delete');
    expect(seen).toBe(1);
    expect(grid.getValue(1, 'name')).toBe('');
  });

  it('works on an empty grid, not inside an editor', () => {
    make({ rowData: [] });
    let n = 0;
    grid.registerShortcut('Mod+Enter', () => void n++);
    press('Enter', { ctrlKey: true });
    expect(n).toBe(1);
    grid.setRowData([{ id: 1, name: 'Ann', qty: 1 }]);
    grid.startEditing(0, 0);
    const input = host.querySelector<HTMLInputElement>('.gn-editor')!;
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }),
    );
    expect(n).toBe(1);
  });
});
