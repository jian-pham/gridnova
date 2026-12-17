import type { CellRange, RowNode, SpreadsheetOptions } from '../types';
import type { GridCore } from '../core/GridCore';
import type { Column } from '../model/ColumnModel';
import { columnLetter, formatAddress, parseReference } from '../formula/a1';
import { toDateInputValue } from '../utils/value';
import { el } from './elements';

/** Spreadsheet options with every part filled in (`newColumn` stays optional). */
export type ResolvedSheetOptions = Required<Omit<SpreadsheetOptions, 'newColumn'>> &
  Pick<SpreadsheetOptions, 'newColumn'>;

/** `spreadsheet` with every part filled in, or null when spreadsheet mode is off. */
export function sheetOptions(
  value: boolean | SpreadsheetOptions | undefined,
):
  (Required<Omit<SpreadsheetOptions, 'newColumn'>> & Pick<SpreadsheetOptions, 'newColumn'>) | null {
  if (!value) return null;
  const o = value === true ? {} : value;
  return {
    columnLetters: o.columnLetters ?? true,
    rowNumbers: o.rowNumbers ?? true,
    nameBox: o.nameBox ?? true,
    formulaBar: o.formulaBar ?? true,
    cellMenu: o.cellMenu ?? true,
    newColumn: o.newColumn,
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
export class SheetBar<T> {
  readonly el: HTMLElement;
  private readonly nameBox: HTMLInputElement;
  private readonly fx: HTMLElement;
  private readonly input: HTMLInputElement;
  /** The cell the formula bar shows, kept so a commit goes to the cell it was opened for. */
  private target: { node: RowNode<T>; col: Column<T> } | null = null;

  constructor(private readonly g: GridCore<T>) {
    this.el = el('div', 'gn-sheet-bar');
    this.el.hidden = true;
    this.el.setAttribute('role', 'toolbar');
    this.nameBox = el('input', 'gn-sheet-name', this.el) as HTMLInputElement;
    this.nameBox.type = 'text';
    this.nameBox.spellcheck = false;
    this.nameBox.autocomplete = 'off';
    this.fx = el('span', 'gn-sheet-fx', this.el);
    this.fx.setAttribute('aria-hidden', 'true');
    this.input = el('input', 'gn-sheet-formula', this.el) as HTMLInputElement;
    this.input.type = 'text';
    this.input.spellcheck = false;
    this.input.autocomplete = 'off';

    this.nameBox.addEventListener('keydown', (e) => this.onNameKey(e));
    this.nameBox.addEventListener('focus', () => this.nameBox.select());
    this.nameBox.addEventListener('blur', () => this.sync());
    this.nameBox.addEventListener('input', () => this.markInvalid(false));
    this.input.addEventListener('keydown', (e) => this.onFormulaKey(e));
    this.input.addEventListener('blur', () => {
      // leaving the bar with changes keeps them, as a spreadsheet does
      if (this.dirty) this.commit();
    });
    this.input.addEventListener('input', () => {
      this.dirty = true;
    });

    // Ctrl+G (Go To) puts the keyboard in the name box
    g.registry.shortcuts.push({
      keys: ['Mod+G'],
      handler: () => {
        if (!this.enabled || this.nameBox.hidden) return false;
        this.focusNameBox();
        return true;
      },
    });

    const resync = () => this.sync();
    g.events.on('focusChanged', resync);
    g.events.on('rangeChanged', resync);
    g.events.on('cellValuesChanged', resync);
    g.events.on('rowDataChanged', resync);
  }

  private dirty = false;

  get options(): ResolvedSheetOptions | null {
    return this.g.pivot.active ? null : sheetOptions(this.g.opts.spreadsheet);
  }

  /** Whether the bar shows (name box or formula bar on). */
  get enabled(): boolean {
    const o = this.options;
    return !!o && (o.nameBox || o.formulaBar);
  }

  /** Draws the bar; called on every redraw of the grid. */
  render(): void {
    const { g } = this;
    const o = this.options;
    const on = this.enabled;
    this.el.hidden = !on;
    g.root.classList.toggle('gn-has-sheet-bar', on);
    if (!on || !o) return;
    this.el.setAttribute('aria-label', g.text('sheetBar'));
    this.nameBox.hidden = !o.nameBox;
    this.nameBox.setAttribute('aria-label', g.text('sheetNameBox'));
    this.nameBox.title = g.text('sheetNameBoxHint');
    this.fx.hidden = !o.formulaBar;
    this.fx.textContent = g.text('sheetFunctionMark');
    this.input.hidden = !o.formulaBar;
    this.input.setAttribute('aria-label', g.text('sheetFormulaBar'));
    this.sync();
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

  // ------------------------------------------------------------ bar

  /** The text of a cell for the formula bar: its formula, or its raw value. */
  rawText(node: RowNode<T>, col: Column<T>): string {
    if (col.computed) return `=${col.def.formula}`;
    const raw = col.getRaw(node.data);
    if (raw === null || raw === undefined) return '';
    if (raw instanceof Date) return toDateInputValue(raw);
    if (typeof raw === 'object') return JSON.stringify(raw);
    return String(raw);
  }

  /** Shows the active cell in the name box and formula bar. */
  sync(): void {
    if (!this.enabled) return;
    const { g } = this;
    const f = g.selection.focus;
    const node = f ? g.display.rows[f.rowIndex] : undefined;
    const col = f ? g.columns.displayed[f.colIndex] : undefined;
    const r = g.selection.range;
    if (document.activeElement !== this.nameBox) {
      this.markInvalid(false);
      let name = this.address(node, col) ?? '';
      if (r && (r.startRow !== r.endRow || r.startCol !== r.endCol)) {
        const a = this.address(g.display.rows[r.startRow], g.columns.displayed[r.startCol]);
        const b = this.address(g.display.rows[r.endRow], g.columns.displayed[r.endCol]);
        if (a && b) name = `${a}:${b}`;
      }
      this.nameBox.value = name;
    }
    if (document.activeElement === this.input && this.dirty) return;
    const cell = node && col && col.isData && this.rowIndex(node) >= 0 ? { node, col } : null;
    this.target = cell;
    this.dirty = false;
    this.input.value = cell ? this.rawText(cell.node, cell.col) : '';
    const editable =
      !!cell && f !== null && g.isEditable(cell.node, cell.col, f.rowIndex) && !cell.col.computed;
    this.input.readOnly = !editable;
    this.input.disabled = !cell;
    this.input.classList.toggle('gn-sheet-readonly', !!cell && !editable);
  }

  private markInvalid(on: boolean): void {
    this.nameBox.classList.toggle('gn-invalid', on);
    if (on) this.nameBox.setAttribute('aria-invalid', 'true');
    else this.nameBox.removeAttribute('aria-invalid');
  }

  private onNameKey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      if (this.goTo(this.nameBox.value)) {
        this.markInvalid(false);
        this.sync();
      } else this.markInvalid(true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      this.markInvalid(false);
      this.g.grid.focus({ preventScroll: true });
      this.sync();
    }
  }

  private onFormulaKey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      this.commit();
      this.g.grid.focus({ preventScroll: true });
      if (e.key === 'Tab') this.g.select.moveTab(e.shiftKey);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      this.dirty = false;
      this.g.grid.focus({ preventScroll: true });
      this.sync();
    }
  }

  /** Writes the formula bar's text into the cell it shows (one undo step). */
  commit(): boolean {
    const { g } = this;
    const cell = this.target;
    const wasDirty = this.dirty;
    this.dirty = false;
    if (!cell || !wasDirty || this.input.readOnly) return false;
    const text = this.input.value;
    const value = cell.col.parse(text, cell.node.data);
    const changes = g.edits.apply([{ node: cell.node, col: cell.col, value }], 'edit');
    this.sync();
    return changes.length > 0;
  }

  /** Puts the keyboard in the formula bar (F2 with `formulaBar` editing, or the API). */
  focusFormulaBar(): void {
    if (!this.enabled || this.input.hidden) return;
    this.input.focus();
    const end = this.input.value.length;
    this.input.setSelectionRange(end, end);
  }

  focusNameBox(): void {
    if (!this.enabled || this.nameBox.hidden) return;
    this.nameBox.focus();
  }
}
