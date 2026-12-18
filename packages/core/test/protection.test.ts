import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildXlsx,
  createGrid,
  readXlsxSheet,
  type Grid,
  type GridOptions,
  type SheetProtection,
} from '../src';
import { hashPassword, legacyHash, matches } from '../src/services/ProtectionService';
import { zipParts } from './helpers/xlsxParts';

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
    editable: true,
    ...options,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
  vi.useRealTimers();
});

const cellOf = (r: number, colId: string) =>
  host.querySelector<HTMLElement>(
    `.gn-body .gn-row[data-r="${r}"] .gn-cell[data-col-id="${colId}"]`,
  )!;
const key = (k: string, init: KeyboardEventInit = {}) =>
  grid.elements.scroller.dispatchEvent(
    new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }),
  );
const rightClick = (target: HTMLElement) =>
  target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
const item = (id: string) => host.querySelector<HTMLElement>(`.gn-menu-item[data-id="${id}"]`);
const sortClick = (el: HTMLElement) => {
  el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
  document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
};
const header = (colId: string) =>
  host.querySelector<HTMLElement>(`.gn-header-leaf[data-col-id="${colId}"]`)!;
/** Unlocks the qty cells of the first two rows. */
const unlockQty = () =>
  grid.setCellFormat(
    [
      { rowId: 1, colId: 'qty' },
      { rowId: 2, colId: 'qty' },
    ],
    { locked: false },
  );

describe('sheet protection', () => {
  it('keeps only locked: false in a format (locked is the default)', () => {
    grid = make();
    grid.setCellFormat([{ rowId: 1, colId: 'qty' }], { locked: true, bold: true });
    expect(grid.getCellFormat(1, 'qty')).toEqual({ bold: true });
    grid.setCellFormat([{ rowId: 1, colId: 'qty' }], { locked: false });
    expect(grid.getCellFormat(1, 'qty')).toEqual({ bold: true, locked: false });
    grid.setCellFormat([{ rowId: 1, colId: 'qty' }], { locked: null });
    expect(grid.getCellFormat(1, 'qty')).toEqual({ bold: true });
  });

  it('changes nothing without the option, and locked cells refuse edits when protected', () => {
    grid = make();
    expect(grid.isSheetProtected()).toBe(false);
    expect(grid.startEditing(0, 0)).toBe(true);
    grid.stopEditing(true);
    unlockQty();
    const changed = vi.fn();
    grid.on('protectionChanged', changed);
    grid.protectSheet();
    expect(grid.isSheetProtected()).toBe(true);
    expect(changed).toHaveBeenCalledWith(expect.objectContaining({ protected: true }));
    expect(grid.startEditing(0, 0)).toBe(false); // name: locked
    expect(grid.startEditing(0, 1)).toBe(true); // qty of row 1: unlocked
    grid.stopEditing(true);
    expect(cellOf(0, 'name').classList.contains('gn-cell-editable')).toBe(false);
    expect(cellOf(0, 'qty').classList.contains('gn-cell-editable')).toBe(true);
    expect(cellOf(2, 'qty').classList.contains('gn-cell-editable')).toBe(false);
    // code is not stopped
    grid.setValue(1, 'name', 'Anna');
    expect(grid.getValue(1, 'name')).toBe('Anna');
    expect(grid.unprotectSheet()).toBe(true);
    expect(grid.startEditing(0, 0)).toBe(true);
    grid.stopEditing(true);
  });

  it('tells the user and the app when typing into a locked cell', () => {
    vi.useFakeTimers();
    grid = make({ protection: true });
    const blocked = vi.fn();
    grid.on('protectionBlocked', blocked);
    grid.setFocusedCell(0, 'name');
    key('x');
    expect(grid.isEditing).toBe(false);
    expect(blocked).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'edit', rowId: '1', colId: 'name' }),
    );
    vi.advanceTimersByTime(400);
    expect(host.querySelector('.gn-live')!.textContent).toBe(
      'The cell is protected. Unprotect the sheet to change it.',
    );
    blocked.mockClear();
    key('F2');
    expect(blocked).toHaveBeenCalledTimes(1);
    // Enter on a locked cell moves on quietly, as in Excel
    blocked.mockClear();
    key('Enter');
    expect(blocked).not.toHaveBeenCalled();
  });

  it('skips locked cells on paste, fill and Delete, and refuses a cut', () => {
    grid = make({ enableRangeSelection: true });
    unlockQty();
    grid.protectSheet();
    const blocked = vi.fn();
    grid.on('protectionBlocked', blocked);
    grid.setSelectedRange({ startRow: 0, endRow: 2, startCol: 0, endCol: 1 });
    grid.pasteText('x\t7\ny\t8\nz\t9');
    expect(grid.getRowData().map((r) => [r.name, r.qty])).toEqual([
      ['Ann', 7],
      ['Bob', 8],
      ['Cy', 2],
    ]);
    expect(blocked).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'paste' }));
    grid.setSelectedRange({ startRow: 0, endRow: 2, startCol: 1, endCol: 1 });
    expect(grid.fillDown()).toBe(true);
    expect(grid.getRowData().map((r) => r.qty)).toEqual([7, 7, 2]);
    expect(blocked).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'fill' }));
    grid.setSelectedRange({ startRow: 0, endRow: 2, startCol: 0, endCol: 1 });
    grid.clearRange();
    expect(grid.getRowData().map((r) => [r.name, r.qty])).toEqual([
      ['Ann', null],
      ['Bob', null],
      ['Cy', 2],
    ]);
    expect(blocked).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'clear' }));
    const copy = vi.fn();
    grid.on('copy', copy);
    grid.setSelectedRange({ startRow: 2, endRow: 2, startCol: 0, endCol: 1 });
    const cut = new Event('cut', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(cut, 'clipboardData', { value: { setData: vi.fn() } });
    grid.elements.scroller.focus();
    document.dispatchEvent(cut);
    expect(copy).not.toHaveBeenCalled();
    expect(blocked).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'cut' }));
    expect(grid.getRowData()[2]).toMatchObject({ name: 'Cy', qty: 2 });
  });

  it('starts a new undo list when protecting', () => {
    grid = make();
    grid.setValue(1, 'name', 'Anna');
    expect(grid.canUndo).toBe(true);
    grid.protectSheet();
    expect(grid.canUndo).toBe(false);
  });

  it('follows the allow flags: sort, filter, resize, hide, formats', () => {
    grid = make({ protection: true, userFormatting: true, filterRow: true });
    expect(header('name').classList.contains('gn-sortable')).toBe(false);
    expect(header('name').querySelector('.gn-resize')).toBeNull();
    expect(header('name').querySelector('.gn-filter-btn, .gn-header-menu-btn')).toBeDefined();
    expect(host.querySelector('.gn-filter-cell input')).toBeNull();
    sortClick(header('name'));
    expect(grid.getSortModel()).toEqual([]);
    // the cell menu has no format items
    grid.setFocusedCell(0, 'name');
    rightClick(cellOf(0, 'name'));
    expect(item('bold')).toBeNull();
    key('b', { ctrlKey: true });
    expect(grid.getCellFormat(1, 'name')).toBeNull();
    grid.setOptions({
      protection: {
        allowSort: true,
        allowFilter: true,
        allowFormatColumns: true,
        allowFormatCells: true,
      },
    });
    expect(grid.isSheetProtected()).toBe(true);
    expect(header('name').classList.contains('gn-sortable')).toBe(true);
    expect(header('name').querySelector('.gn-resize')).not.toBeNull();
    expect(host.querySelector('.gn-filter-cell input')).not.toBeNull();
    sortClick(header('name'));
    expect(grid.getSortModel()).toEqual([{ colId: 'name', dir: 'asc' }]);
    grid.setFocusedCell(0, 'name');
    key('b', { ctrlKey: true });
    expect(grid.getCellFormat(grid.getFocusedCell()!.rowId, 'name')).toEqual({ bold: true });
  });

  it('keeps the spreadsheet menus to what is allowed', () => {
    grid = make({ spreadsheet: true, protection: { allowInsertRows: true } });
    rightClick(cellOf(0, 'name'));
    expect(item('insertColumnLeft')).toBeNull();
    expect(item('deleteColumn')).toBeNull();
    expect(item('insertRowAbove')).not.toBeNull();
    expect(item('deleteRow')).toBeNull();
    expect(item('freezePanes')).not.toBeNull();
    grid.setSelectedRange({ startRow: 0, endRow: 1, startCol: 1, endCol: 2 });
    rightClick(cellOf(0, 'name'));
    expect(item('insertRowsAbove') ?? item('insertRowAbove')).not.toBeNull();
    expect(item('mergeCells')).toBeNull();
    // the row numbers: insert, but neither delete nor hide
    rightClick(host.querySelector<HTMLElement>('.gn-row[data-r="0"] .gn-cell-rownum')!);
    expect(item('insertRowAbove')).not.toBeNull();
    expect(item('hideRows')).toBeNull();
  });

  it('offers Locked in the format menu while unprotected, with the option given', () => {
    grid = make({ userFormatting: true });
    rightClick(cellOf(0, 'qty'));
    expect(item('locked')).toBeNull();
    grid.destroy();
    host.remove();
    grid = make({ userFormatting: true, protection: false });
    grid.setFocusedCell(0, 'qty');
    rightClick(cellOf(0, 'qty'));
    const locked = item('locked')!;
    expect(locked.getAttribute('aria-checked')).toBe('true');
    locked.click();
    expect(grid.getCellFormat(1, 'qty')).toEqual({ locked: false });
    grid.protectSheet();
    expect(grid.startEditing(0, 1)).toBe(true);
  });

  it('keeps a password as a hash and checks it', () => {
    grid = make();
    grid.protectSheet({ password: 'secret', allowSort: true });
    const p = grid.getSheetProtection()!;
    expect(p).not.toHaveProperty('password');
    expect(p.allowSort).toBe(true);
    expect(p.hash).toMatchObject({ algorithm: 'SHA-512', spinCount: 100000 });
    expect(JSON.stringify(grid.getOptions().protection)).not.toContain('secret');
    expect(grid.unprotectSheet('wrong')).toBe(false);
    expect(grid.isSheetProtected()).toBe(true);
    expect(grid.unprotectSheet('secret')).toBe(true);
    expect(grid.isSheetProtected()).toBe(false);
  });

  it('checks Excel hashes, SHA-512 and legacy', () => {
    const salt = new Uint8Array(16).map((_, i) => i);
    const h = hashPassword('pässword', salt);
    expect(matches(h, 'pässword')).toBe(true);
    expect(matches(h, 'password')).toBe(false);
    // Excel's old hash (openpyxl's and Apache POI's examples)
    expect(legacyHash('secret')).toBe('DAA7');
    expect(matches({ algorithm: 'legacy', value: 'DAA7' }, 'secret')).toBe(true);
    expect(matches({ algorithm: 'MD5', value: 'x' }, '')).toBe(false);
  });
});

describe('sheet protection in Excel files', () => {
  const protectedSheet = (protection: SheetProtection) =>
    buildXlsx({
      name: 'S',
      columns: [{ header: 'A' }, { header: 'B' }],
      rows: [
        ['x', 1],
        ['y', 2],
      ],
      cellFormats: [{ row: 0, col: 1, format: { locked: false } }],
      protection,
    });

  it('writes <sheetProtection> after the cells and unlocked styles', () => {
    const parts = zipParts(
      protectedSheet({
        allowSort: true,
        allowFormatColumns: true,
        hash: { algorithm: 'legacy', value: 'DAA7' },
      }),
    );
    const sheet = parts.get('xl/worksheets/sheet1.xml')!;
    expect(sheet).toContain(
      '</sheetData><sheetProtection password="DAA7" sheet="1" objects="1" scenarios="1" formatColumns="0" sort="0"/>',
    );
    const styles = parts.get('xl/styles.xml')!;
    expect(styles).toMatch(/applyProtection="1"><protection locked="0"\/><\/xf>/);
  });

  it('reads protection and unlocked cells back', async () => {
    const bytes = protectedSheet({
      allowFilter: true,
      allowNotes: true,
      hash: { algorithm: 'SHA-512', value: 'abc=', salt: 'c2FsdA==', spinCount: 10 },
    });
    const plain = await readXlsxSheet(bytes);
    expect(plain.protection).toBeUndefined();
    expect(plain.formats.some((f) => 'locked' in f.format)).toBe(false);
    const read = await readXlsxSheet(bytes, { protection: true });
    expect(read.protection).toEqual({
      allowFilter: true,
      allowNotes: true,
      hash: { algorithm: 'SHA-512', value: 'abc=', salt: 'c2FsdA==', spinCount: 10 },
    });
    expect(read.formats.filter((f) => 'locked' in f.format)).toEqual([
      { row: 1, col: 1, format: { locked: false } },
    ]);
  });

  it('round-trips through a grid: export, import with protection', async () => {
    grid = make({ protection: false });
    unlockQty();
    grid.protectSheet({ password: 'pw', allowSort: true });
    const bytes = grid.getExcelBytes({ includeCellFormats: false });
    const sheet = zipParts(bytes).get('xl/worksheets/sheet1.xml')!;
    expect(sheet).toMatch(
      /<sheetProtection algorithmName="SHA-512" hashValue="[^"]+" saltValue="[^"]+" spinCount="100000" sheet="1"/,
    );
    grid.destroy();
    host.remove();
    grid = make({ rowData: [] });
    await grid.importFile(new File([bytes as BlobPart], 'p.xlsx'), { protection: true });
    expect(grid.isSheetProtected()).toBe(true);
    expect(grid.getSheetProtection()!.allowSort).toBe(true);
    expect(grid.getCellFormats().map((f) => `${f.rowId}:${f.colId}`)).toHaveLength(2);
    expect(grid.startEditing(0, 1)).toBe(true);
    grid.stopEditing(true);
    expect(grid.startEditing(0, 0)).toBe(false);
    // the import is not refused or forgotten
    expect(grid.getRowData()).toHaveLength(3);
    expect(grid.unprotectSheet('nope')).toBe(false);
    expect(grid.unprotectSheet('pw')).toBe(true);
  });
});
