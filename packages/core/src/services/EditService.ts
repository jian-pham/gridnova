import type {
  CellRange,
  CellValueChange,
  RowNode,
  CellError,
  ValidationError,
  ValidationMode,
  ValueSource,
} from '../types';
import type { Column } from '../model/ColumnModel';
import type { GridCore } from '../core/GridCore';
import type { AggregateSnapshot } from './ViewService';
import { usesColumnRange } from '../ui/conditional';
import type { CellChange, HistoryEntry } from '../model/History';
import type { RowPlace } from '../model/RowModel';
import { isBlank, isSame } from '../utils/value';
import { fillValues } from '../model/fill';
import { checkRules } from '../editing/rules';
import { AsyncValidation } from './AsyncValidation';

export interface CellUpdate<T> {
  node: RowNode<T>;
  col: Column<T>;
  value: unknown;
}

/** Writing values: validation, change tracking, undo / redo. */
export class EditService<T> {
  /** Columns' `asyncValidator` checks. */
  readonly async: AsyncValidation<T>;

  /** The errors the user was taken to, which are gone through one after the other. */
  private toSettle: readonly CellError[] = [];

  constructor(private readonly g: GridCore<T>) {
    this.async = new AsyncValidation(g);
  }

  /**
   * Checks one value against the column's `required`, `rules` and `validator`, in that
   * order. Returns the first failure's message.
   */
  validateValue(row: T, col: Column<T>, value: unknown): string | null {
    // rules apply to what a typed formula gives
    if (col.isFormulaText(value)) value = col.evaluate(value.slice(1), row);
    const blank = isBlank(value);
    if (col.def.required && blank) {
      return this.g.text('required', { column: col.header });
    }
    // a blank is `required`'s business: an optional empty cell passes every rule
    if (!blank && col.def.rules?.length) {
      const message = checkRules(this.g, col, row, value);
      if (message) return message;
    }
    if (col.def.validator) {
      const out = col.def.validator(value, row);
      if (typeof out === 'string' && out) return out;
    }
    return null;
  }

  /**
   * Checks a whole row (from the grid or from your own form): every column rule, then
   * `rowValidator`. Returns messages keyed by column id; empty when valid.
   */
  validateRow(row: T): Record<string, string> {
    const errors: Record<string, string> = {};
    for (const col of this.g.columns.all) {
      const { required, rules, validator } = col.def;
      if (!col.isData || !(required || rules?.length || validator)) continue;
      const message = this.validateValue(row, col, col.getValue(row));
      if (message) errors[col.colId] = message;
    }
    const extra = this.g.opts.rowValidator?.(row);
    if (extra) for (const [k, v] of Object.entries(extra)) if (v) errors[k] ??= v;
    return errors;
  }

  /**
   * Fill handle: writes the values of `source` into `target`, the cells right next to it
   * (below, above, right or left), continuing series (see `fillValues`). One undo step.
   * Group rows, non-data columns and read-only cells are skipped.
   * Typed formulas are repeated with their relative references moved, as in Excel.
   * `copy` repeats the source without series (Ctrl+D, Ctrl+R).
   * Returns the changes, or null when a `beforeFill` handler cancelled.
   */
  fill(source: CellRange, target: CellRange, invert = false, copy = false): CellChange[] | null {
    const { g } = this;
    const ask = { source: { ...source }, target: { ...target }, invert };
    if (!g.events.ask('beforeFill', ask)) return null;
    const rows = g.display.rows;
    const cols = g.columns.displayed;
    const vertical = target.startCol === source.startCol && target.endCol === source.endCol;
    const backwards = vertical ? target.endRow < source.startRow : target.endCol < source.startCol;
    // indexes from..to, nearest the source first when `outward`
    const span = (from: number, to: number, outward: boolean) => {
      const out: number[] = [];
      for (let i = from; i <= to; i++) out.push(i);
      return outward && backwards ? out.reverse() : out;
    };
    const dataRows = (from: number, to: number, outward = false) =>
      span(from, to, outward).filter((r) => rows[r] && !rows[r].group);
    const dataCols = (from: number, to: number, outward = false) =>
      span(from, to, outward).filter((c) => cols[c]?.isData);
    const items: CellUpdate<T>[] = [];
    const put = (r: number, c: number, value: unknown) => {
      const node = rows[r];
      const col = cols[c];
      if (g.isEditable(node, col, r)) items.push({ node, col, value });
    };
    /**
     * One line of the fill (a column going down or up, a row going right or left): a series
     * from its values, or, when a cell holds a typed formula (or `copy`), the source repeated
     * with each formula's relative references moved to the cell it lands in.
     */
    const line = (src: Array<[number, number]>, dst: Array<[number, number]>) => {
      const formulas = src.map(([r, c]) => {
        const raw = cols[c].getRaw(rows[r].data);
        return cols[c].isFormulaText(raw) ? raw : null;
      });
      if (!copy && !formulas.some((f) => f !== null)) {
        const values = fillValues(
          src.map(([r, c]) => cols[c].getValue(rows[r].data)),
          dst.length,
          backwards,
          ask.invert,
        );
        dst.forEach(([r, c], i) => put(r, c, values[i]));
        return;
      }
      const n = src.length;
      dst.forEach(([r, c], i) => {
        // walking away from the source: forwards from its start, backwards from its end
        const k = backwards ? (((n - 1 - i) % n) + n) % n : i % n;
        const [sr, sc] = src[k];
        const formula = formulas[k];
        put(
          r,
          c,
          formula !== null && cols[c].def.formulas
            ? g.columns.moveFormula(
                formula,
                g.columns.sheetPlace(cols[sc], rows[sr].data),
                g.columns.sheetPlace(cols[c], rows[r].data),
              )
            : cols[sc].getValue(rows[sr].data),
        );
      });
    };
    if (vertical) {
      const src = dataRows(source.startRow, source.endRow);
      const dst = dataRows(target.startRow, target.endRow, true);
      for (const c of dataCols(source.startCol, source.endCol)) {
        line(
          src.map((r) => [r, c]),
          dst.map((r) => [r, c]),
        );
      }
    } else {
      const src = dataCols(source.startCol, source.endCol);
      const dst = dataCols(target.startCol, target.endCol, true);
      for (const r of dataRows(source.startRow, source.endRow)) {
        line(
          src.map((c) => [r, c]),
          dst.map((c) => [r, c]),
        );
      }
    }
    const changes = this.apply(items, 'fill');
    // locked cells of a protected sheet were left as they were: say so
    const locked = g.protection.firstBlocked(target);
    if (locked) g.protection.refuse('fill', locked.node, locked.col);
    g.events.emit('fill', { source, target, changes: toEventChanges(changes) });
    return changes;
  }

  /**
   * Excel's Fill Down (Ctrl+D) and Fill Right (Ctrl+R): copies the first row (column) of the
   * selected range into the rest of it, or with one row (column) selected the cells above it
   * (left of it). Typed formulas move their relative references. False when there is nothing
   * to copy.
   */
  fillAlong(direction: 'down' | 'right'): boolean {
    const r = this.g.selection.range;
    if (!r) return false;
    const down = direction === 'down';
    const first = down ? r.startRow : r.startCol;
    const last = down ? r.endRow : r.endCol;
    let src: CellRange;
    let dst: CellRange;
    if (first === last) {
      if (first === 0) return false;
      src = down
        ? { ...r, startRow: first - 1, endRow: first - 1 }
        : { ...r, startCol: first - 1, endCol: first - 1 };
      dst = r;
    } else {
      src = down ? { ...r, endRow: first } : { ...r, endCol: first };
      dst = down ? { ...r, startRow: first + 1 } : { ...r, startCol: first + 1 };
    }
    return this.fill(src, dst, false, true) !== null;
  }

  /**
   * Fill Series: the fill handle's work on the selected range, for the keyboard and the cell
   * menu. The range's leading rows (columns with `'right'`) that hold values are the source;
   * their series (numbers, dates, "Item 1", see `fillValues`) or formulas continue into the
   * rest of the range, as a drag of the handle over it would. Without a direction: down when
   * the range is at least as tall as it is wide. False when there is nothing to fill (one
   * cell, no values, or no empty rows after them).
   */
  fillSeries(direction?: 'down' | 'right'): boolean {
    const plan = this.seriesPlan(direction);
    return !!plan && this.fill(plan.src, plan.dst) !== null;
  }

  /** True when `fillSeries` has something to fill. */
  canFillSeries(direction?: 'down' | 'right'): boolean {
    return !!this.seriesPlan(direction);
  }

  private seriesPlan(direction?: 'down' | 'right'): { src: CellRange; dst: CellRange } | null {
    const { g } = this;
    const r = g.selection.range;
    if (!r) return null;
    const down = direction
      ? direction === 'down'
      : r.endRow - r.startRow >= r.endCol - r.startCol && r.endRow > r.startRow;
    const first = down ? r.startRow : r.startCol;
    const last = down ? r.endRow : r.endCol;
    if (first === last) return null;
    const rows = g.display.rows;
    const cols = g.columns.displayed;
    const filled = (ri: number, ci: number) => {
      const node = rows[ri];
      const col = cols[ci];
      if (!node || node.group || !col?.isData) return null; // neither filled nor empty
      const v = col.getStored(node.data);
      return v !== null && v !== undefined && v !== '';
    };
    // the leading lines that hold a value; the first empty line ends the source
    let end = first - 1;
    for (let i = first; i <= last; i++) {
      let any = false;
      let counts = false;
      const [from, to] = down ? [r.startCol, r.endCol] : [r.startRow, r.endRow];
      for (let j = from; j <= to && !any; j++) {
        const f = down ? filled(i, j) : filled(j, i);
        if (f !== null) counts = true;
        if (f) any = true;
      }
      if (counts && !any) break;
      end = i;
    }
    if (end < first || end >= last) return null;
    return down
      ? { src: { ...r, endRow: end }, dst: { ...r, startRow: end + 1 } }
      : { src: { ...r, endCol: end }, dst: { ...r, startCol: end + 1 } };
  }

  /**
   * Sets values as one undo step and redraws. A `beforeCellValueChange` handler sees the
   * changes first and may alter or drop them, or cancel them all.
   * `rowChecked`: the values were already checked together as one row (full-row editing), so
   * they are not screened one by one against the old row, and are marked once all are in.
   */
  apply(items: CellUpdate<T>[], source: ValueSource, rowChecked = false): CellChange[] {
    const { g } = this;
    let pending: CellValueChange<T>[] = [];
    for (const { node, col, value } of items) {
      // a typed formula is kept as its text, so undo puts the formula back, not its result
      const oldValue = col.getStored(node.data);
      if (!isSame(oldValue, value))
        pending.push({ node, colId: col.colId, oldValue, newValue: value });
    }
    if (pending.length && g.events.has('beforeCellValueChange')) {
      const ask = { changes: pending, source };
      if (!g.events.ask('beforeCellValueChange', ask)) pending = [];
      else pending = ask.changes.filter((c) => !isSame(c.oldValue, c.newValue));
    }
    if (!rowChecked) pending = this.screen(pending, source);
    if (!pending.length) {
      g.renderer.invalidateRows(items.map((x) => x.node));
      return [];
    }
    const changes: CellChange[] = [];
    const snap = g.view.snapshotAggregates(pending.map((x) => x.node));
    for (const { node, colId, oldValue, newValue } of pending) {
      const col = g.dataColumn(colId);
      if (!col) continue;
      g.rows.setValue(node, col, newValue);
      if (!rowChecked) this.markError(node, col, newValue);
      changes.push({ node, colId, oldValue, newValue });
    }
    if (rowChecked)
      for (const c of changes)
        this.markError(c.node as RowNode<T>, g.dataColumn(c.colId)!, c.newValue);
    this.recheck(changes);
    g.history.push({ kind: 'cells', changes });
    this.afterChange(changes, source, snap);
    return changes;
  }

  /** The column's `validationMode`, else the grid's; undefined when neither is set. */
  modeOf(col: Column<T>): ValidationMode | undefined {
    return col.def.validationMode ?? this.g.opts.validationMode;
  }

  /**
   * Checks values about to be written, as `validationMode` says: drops the ones a blocking
   * column rejects and reports the ones a highlighting column will mark. Without a mode
   * nothing is reported, as before modes existed.
   */
  private screen(pending: CellValueChange<T>[], source: ValueSource): CellValueChange<T>[] {
    const { g } = this;
    const kept: CellValueChange<T>[] = [];
    for (const change of pending) {
      const col = g.dataColumn(change.colId);
      const mode = col && this.modeOf(col);
      const message = mode && this.validateValue(change.node.data, col, change.newValue);
      if (message) {
        const rejected = mode === 'blocking';
        g.events.emit('validationError', {
          node: change.node,
          colId: change.colId,
          message,
          value: change.newValue,
          rejected,
        });
        if (rejected) continue;
      }
      kept.push(change);
    }
    // a write from code is not something the user did
    if (kept.length < pending.length && source !== 'api') g.frame.refused();
    return kept;
  }

  /**
   * Marks or unmarks a cell after its value or its row changed, and starts its
   * `asyncValidator` when the other checks pass (`fresh`: ask again for the same value).
   */
  private markError(node: RowNode<T>, col: Column<T>, value: unknown, fresh = false): void {
    const err = this.validateValue(node.data, col, value);
    if (err) (node.errors ??= {})[col.colId] = err;
    else if (node.errors) delete node.errors[col.colId];
    if (err) this.async.cancel(node, col.colId);
    else this.async.check(node, col, fresh);
  }

  /**
   * After cells changed, checks again what their rows' validity depends on: the columns
   * that depend on a changed one, or the whole row with `validateRowOnEdit`.
   */
  private recheck(changes: CellChange[]): void {
    const changed = new Map<RowNode<T>, Set<string>>();
    for (const c of changes) {
      const node = c.node as RowNode<T>;
      let ids = changed.get(node);
      if (!ids) changed.set(node, (ids = new Set()));
      ids.add(c.colId);
    }
    const wholeRow = !!this.g.opts.validateRowOnEdit;
    const columns = this.g.columns.all.filter((col) => col.isData);
    for (const [node, ids] of changed) {
      // what was said about the row as a whole was about its old values
      if (node.errors) delete node.errors._row;
      if (wholeRow) {
        const errors = this.validateRow(node.data);
        node.errors = Object.keys(errors).length ? errors : undefined;
        for (const col of columns) {
          if (!col.def.asyncValidator) continue;
          if (errors[col.colId]) this.async.cancel(node, col.colId);
          else this.async.check(node, col, !ids.has(col.colId) && dependsOnAny(col, ids));
        }
        continue;
      }
      for (const col of columns) {
        if (!ids.has(col.colId) && dependsOnAny(col, ids)) {
          this.markError(node, col, col.getValue(node.data), true);
        }
      }
    }
  }

  private afterChange(
    changes: CellChange[],
    source: ValueSource,
    snap: AggregateSnapshot<T> | null,
  ): void {
    const { g } = this;
    // parent totals depend on every row below them: move them along the ancestors, or
    // work the view out again when rows may move; formulas that read cells by address
    // (`B3`) may change in any row
    const sheet = g.columns.formulas.usesCells;
    let parents: RowNode<T>[] = [];
    if (sheet) g.view.compute();
    else if (g.rows.parentTotals) {
      const moved = g.view.updateParentTotals(snap);
      if (moved) parents = moved;
      else g.view.compute();
    } else g.view.updateAggregates(snap);
    const touched = [...changes.map((c) => c.node as RowNode<T>), ...parents];
    if (sheet) g.view.forgetText();
    else g.view.forgetText(touched);
    // data bars and color scales of a column depend on all its values: redraw every row
    if (sheet || changes.some((c) => usesColumnRange(g.dataColumn(c.colId))))
      g.renderer.invalidate();
    else g.renderer.invalidateRows(touched);
    const list = toEventChanges<T>(changes, source === 'undo');
    for (const c of list) g.events.emit('cellValueChanged', { ...c, source });
    g.events.emit('cellValuesChanged', { changes: list, source });
    this.emitHistory();
  }

  emitHistory(): void {
    const h = this.g.history;
    this.g.events.emit('historyChanged', { canUndo: h.canUndo, canRedo: h.canRedo });
  }

  /** Clears the values in the selected range. */
  clearRange(): void {
    const { g } = this;
    const r = g.selection.range;
    if (!r) return;
    const items: CellUpdate<T>[] = [];
    for (let i = r.startRow; i <= r.endRow; i++) {
      const node = g.display.rows[i];
      for (let c = r.startCol; c <= r.endCol; c++) {
        const col = g.columns.displayed[c];
        if (!node || !col || !g.isEditable(node, col, i)) continue;
        const empty = col.type === 'boolean' ? false : col.type === 'text' ? '' : null;
        items.push({ node, col, value: empty });
      }
    }
    this.apply(items, 'clear');
    const locked = g.protection.firstBlocked(r);
    if (locked) g.protection.refuse('clear', locked.node, locked.col);
  }

  /**
   * Checks `required`, `rules` and `validator` on every row that is not deleted, and marks
   * invalid cells. `asyncValidator` answers count when known; missing ones start, and
   * `async.settle()` waits for them.
   */
  validateAll(options: { onlyChanged?: boolean; focus?: boolean }): ValidationError[] {
    const { g } = this;
    g.editing.commitQuietly();
    const errors: ValidationError[] = [];
    const asyncColumns = g.columns.all.filter((c) => c.isData && c.def.asyncValidator);
    for (const node of g.rows.allNodes()) {
      node.errors = undefined;
      if (node.state === 'deleted') continue;
      if (options.onlyChanged && node.state === 'normal') continue;
      const rowErrors = this.validateRow(node.data);
      // a cell that passes the other checks counts its async answer, or starts asking
      for (const col of asyncColumns) {
        if (rowErrors[col.colId]) {
          this.async.cancel(node, col.colId);
          continue;
        }
        const known = this.async.known(node, col);
        if (known) rowErrors[col.colId] = known;
        else if (known === undefined) this.async.check(node, col);
      }
      for (const [colId, message] of Object.entries(rowErrors)) {
        (node.errors ??= {})[colId] = message;
        errors.push({ rowId: node.id, rowIndex: g.pipeline.rows.indexOf(node), colId, message });
      }
    }
    g.renderer.invalidate();
    this.toSettle = options.focus === false ? [] : errors;
    if (this.toSettle.length) g.frame.refused();
    this.revealError(this.toSettle);
    return errors;
  }

  /**
   * Marks the cells that a server refused with its messages, until they are edited or checked
   * again. An error without a column is on the row as a whole. Whether the focus went to one.
   */
  showErrors(errors: readonly CellError[], focus = true): boolean {
    const { g } = this;
    for (const e of errors) {
      const node = g.rows.get(String(e.rowId));
      if (node) (node.errors ??= {})[e.colId ?? '_row'] = e.message;
    }
    g.renderer.invalidate();
    this.toSettle = focus ? errors : [];
    if (this.toSettle.length) g.frame.refused();
    return this.revealError(this.toSettle);
  }

  /**
   * After the user edited a cell: when that settled an error they were taken to, goes on to
   * the first one left. False when it did not, so the focus moves as after any edit.
   */
  nextError(node: RowNode<T>, colId: string): boolean {
    const { g } = this;
    const left = this.toSettle.filter(
      (e) => g.rows.get(String(e.rowId))?.errors?.[e.colId ?? '_row'],
    );
    const settled = this.toSettle.some(
      (e) =>
        String(e.rowId) === node.id &&
        (e.colId === undefined || e.colId === colId) &&
        !left.includes(e),
    );
    this.toSettle = left;
    return settled && this.revealError(left);
  }

  /**
   * Takes the focus to the first error whose row is displayed, on another page too, and says
   * why there. An error of the row as a whole, or of a hidden column, shows on the first cell.
   */
  private revealError(errors: readonly CellError[]): boolean {
    const { g } = this;
    for (const e of errors) {
      const node = g.rows.get(String(e.rowId));
      const rowIndex = node ? g.view.reveal(node) : -1;
      if (rowIndex < 0) continue;
      const at = g.columns.displayed.findIndex((c) => c.colId === e.colId);
      const colIndex = at < 0 ? g.firstDataCol() : at;
      g.select.setFocus({ rowIndex, colIndex }, false);
      g.tooltip.showErrorAt(rowIndex, colIndex, at < 0 ? e.message : undefined);
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------ undo / redo

  undo(): void {
    this.g.editing.commitQuietly();
    const e = this.g.history.popUndo();
    if (e) this.replay(e, true);
  }

  redo(): void {
    this.g.editing.commitQuietly();
    const e = this.g.history.popRedo();
    if (e) this.replay(e, false);
  }

  /** Takes the focus to a cell named by ids, as undo does for values. */
  private focusCell(cell: { rowId: string; colId: string } | undefined): void {
    const { g } = this;
    const node = cell && g.rows.get(cell.rowId);
    if (!node) return;
    const ri = g.view.reveal(node);
    const ci = g.columns.displayed.findIndex((c) => c.colId === cell.colId);
    if (ri >= 0 && ci >= 0) g.select.setFocus({ rowIndex: ri, colIndex: ci }, false);
  }

  private replay(entry: HistoryEntry, undo: boolean): void {
    const { g } = this;
    if (entry.kind === 'batch') {
      const list = undo ? [...entry.entries].reverse() : entry.entries;
      for (const e of list) this.replay(e, undo);
      return;
    }
    if (entry.kind === 'sheet') {
      if (undo) entry.undo();
      else entry.redo();
      this.emitHistory();
      return;
    }
    if (entry.kind === 'view') {
      g.query.set(undo ? entry.before : entry.after);
      this.emitHistory();
      return;
    }
    if (entry.kind === 'notes' || entry.kind === 'formats') {
      if (entry.kind === 'notes') g.notes.replay(entry.changes, undo);
      else g.formats.replay(entry.changes, undo);
      this.focusCell(entry.changes[0]);
      this.emitHistory();
      return;
    }
    if (entry.kind === 'cells') {
      const snap = g.view.snapshotAggregates(entry.changes.map((c) => c.node as RowNode<T>));
      for (const c of entry.changes) {
        const col = g.columns.get(c.colId);
        if (!col) continue;
        const value = undo ? c.oldValue : c.newValue;
        g.rows.setValue(c.node as RowNode<T>, col, value);
        this.markError(c.node as RowNode<T>, col, value);
      }
      this.recheck(entry.changes);
      this.afterChange(entry.changes, undo ? 'undo' : 'redo', snap);
      const first = entry.changes[0];
      const ri = g.view.reveal(first.node as RowNode<T>);
      const ci = g.columns.displayed.findIndex((c) => c.colId === first.colId);
      if (ri >= 0 && ci >= 0) g.select.setFocus({ rowIndex: ri, colIndex: ci }, false);
      return;
    }
    if (entry.kind === 'move') {
      g.rows.place((undo ? entry.from : entry.to) as RowPlace<T>[]);
      g.renderer.refresh();
      const first = entry.from[0]?.node as RowNode<T> | undefined;
      const ri = first ? g.view.reveal(first) : -1;
      if (ri >= 0)
        g.select.setFocus(
          { rowIndex: ri, colIndex: g.selection.focus?.colIndex ?? g.firstDataCol() },
          false,
        );
      this.emitHistory();
      return;
    }
    if (entry.kind === 'add') {
      if (undo) g.rows.remove(entry.entries.map((x) => x.node as RowNode<T>));
      else g.rows.restore(entry.entries as Array<{ node: RowNode<T>; index: number }>);
    } else if (undo) {
      g.rows.unmarkDeleted(entry.marked as RowNode<T>[]);
      g.rows.restore(entry.removed as Array<{ node: RowNode<T>; index: number }>);
    } else {
      const again = g.rows.markDeleted([
        ...entry.marked,
        ...entry.removed.map((r) => r.node),
      ] as RowNode<T>[]);
      entry.marked = again.marked;
      entry.removed = again.removed;
    }
    g.renderer.refresh();
    this.emitHistory();
  }
}

/** Whether a change to any of `colIds` can make `col` valid or invalid. */
function dependsOnAny<T>(col: Column<T>, colIds: Set<string>): boolean {
  for (const id of colIds) if (dependsOn(col, id)) return true;
  return false;
}

/** Whether a change to `colId` can make `col` valid or invalid. */
function dependsOn<T>(col: Column<T>, colId: string): boolean {
  const { dependsOn: ids, rules } = col.def;
  if (ids?.includes(colId)) return true;
  return !!rules?.some((r) => r.type === 'compare' && r.column === colId);
}

/** History changes as event payloads; `swap` turns them around for undo. */
export function toEventChanges<T>(changes: CellChange[], swap = false): CellValueChange<T>[] {
  return changes.map((c) => ({
    node: c.node as RowNode<T>,
    colId: c.colId,
    oldValue: swap ? c.newValue : c.oldValue,
    newValue: swap ? c.oldValue : c.newValue,
  }));
}
