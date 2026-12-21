import type { CellRange, RowNode, SpreadsheetOptions } from '../types';
import type { GridCore } from '../core/GridCore';
import type { Column } from '../model/ColumnModel';
import { columnLetter, formatAddress, parseReference } from '../formula/a1';

/** Spreadsheet options with every part filled in (`newColumn`, `newRow` stay optional). */
export type ResolvedSheetOptions = Required<Omit<SpreadsheetOptions, 'newColumn' | 'newRow'>> &
  Pick<SpreadsheetOptions, 'newColumn' | 'newRow'>;

/** `spreadsheet` with every part filled in, or null when spreadsheet mode is off. */
export function sheetOptions(
  value: boolean | SpreadsheetOptions | undefined,
): ResolvedSheetOptions | null {
  if (!value) return null;
  const o = value === true ? {} : value;
  return {
    columnLetters: o.columnLetters ?? true,
    rowNumbers: o.rowNumbers ?? true,
    nameBox: o.nameBox ?? true,
    formulaBar: o.formulaBar ?? true,
    cellMenu: o.cellMenu ?? true,
    newColumn: o.newColumn,
    newRow: o.newRow,
  };
}

/**
 * Spreadsheet mode (`spreadsheet: true`): column letters over the headers, sheet row numbers,
 * and a bar above the grid with a name box (the active cell's address; type `B12` or `A1:C4`
 * and Enter to go there) and a formula bar that shows and edits the raw value or formula of the
 * active cell.
 *
 * Addresses are the ones formulas use: columns lettered in definition order, rows numbered in
 * data order (see `ColumnModel.sheetColumns` / `sheetRows`).
 */
/**
 * Spreadsheet addresses: column letters, row numbers, `B12` of a cell and the cell of an
 * address. The name box and formula bar are the sheet module's (`gridnova/modules/sheet`).
 */
export class SheetBar<T> {
  constructor(private readonly g: GridCore<T>) {}

  get options(): ResolvedSheetOptions | null {
    return this.g.pivot.active ? null : sheetOptions(this.g.opts.spreadsheet);
  }

  /** Whether the bar shows (name box or formula bar on). */
  get enabled(): boolean {
    const o = this.options;
    return !!o && (o.nameBox || o.formulaBar);
  }

  // ------------------------------------------------------------ addresses

  /** Sheet column index of a column, or -1 (special and pivot columns have none). */
  colIndex(col: Column<T>): number {
    return this.g.columns.sheetColumns.indexOf(col);
  }

  /** Sheet row index of a row node, or -1. */
  rowIndex(node: RowNode<T> | undefined): number {
    if (!node || node.group || node.loading || node.pinned) return -1;
    return this.g.columns.sheetRows().index.get(node.data) ?? -1;
  }

  /** `B12` of a cell, or null when it has no address. */
  address(node: RowNode<T> | undefined, col: Column<T> | undefined): string | null {
    const r = this.rowIndex(node);
    const c = col ? this.colIndex(col) : -1;
    return r < 0 || c < 0 ? null : formatAddress(c, r);
  }

  /** Letter of a column in spreadsheet mode ('' for special columns). */
  letter(col: Column<T>): string {
    const c = this.colIndex(col);
    return c < 0 ? '' : columnLetter(c);
  }

  /** The node and column at an address, whether shown or not. */
  cellAt(address: string): { node: RowNode<T>; col: Column<T> } | null {
    const ref = parseReference(address);
    if (!ref) return null;
    const col = this.g.columns.sheetColumns[ref.from.col];
    const data = this.g.columns.sheetRows().rows[ref.from.row];
    if (!col || data === undefined) return null;
    const node = this.g.rows.allNodes().find((n) => n.data === data);
    return node ? { node, col } : null;
  }

  /**
   * Focuses the cell at an address (or selects a range `A1:C4`) and scrolls it into view.
   * False when the address is wrong or the cell is not shown (filtered out, hidden column,
   * collapsed group, another page).
   */
  goTo(address: string): boolean {
    const { g } = this;
    // a named range of this sheet (`names`) goes to its cells, as in Excel's name box
    const named = /^[\p{L}_][\p{L}\p{N}_.]*$/u.test(address.trim())
      ? g.columns.formulas.nameFormula(address.trim())
      : undefined;
    const ref = parseReference(named ?? address);
    if (!ref) return false;
    const { rows } = g.columns.sheetRows();
    const rowAt = (r: number) => {
      const data = rows[r];
      return data === undefined ? -1 : g.display.rows.findIndex((n) => n.data === data);
    };
    const colAt = (c: number) => {
      const col = g.columns.sheetColumns[c];
      return col ? g.columns.displayed.indexOf(col) : -1;
    };
    const r0 = rowAt(ref.from.row);
    const c0 = colAt(ref.from.col);
    const r1 = rowAt(ref.to.row);
    const c1 = colAt(ref.to.col);
    if (r0 < 0 || c0 < 0 || r1 < 0 || c1 < 0) return false;
    if (r0 === r1 && c0 === c1) {
      g.select.setFocused(r0, c0);
      return true;
    }
    const range: CellRange = {
      startRow: Math.min(r0, r1),
      endRow: Math.max(r0, r1),
      startCol: Math.min(c0, c1),
      endCol: Math.max(c0, c1),
    };
    g.selection.setRange(range, { rowIndex: r0, colIndex: c0 });
    g.selection.anchor = { rowIndex: r0, colIndex: c0 };
    g.select.afterChange();
    g.grid.focus({ preventScroll: true });
    return true;
  }

  /** Selects a whole column (a click on its letter). */
  selectColumn(colIndex: number, extend: boolean): void {
    const { g } = this;
    const rows = g.display.rows.length;
    if (!rows) return;
    const anchor = extend && g.selection.anchor ? g.selection.anchor.colIndex : colIndex;
    g.selection.setRange(
      {
        startRow: 0,
        endRow: rows - 1,
        startCol: Math.min(anchor, colIndex),
        endCol: Math.max(anchor, colIndex),
      },
      { rowIndex: 0, colIndex },
    );
    g.selection.anchor = { rowIndex: 0, colIndex: anchor };
    g.select.afterChange(false);
  }
}
