import { afterEach, describe, expect, it } from 'vitest';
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
    columns: [{ field: 'name' }, { field: 'qty', type: 'number' }],
    rowData: [
      { id: 1, name: 'Ann', qty: 3 },
      { id: 2, name: 'Bob', qty: 1 },
      { id: 3, name: 'Cy', qty: 2 },
    ],
    getRowId: (r) => r.id,
    ...options,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const cellOf = (r: number, colId: string) => {
  const c = grid.getColumns().findIndex((x) => x.colId === colId);
  return host.querySelector<HTMLElement>(
    `.gn-body .gn-row[data-r="${r}"] .gn-cell[data-c="${c}"]`,
  )!;
};
const key = (k: string, init: KeyboardEventInit = {}) =>
  grid.elements.scroller.dispatchEvent(
    new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }),
  );
const rightClick = (target: HTMLElement) =>
  target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
const item = (id: string) => host.querySelector<HTMLElement>(`.gn-menu-item[data-id="${id}"]`);

describe('cell formats', () => {
  it('starts with cellFormats and draws them', () => {
    grid = make({
      cellFormats: [
        { rowId: 2, colId: 'name', format: { bold: true, color: '#dc2626', align: 'center' } },
      ],
    });
    const cell = cellOf(1, 'name');
    expect(cell.style.fontWeight).toBe('700');
    expect(cell.style.color).toBe('rgb(220, 38, 38)');
    expect(cell.classList.contains('gn-align-center')).toBe(true);
    expect(cell.classList.contains('gn-cell-formatted')).toBe(true);
    expect(cellOf(0, 'name').classList.contains('gn-cell-formatted')).toBe(false);
    expect(grid.getCellFormats()).toEqual([
      { rowId: '2', colId: 'name', format: { bold: true, color: '#dc2626', align: 'center' } },
    ]);
  });

  it('picks a readable text color on a fill without one', () => {
    grid = make({
      cellFormats: [
        { rowId: 1, colId: 'name', format: { background: '#fef9c3' } },
        { rowId: 2, colId: 'name', format: { background: '#1e3a8a' } },
        { rowId: 3, colId: 'name', format: { background: '#fef9c3', color: '#dc2626' } },
        { rowId: 1, colId: 'qty', format: { background: 'rgba(255, 0, 0, 0.1)' } },
      ],
    });
    expect(cellOf(0, 'name').style.color).toBe('rgb(17, 17, 17)');
    expect(cellOf(1, 'name').style.color).toBe('rgb(255, 255, 255)');
    expect(cellOf(2, 'name').style.color).toBe('rgb(220, 38, 38)');
    // the theme's background shows through: its text color stays
    expect(cellOf(0, 'qty').style.color).toBe('');
  });

  it('patches formats: a value sets, null removes, a missing key keeps', () => {
    grid = make();
    grid.setCellFormat([{ rowId: 1, colId: 'qty' }], { bold: true, background: '#fef9c3' });
    grid.setCellFormat([{ rowId: 1, colId: 'qty' }], { italic: true, bold: null });
    expect(grid.getCellFormat(1, 'qty')).toEqual({ italic: true, background: '#fef9c3' });
    grid.setCellFormat([{ rowId: 1, colId: 'qty' }], null);
    expect(grid.getCellFormat(1, 'qty')).toBeNull();
    expect(cellOf(0, 'qty').style.backgroundColor).toBe('');
  });

  it('formats a range of display positions, skipping non-data columns', () => {
    grid = make({ rowNumbers: true });
    grid.setCellFormat({ startRow: 0, endRow: 1, startCol: 0, endCol: 2 }, { underline: true });
    expect(grid.getCellFormats().map((e) => `${e.rowId}:${e.colId}`)).toEqual([
      '1:name',
      '1:qty',
      '2:name',
      '2:qty',
    ]);
  });

  it('emits cellFormatChanged once per operation and undoes as one step', () => {
    grid = make();
    const seen: Array<{ n: number; source: string }> = [];
    grid.on('cellFormatChanged', (e) => seen.push({ n: e.changes.length, source: e.source }));
    grid.setCellFormat(
      [
        { rowId: 1, colId: 'name' },
        { rowId: 2, colId: 'name' },
      ],
      { bold: true },
    );
    expect(grid.hasChanges()).toBe(false);
    grid.undo();
    expect(grid.getCellFormats()).toEqual([]);
    grid.redo();
    expect(grid.getCellFormats()).toHaveLength(2);
    expect(seen).toEqual([
      { n: 2, source: 'api' },
      { n: 2, source: 'undo' },
      { n: 2, source: 'redo' },
    ]);
  });

  it('wins over conditional formats and column align; cellStyle still comes last', () => {
    grid = make({
      columns: [
        {
          field: 'name',
          align: 'right',
          conditionalFormats: [{ when: () => true, style: { color: 'blue', fontWeight: '400' } }],
          cellStyle: (p) => (p.row.id === 2 ? { color: 'green' } : undefined),
        },
        { field: 'qty', type: 'number' },
      ],
      cellFormats: [
        { rowId: 1, colId: 'name', format: { color: '#ff0000', bold: true, align: 'left' } },
        { rowId: 2, colId: 'name', format: { color: '#ff0000' } },
      ],
    });
    const a = cellOf(0, 'name');
    expect(a.style.color).toBe('rgb(255, 0, 0)');
    expect(a.style.fontWeight).toBe('700');
    expect(a.classList.contains('gn-align-left')).toBe(true);
    expect(a.classList.contains('gn-align-right')).toBe(false);
    expect(cellOf(1, 'name').style.color).toBe('green');
  });

  it('follows rows through sorting and keeps formats of reloaded rows', () => {
    grid = make({ cellFormats: [{ rowId: 1, colId: 'name', format: { italic: true } }] });
    grid.setSortModel([{ colId: 'qty', dir: 'asc' }]);
    expect(cellOf(2, 'name').style.fontStyle).toBe('italic');
    grid.setRowData([{ id: 1, name: 'Ann', qty: 3 }]);
    expect(grid.getCellFormat(1, 'name')).toEqual({ italic: true });
    grid.setRowData([{ id: 5, name: 'Eve', qty: 3 }]);
    expect(grid.getCellFormats()).toEqual([]);
  });

  it('ignores Ctrl+B unless userFormatting is on', () => {
    grid = make();
    grid.setFocusedCell(0, 'name');
    key('b', { ctrlKey: true });
    expect(grid.getCellFormat(1, 'name')).toBeNull();
  });

  it('toggles bold, italic and underline on the range with Ctrl+B / I / U', () => {
    grid = make({ userFormatting: true });
    grid.setSelectedRange({ startRow: 0, endRow: 1, startCol: 0, endCol: 0 });
    key('b', { ctrlKey: true });
    expect(grid.getCellFormat(1, 'name')).toEqual({ bold: true });
    expect(grid.getCellFormat(2, 'name')).toEqual({ bold: true });
    key('i', { ctrlKey: true });
    key('u', { metaKey: true });
    expect(grid.getCellFormat(2, 'name')).toEqual({ bold: true, italic: true, underline: true });
    key('b', { ctrlKey: true }); // the focused cell is bold: off for all
    expect(grid.getCellFormat(1, 'name')).toEqual({ italic: true, underline: true });
    grid.undo();
    expect(grid.getCellFormat(1, 'name')).toEqual({ bold: true, italic: true, underline: true });
  });

  it('formats from the cell menu: bold, colors, alignment, clear', () => {
    grid = make({ userFormatting: { fillColors: ['#abcdef'] } });
    rightClick(cellOf(0, 'qty'));
    expect(item('addNote')).toBeNull(); // notes are off
    item('bold')!.click();
    expect(grid.getCellFormat(1, 'qty')).toEqual({ bold: true });

    rightClick(cellOf(0, 'qty'));
    expect(item('bold')!.getAttribute('aria-checked')).toBe('true');
    item('fillColor')!.click();
    item('background:#abcdef')!.click();
    expect(grid.getCellFormat(1, 'qty')).toEqual({ bold: true, background: '#abcdef' });

    rightClick(cellOf(0, 'qty'));
    item('align')!.click();
    item('align:center')!.click();
    expect(cellOf(0, 'qty').classList.contains('gn-align-center')).toBe(true);

    rightClick(cellOf(0, 'qty'));
    item('clearFormats')!.click();
    expect(grid.getCellFormat(1, 'qty')).toBeNull();
    expect(cellOf(0, 'qty').classList.contains('gn-align-right')).toBe(true);
  });

  it('puts notes and formats in one menu with a separator', () => {
    grid = make({ notes: true, userFormatting: true });
    rightClick(cellOf(0, 'name'));
    const menu = host.querySelector('.gn-menu')!;
    expect(menu.querySelector('.gn-menu-separator')).not.toBeNull();
    expect(item('addNote')).not.toBeNull();
    expect(item('bold')).not.toBeNull();
  });
});
