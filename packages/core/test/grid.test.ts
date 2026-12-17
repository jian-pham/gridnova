import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type Grid } from '../src';

interface Row {
  id: number;
  name: string;
  qty: number;
  done: boolean;
}

let host: HTMLElement;
let grid: Grid<Row>;

const rows = (): Row[] => [
  { id: 1, name: 'Ann', qty: 2, done: false },
  { id: 2, name: 'Bob', qty: 5, done: true },
  { id: 3, name: 'Cid', qty: 1, done: false },
];

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    columns: [
      { field: 'name', header: 'Name', required: true },
      { field: 'qty', header: 'Qty', type: 'number', aggregate: 'sum' },
      { field: 'done', header: 'Done', type: 'boolean' },
    ],
    rowData: rows(),
    getRowId: (r) => r.id,
    editable: true,
    rowNumbers: true,
    statusColumn: true,
  });
});

afterEach(() => {
  grid.destroy();
  host.remove();
});

const cellText = (r: number, c: number) =>
  host.querySelector<HTMLElement>(`.gn-body .gn-row[data-r="${r}"] .gn-cell[data-c="${c}"]`)
    ?.textContent;

describe('Grid', () => {
  it('renders header, rows and footer total', () => {
    expect([...host.querySelectorAll('.gn-header-leaf')].map((h) => h.textContent)).toEqual([
      '#',
      '',
      'Name*',
      'Qty',
      'Done',
    ]);
    expect(cellText(0, 2)).toBe('Ann');
    expect(host.querySelector('.gn-footer')?.textContent).toContain('8');
  });

  it('edits through the API with undo and redo', () => {
    grid.setValue(1, 'name', 'Anna');
    expect(cellText(0, 2)).toBe('Anna');
    expect(cellText(0, 1)).toBe('U');
    expect(grid.getSaveData()).toEqual([
      { id: 1, name: 'Anna', qty: 2, done: false, _status: 'U' },
    ]);
    grid.undo();
    expect(cellText(0, 2)).toBe('Ann');
    expect(grid.hasChanges()).toBe(false);
    grid.redo();
    expect(grid.getValue(1, 'name')).toBe('Anna');
  });

  it('pastes a block and fills a range from one value', () => {
    grid.setSelectedRange({ startRow: 0, startCol: 2, endRow: 0, endCol: 2 });
    grid.pasteText('X\t10\nY\t20\n');
    expect(grid.getRowData().map((r) => [r.name, r.qty])).toEqual([
      ['X', 10],
      ['Y', 20],
      ['Cid', 1],
    ]);
    grid.setSelectedRange({ startRow: 0, startCol: 3, endRow: 2, endCol: 3 });
    grid.pasteText('7');
    expect(grid.getRowData().map((r) => r.qty)).toEqual([7, 7, 7]);
    expect(host.querySelector('.gn-footer')?.textContent).toContain('21');
  });

  it('copies, cuts and pastes the whole range through the system clipboard', async () => {
    let board = '';
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (t: string) => void (board = t),
        readText: async () => board,
      },
    });
    const onCopy = vi.fn();
    grid.on('copy', onCopy);
    grid.setSelectedRange({ startRow: 0, startCol: 2, endRow: 1, endCol: 3 });
    expect(await grid.copySelection()).toBe('Ann\t2\nBob\t5');
    expect(board).toBe('Ann\t2\nBob\t5');
    expect(onCopy).toHaveBeenCalledWith(expect.objectContaining({ cut: false }));
    grid.setSelectedRange({ startRow: 2, startCol: 2, endRow: 2, endCol: 2 });
    await grid.pasteFromClipboard();
    expect(grid.getRowData().map((r) => r.name)).toEqual(['Ann', 'Bob', 'Ann']);
    grid.setSelectedRange({ startRow: 0, startCol: 2, endRow: 0, endCol: 2 });
    await grid.copySelection(true);
    expect(board).toBe('Ann');
    expect(grid.getValue(1, 'name')).not.toBe('Ann');
    // the browser refuses to read the clipboard: the grid's own last copy is pasted
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async () => undefined,
        readText: async () => Promise.reject(new Error('NotAllowedError')),
      },
    });
    grid.setSelectedRange({ startRow: 1, startCol: 2, endRow: 1, endCol: 2 });
    await grid.copySelection();
    grid.setSelectedRange({ startRow: 2, startCol: 2, endRow: 2, endCol: 2 });
    expect(await grid.pasteFromClipboard()).toBe(true);
    expect(grid.getRowData()[2].name).toBe('Bob');
    delete (navigator as { clipboard?: unknown }).clipboard;
  });

  it('adds and deletes rows with change tracking', () => {
    grid.addRows([{ id: 4, name: 'New', qty: 0, done: false }], { index: -1 });
    grid.deleteRows([2]);
    const changes = grid.getChanges();
    expect(changes.added.map((r) => r.id)).toEqual([4]);
    expect(changes.deleted.map((r) => r.id)).toEqual([2]);
    grid.undo();
    expect(grid.getChanges().deleted).toHaveLength(0);
    grid.commitChanges();
    expect(grid.hasChanges()).toBe(false);
    expect(grid.getRowData()).toHaveLength(4);
  });

  it('validates required cells', () => {
    grid.setValue(3, 'name', '');
    const errors = grid.validate({ focus: false });
    expect(errors).toEqual([expect.objectContaining({ rowId: '3', colId: 'name' })]);
  });

  it('sorts and filters', () => {
    grid.setSortModel([{ colId: 'qty', dir: 'desc' }]);
    expect(grid.getDisplayedRows().map((r) => r.id)).toEqual([2, 1, 3]);
    grid.setQuickFilter('ann');
    expect(grid.getDisplayedRows().map((r) => r.id)).toEqual([1]);
  });

  it('edits a cell with the keyboard', () => {
    grid.setFocusedCell(1, 'name');
    grid.elements.scroller.dispatchEvent(new KeyboardEvent('keydown', { key: 'Z', bubbles: true }));
    const input = host.querySelector<HTMLInputElement>('.gn-editor')!;
    expect(input.value).toBe('Z');
    input.value = 'Zed';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(grid.getValue(2, 'name')).toBe('Zed');
    expect(grid.getFocusedCell()?.rowIndex).toBe(2);
  });

  it('keeps the editor open on invalid input', () => {
    grid.startEditing(0, 2);
    const input = host.querySelector<HTMLInputElement>('.gn-editor')!;
    input.value = '';
    expect(grid.stopEditing()).toBe(false);
    expect(grid.isEditing).toBe(true);
    grid.stopEditing(true);
    expect(grid.getValue(1, 'name')).toBe('Ann');
  });

  it('exports CSV', () => {
    expect(grid.getCsv().split('\r\n')).toEqual([
      'Name,Qty,Done',
      'Ann,2,false',
      'Bob,5,true',
      'Cid,1,false',
    ]);
  });
});
