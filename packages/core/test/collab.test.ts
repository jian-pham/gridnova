import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  name: string;
  qty: number;
  meta?: { note: string };
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(extra: Partial<GridOptions<Row>> = {}) {
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    columns: [
      { field: 'name', header: 'Name' },
      { field: 'qty', header: 'Qty', type: 'number' },
      { colId: 'double', header: 'Double', valueGetter: (r) => r.qty * 2 },
      { field: 'meta.note', header: 'Note' },
    ],
    rowData: [
      { id: 1, name: 'Ann', qty: 1, meta: { note: '' } },
      { id: 2, name: 'Bob', qty: 2, meta: { note: '' } },
    ],
    getRowId: (r) => r.id,
    editable: true,
    ...extra,
  });
}

const cell = (rowIndex: number, colIndex: number) =>
  host.querySelector<HTMLElement>(
    `.gn-body .gn-row[data-r="${rowIndex}"] .gn-cell[data-c="${colIndex}"]`,
  )!;
const editor = () => host.querySelector<HTMLInputElement>('.gn-editor')!;

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

describe('applyRemoteChanges', () => {
  it('writes values without counting them as the user’s changes or undo steps', () => {
    make();
    const result = grid.applyRemoteChanges([
      { rowId: 1, colId: 'name', value: 'Anna' },
      { rowId: 2, colId: 'qty', value: 5 },
    ]);
    expect(result.updated.map((n) => n.id)).toEqual(['1', '2']);
    expect(grid.getValue(1, 'name')).toBe('Anna');
    expect(grid.getValue(2, 'double')).toBe(10);
    expect(grid.hasChanges()).toBe(false);
    expect(grid.canUndo).toBe(false);
  });

  it('skips unknown rows, unknown columns, computed columns and nested fields', () => {
    make();
    const result = grid.applyRemoteChanges([
      { rowId: 9, colId: 'name', value: 'x' },
      { rowId: 1, colId: 'nope', value: 'x' },
      { rowId: 1, colId: 'double', value: 4 },
      { rowId: 1, colId: 'meta.note', value: 'x' },
    ]);
    expect(result.updated).toEqual([]);
    expect(result.skipped).toHaveLength(4);
  });

  it('keeps the user’s unsaved value and marks the conflict', () => {
    make();
    const conflicts = vi.fn();
    grid.on('cellConflict', conflicts);
    grid.setValue(1, 'name', 'Mine');
    const result = grid.applyRemoteChanges([{ rowId: 1, colId: 'name', value: 'Theirs' }]);
    expect(result.conflicts).toBe(1);
    expect(grid.getValue(1, 'name')).toBe('Mine');
    expect(grid.getNode(1)!.conflicts?.name).toEqual({ local: 'Mine', server: 'Theirs' });
    expect(conflicts).toHaveBeenCalledOnce();
  });

  it('leaves an open editor open, and marks a conflict when the user typed', () => {
    make();
    grid.setFocusedCell(0, 'name');
    grid.startEditing();
    editor().value = 'Typed';
    const result = grid.applyRemoteChanges([
      { rowId: 1, colId: 'name', value: 'Theirs' },
      { rowId: 2, colId: 'name', value: 'Bobby' },
    ]);
    expect(grid.isEditing).toBe(true);
    expect(result.conflicts).toBe(1);
    expect(grid.getValue(2, 'name')).toBe('Bobby');
    expect(grid.stopEditing()).toBe(true);
    expect(grid.getValue(1, 'name')).toBe('Typed');
  });

  it('does not write an untouched editor’s old value over the remote one', () => {
    make();
    grid.setFocusedCell(0, 'name');
    grid.startEditing();
    grid.applyRemoteChanges([{ rowId: 1, colId: 'name', value: 'Theirs' }]);
    expect(editor().classList.contains('gn-editor-stale')).toBe(true);
    expect(editor().title).toContain('Theirs');
    expect(grid.stopEditing()).toBe(true);
    expect(grid.getValue(1, 'name')).toBe('Theirs');
    expect(grid.hasChanges()).toBe(false);
  });

  it('in full-row editing saves the typed cells and keeps remote values of the others', () => {
    make({ editType: 'row' });
    grid.startRowEdit(1, 'name');
    const inputs = [...host.querySelectorAll<HTMLInputElement>('.gn-editor')];
    inputs[0].value = 'Typed';
    grid.applyRemoteChanges([{ rowId: 1, colId: 'qty', value: 42 }]);
    expect(grid.stopRowEdit()).toBe(true);
    expect(grid.getValue(1, 'name')).toBe('Typed');
    expect(grid.getValue(1, 'qty')).toBe(42);
  });
});

describe('setPresence', () => {
  it('outlines the cells people are on with their name and color', () => {
    make();
    grid.setPresence([
      { id: 'u1', name: 'Ann', color: 'rgb(255, 0, 0)', rowId: 1, colId: 'qty' },
      { id: 'u2', name: 'Bob', rowId: 1, colId: 'qty', editing: true },
    ]);
    const c = cell(0, 1);
    expect(c.classList.contains('gn-cell-presence')).toBe(true);
    expect(c.classList.contains('gn-cell-presence-editing')).toBe(true);
    expect(c.style.getPropertyValue('--gn-presence-color')).toBe('rgb(255, 0, 0)');
    expect(c.querySelector('.gn-presence-tag')!.textContent).toBe('Ann, Bob');
    expect(c.getAttribute('aria-description')).toBe('Bob editing · Ann here');
    expect(grid.getPresence()[1].color).toMatch(/^#/); // picked from the id
  });

  it('tints a row for someone on the row, and clears when they leave', () => {
    make();
    grid.setPresence([{ id: 'u1', name: 'Ann', rowId: 2 }]);
    expect(cell(1, 0).classList.contains('gn-cell-presence-row')).toBe(true);
    expect(cell(0, 0).classList.contains('gn-cell-presence-row')).toBe(false);
    grid.setPresence([]);
    expect(cell(1, 0).classList.contains('gn-cell-presence-row')).toBe(false);
    expect(grid.getPresence()).toEqual([]);
  });

  it('gives the same person the same color every time', () => {
    make();
    grid.setPresence([{ id: 'same', name: 'A' }]);
    const first = grid.getPresence()[0].color;
    grid.setPresence([{ id: 'same', name: 'A' }]);
    expect(grid.getPresence()[0].color).toBe(first);
  });
});
