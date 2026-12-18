import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  a: string;
  b: string;
  c: string;
}

const fixture = (name: string) =>
  readFileSync(resolve(__dirname, 'fixtures/clipboard', `${name}.html`), 'utf8');

/** The text each app puts beside its HTML (as in clipboard-html.test.ts). */
const TEXT: Record<string, string> = {
  excel: 'Name\tAmount\tDate\r\nAnn\t1,234.50\t3/5/2024\r\nMerged\t\t12.5%\r\nBordered\t\tBig\r\n',
  libreoffice: 'Name\tAmount\tDate\nAnn\t1,234.50\t03/05/2024\nMerged\t\t12.5%\nBordered\t\tBig\n',
  'google-sheets':
    'Name\tAmount\tDate\r\nAnn\t1,234.50\t3/5/2024\r\nMerged\t\t12.5%\r\nBordered\t\tBig',
};
const EXCEL_TEXT = TEXT.excel;

let grid: Grid<Row>;
let host: HTMLElement;
afterEach(() => {
  grid?.destroy();
  host?.remove();
});

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [{ field: 'a' }, { field: 'b' }, { field: 'c' }],
    rowData: [1, 2, 3, 4, 5, 6].map((id) => ({ id, a: `a${id}`, b: `b${id}`, c: `c${id}` })),
    getRowId: (r) => r.id,
    editable: true,
    ...options,
  });
}

const areas = () => grid.getMergedCells().map((m) => ({ rowIds: m.rowIds, colIds: m.colIds }));
const at = (row: number, col = 0) =>
  grid.setSelectedRange({ startRow: row, endRow: row, startCol: col, endCol: col });

describe('pasted merged areas (106)', () => {
  it('leaves merges out by default, also with pasteFormats', () => {
    grid = make({ pasteFormats: true });
    at(0);
    grid.pasteText(EXCEL_TEXT, fixture('excel'));
    expect(grid.getMergedCells()).toEqual([]);
    expect(grid.getValue(3, 'a')).toBe('Merged');
  });

  it("merges the table's colspan with pasteMerges, one undo step with the values", () => {
    grid = make({ pasteMerges: true });
    at(1);
    grid.pasteText(EXCEL_TEXT, fixture('excel'));
    expect(areas()).toEqual([{ rowIds: ['4'], colIds: ['a', 'b'] }]);
    expect(grid.getValue(4, 'a')).toBe('Merged');
    // formats stay off: pasteMerges is its own option
    expect(grid.getCellFormats()).toEqual([]);
    grid.undo();
    expect(grid.getMergedCells()).toEqual([]);
    expect(grid.getValue(4, 'a')).toBe('a4');
    expect(grid.getValue(2, 'a')).toBe('a2');
    grid.redo();
    expect(areas()).toEqual([{ rowIds: ['4'], colIds: ['a', 'b'] }]);
    expect(grid.getValue(2, 'a')).toBe('Name');
  });

  it('reads LibreOffice and Google Sheets tables too', () => {
    for (const app of ['libreoffice', 'google-sheets']) {
      grid = make({ pasteMerges: true });
      at(0);
      grid.pasteText(TEXT[app], fixture(app));
      expect(areas(), app).toEqual([{ rowIds: ['3'], colIds: ['a', 'b'] }]);
      grid.destroy();
      host.remove();
    }
    grid = make();
  });

  it('merges rowspan and colspan, the cells pasted over losing their own areas', () => {
    grid = make({
      pasteMerges: true,
      mergeCells: [
        { rowId: 2, colId: 'b', rowSpan: 2, colSpan: 2 },
        { rowId: 6, colId: 'a', rowSpan: 1, colSpan: 2 },
      ],
    });
    at(0);
    grid.pasteText(
      'x\t\ty\tz\n\t\tw\n',
      '<table><tr><td rowspan="2" colspan="2">x</td><td>y</td><td>z</td></tr><tr><td>w</td></tr></table>',
    );
    // x over two rows and columns; y, z and w are single cells (z out of the grid's columns
    // was not pasted); the area at row 2 is gone, the one at row 6 stays
    expect(areas()).toEqual([
      { rowIds: ['6'], colIds: ['a', 'b'] },
      { rowIds: ['1', '2'], colIds: ['a', 'b'] },
    ]);
    expect(grid.getValue(1, 'a')).toBe('x');
    expect(grid.getValue(2, 'a')).toBe('');
    expect(grid.getValue(2, 'b')).toBe('');
    expect(grid.getValue(2, 'c')).toBe('w');
  });

  it('cuts an area at the last row of the grid', () => {
    grid = make({ pasteMerges: true });
    at(5);
    grid.pasteText(
      'x\t\n\t\n',
      '<table><tr><td rowspan="2" colspan="2">x</td></tr><tr></tr></table>',
    );
    expect(areas()).toEqual([{ rowIds: ['6'], colIds: ['a', 'b'] }]);
  });

  it('beforePaste gets the areas and can drop them; one value filling a range merges nothing', () => {
    grid = make({ pasteMerges: true });
    const off = grid.on('beforePaste', (e) => {
      expect(e.merges).toEqual([{ row: 2, col: 0, rowSpan: 1, colSpan: 2 }]);
      e.merges = null;
    });
    at(0);
    grid.pasteText(EXCEL_TEXT, fixture('excel'));
    expect(grid.getMergedCells()).toEqual([]);
    off();
    grid.setSelectedRange({ startRow: 0, endRow: 2, startCol: 0, endCol: 1 });
    grid.pasteText('x', '<table><tr><td colspan="2">x</td></tr></table>');
    expect(grid.getMergedCells()).toEqual([]);
  });

  it('merges nothing over read-only cells or when the HTML holds other text', () => {
    grid = make({ pasteMerges: true, editable: false });
    at(0);
    grid.pasteText(EXCEL_TEXT, fixture('excel'));
    expect(grid.getMergedCells()).toEqual([]);
    grid.destroy();
    host.remove();
    grid = make({ pasteMerges: true });
    at(0);
    grid.pasteText('x\ty', '<table><tr><td colspan="2">other</td></tr></table>');
    expect(grid.getMergedCells()).toEqual([]);
  });
});
