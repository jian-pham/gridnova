import type { CellRange, ColumnDef, FreezePanes, MergeArea, RowData, RowNode } from '../types';
import type { GridCore } from '../core/GridCore';
import type { Column, ColumnModel } from '../model/ColumnModel';
import type { CellChange, History } from '../model/History';
import { isValidName, rewriteReferences, type FormulaReference } from '../formula/formula';
import { sheetOptions } from '../ui/SheetBar';

/**
 * A merged area, kept by the ids of the rows and columns it covers (in display order when it
 * was made), so sorting, filtering and moving columns do not move it onto other cells. An
 * area given by `rowSpan` / `colSpan` only is read against the display once its first row
 * shows (`legacy`).
 */
export interface Merge {
  rows: string[];
  cols: string[];
  legacy?: { rowSpan: number; colSpan: number };
}

/** A merged area in display coordinates, clipped to the rows and the pinned side it lies in. */
export interface MergeBox {
  area: Merge;
  r0: number;
  r1: number;
  c0: number;
  c1: number;
}

/** What an undo of a sheet change puts back: columns, merged areas and names. */
interface SheetShape<T> {
  /** The leaf definitions in order, to tell whether the columns changed. */
  leaves: ColumnDef<T>[];
  columns: ColumnDef<T>[];
  /** What the user changed on each column: pin, visibility and width. */
  states: Map<string, ColumnLook<T>>;
  /** Column ids in the user's order (moved columns), specials included. */
  order: string[];
  merges: Merge[];
  names: Record<string, string> | undefined;
  /** Puts the workbook's names back. */
  workbook?: () => void;
}

/** A column's pin, visibility and width, kept through rebuilding the columns and undo. */
interface ColumnLook<T> {
  pinned: Column<T>['pinned'];
  hidden: boolean;
  width: number;
  baseWidth: number;
  flexLocked: boolean;
}

const lookOf = <T>(c: Column<T>): ColumnLook<T> => ({
  pinned: c.pinned,
  hidden: !!c.hidden,
  width: c.width,
  baseWidth: c.baseWidth,
  flexLocked: c.flexLocked,
});

type Rewrite = (ref: FormulaReference) => FormulaReference | '#REF!' | null;

/**
 * The spreadsheet features that change the sheet itself: named ranges and serial dates for
 * formulas, inserting and deleting columns and rows, merged cells and freeze panes. Changes
 * to the sheet are undo steps together with the formulas they rewrite.
 */
export class SheetService<T> {
  private merges: Merge[] = [];
  /** Bumped when the merged areas change, for the caches of the body. */
  mergeVersion = 0;
  private boxCache: {
    display: unknown;
    columns: unknown;
    version: number;
    boxes: MergeBox[];
  } | null = null;
  private frozen: Required<FreezePanes> = { rows: 0, columns: 0 };
  /** Columns pinned by `freezePanes`, unpinned again when it changes. */
  private frozenCols = new Set<string>();

  constructor(private readonly g: GridCore<T>) {}

  /** Applies the options on creation. */
  setup(): void {
    this.applyFormulaOptions();
    this.merges = toMerges(this.g.opts.mergeCells);
    this.mergeVersion++;
  }

  // ------------------------------------------------------------ formulas

  /** `dateSerials` and `names` into the formula engine. */
  applyFormulaOptions(): void {
    const { formulas } = this.g.columns;
    formulas.serialDates = !!this.g.opts.dateSerials;
    formulas.names.clear();
    for (const [name, formula] of Object.entries(this.g.opts.names ?? {})) {
      if (isValidName(name)) formulas.names.set(name.toUpperCase(), strip(formula));
    }
    this.g.columns.clearFormulaResults();
  }

  /**
   * Defines (or with null removes) a named range or constant. Throws for a name that is not
   * valid: it must start with a letter or `_` and must not read as a cell address.
   */
  defineName(name: string, formula: string | null): void {
    if (!isValidName(name)) throw new Error(`gridnova: "${name}" is not a valid name`);
    const names = { ...this.g.opts.names };
    for (const key of Object.keys(names))
      if (key.toUpperCase() === name.toUpperCase()) delete names[key];
    if (formula !== null) names[name] = formula;
    this.g.opts.names = names;
    this.applyFormulaOptions();
    this.redrawValues();
  }

  private redrawValues(): void {
    if (!this.g.started) return;
    this.g.view.forgetText();
    this.g.renderer.refresh();
  }

  // ------------------------------------------------------------ undo

  /**
   * Runs a change to the sheet as one undo step: what `run` pushes (added rows, rewritten
   * formulas) and the columns, merged areas and names before and after. `run` returns false
   * when nothing changed.
   */
  private step(run: () => boolean): boolean {
    const { g } = this;
    g.editing.commitQuietly();
    const before = this.shape();
    let done = false;
    g.history.batch(() => {
      done = run();
      if (!done) return;
      const after = this.shape();
      g.history.push({
        kind: 'sheet',
        undo: () => this.restore(before),
        redo: () => this.restore(after),
        rewrite: (fn) => {
          for (const shape of [before, after])
            for (const [key, text] of Object.entries(shape.names ?? {}))
              shape.names![key] = fn(String(text), { name: true });
        },
      });
    });
    if (done) g.edits.emitHistory();
    return done;
  }

  private shape(): SheetShape<T> {
    const { g } = this;
    return {
      leaves: leafDefs(g.opts.columns),
      columns: cloneTree(g.opts.columns),
      states: new Map(g.columns.all.map((c) => [c.colId, lookOf(c)])),
      order: g.columns.all.map((c) => c.colId),
      merges: this.merges.map(copyMerge),
      names: g.opts.names ? { ...g.opts.names } : undefined,
      workbook: g.columns.links?.saveNames?.(),
    };
  }

  private restore(shape: SheetShape<T>): void {
    const { g } = this;
    g.editing.commitQuietly();
    if (shape.names) g.opts.names = { ...shape.names };
    else delete g.opts.names;
    this.applyFormulaOptions();
    shape.workbook?.();
    const merged = JSON.stringify(this.merges) !== JSON.stringify(shape.merges);
    this.merges = shape.merges.map(copyMerge);
    if (!sameList(leafDefs(g.opts.columns), shape.leaves))
      this.rebuildColumns(cloneTree(shape.columns), shape.states, shape.order);
    if (merged) this.mergesChanged();
    this.redrawValues();
  }

  // ------------------------------------------------------------ inserting and deleting columns

  /**
   * Inserts a column to the left or right of another one (`colId`), as a sheet's Insert
   * Column does: the columns after it move one letter on, and formulas that point at them
   * follow. A merged area across the place takes the new column in. One undo step. Returns
   * the new column's id.
   */
  insertColumn(
    colId: string,
    side: 'left' | 'right' = 'right',
    def: Partial<ColumnDef<T>> = {},
  ): string | null {
    const { g } = this;
    const index = g.columns.sheetColumns.findIndex((c) => c.colId === colId);
    if (index < 0) return null;
    let id: string | null = null;
    this.step(() => {
      const at = side === 'left' ? index : index + 1;
      const leftId = g.columns.sheetColumns[at - 1]?.colId;
      const rightId = g.columns.sheetColumns[at]?.colId;
      const field = def.field ?? this.freeField();
      const made = sheetOptions(g.opts.spreadsheet)?.newColumn?.(field) ?? {};
      const column: ColumnDef<T> = {
        field,
        header: field,
        editable: true,
        formulas: true,
        ...(made as Partial<ColumnDef<T>>),
        ...def,
      };
      this.shiftColumns(at, 1);
      const leaves = leafSlots(g.opts.columns);
      const anchor = leaves[index];
      anchor.list.splice(side === 'left' ? anchor.at : anchor.at + 1, 0, column);
      this.rebuildColumns(g.opts.columns);
      id = g.columns.sheetColumns[at]?.colId ?? field;
      let wider = false;
      if (leftId !== undefined && rightId !== undefined)
        for (const m of this.merges) wider = widen(m.cols, leftId, rightId, id) || wider;
      if (wider) this.mergesChanged();
      g.events.emit('columnInserted', { colId: id, field, index: at });
      return true;
    });
    return id;
  }

  /**
   * Deletes a column, as a sheet's Delete Column does: formulas that pointed at it give
   * `#REF!`, those after it move one letter back, merged areas over it shrink. The values
   * stay in the row objects. One undo step.
   */
  removeColumn(colId: string): boolean {
    const { g } = this;
    const index = g.columns.sheetColumns.findIndex((c) => c.colId === colId);
    if (index < 0) return false;
    return this.step(() => {
      const field = g.columns.sheetColumns[index].field;
      this.shiftColumns(index, -1);
      const slot = leafSlots(g.opts.columns)[index];
      slot.list.splice(slot.at, 1);
      const shrunk = this.dropFromMerges([], [colId]);
      this.rebuildColumns(pruneGroups(g.opts.columns));
      if (shrunk) this.mergesChanged();
      g.events.emit('columnRemoved', { colId, field });
      return true;
    });
  }

  /** A field no column and no row uses yet: `col1`, `col2`… */
  private freeField(): string {
    const { g } = this;
    const used = new Set<string>();
    for (const c of g.columns.all) {
      if (c.field) used.add(c.field);
      used.add(c.colId);
    }
    const rows = g.rows.allNodes();
    for (let n = 1; ; n++) {
      const name = `col${n}`;
      if (used.has(name)) continue;
      if (rows.some((r) => r.data && typeof r.data === 'object' && name in (r.data as object)))
        continue;
      return name;
    }
  }

  /**
   * Sets the columns again, keeping what the user changed (pins, hidden columns, widths, the
   * order of moved columns, freeze), or those of `states` and `order` (undo). A column
   * that is new takes its definition's width and goes after the column before it in the
   * definitions.
   */
  private rebuildColumns(
    columns: ColumnDef<T>[],
    states: SheetShape<T>['states'] = new Map(this.g.columns.all.map((c) => [c.colId, lookOf(c)])),
    order: string[] = this.g.columns.all.map((c) => c.colId),
  ): void {
    const { g } = this;
    g.editing.commitQuietly();
    g.opts.columns = columns;
    g.cols.setup();
    for (const c of g.columns.all) {
      const k = states.get(c.colId);
      if (!k) {
        // new: its own width, not that of an older column that had the same id
        c.width = c.baseWidth = c.def.width ?? 120;
        c.flexLocked = false;
        continue;
      }
      c.pinned = k.pinned;
      c.hidden = k.hidden;
      c.width = k.width;
      c.baseWidth = k.baseWidth;
      c.flexLocked = k.flexLocked;
    }
    g.columns.all = inOrder(g.columns.all, order);
    g.columns.refresh();
    g.view.forgetText();
    g.renderer.refresh();
    g.events.emit('columnsChanged', { columns: [...g.columns.all] });
  }

  /**
   * Moves the column part of cell references at or after sheet column `at` by `by` (+1 for an
   * insert, -1 for a delete of column `at`).
   */
  private shiftColumns(at: number, by: 1 | -1): void {
    const mapLo = (c: number) => (by > 0 ? (c >= at ? c + 1 : c) : c > at ? c - 1 : c);
    const mapHi = (c: number) => (by > 0 ? (c >= at ? c + 1 : c) : c >= at ? c - 1 : c);
    this.rewriteSheet((ref) => {
      const from = ref.from.col;
      const to = ref.to?.col ?? from;
      const lo = Math.min(from, to);
      const hi = Math.max(from, to);
      // a deleted cell, or a range of the deleted column alone, is gone
      if (by < 0 && lo === at && hi === at) return '#REF!';
      const nlo = mapLo(lo);
      const nhi = mapHi(hi);
      if (nlo === lo && nhi === hi) return null;
      if (!ref.to) return { ...ref, from: { ...ref.from, col: nlo } };
      const flip = from > to;
      return {
        ...ref,
        from: { ...ref.from, col: flip ? nhi : nlo },
        to: { ...ref.to, col: flip ? nlo : nhi },
      };
    });
  }

  /**
   * Rewrites the references to this sheet: in its typed formulas (as edits: the cells are
   * marked changed), in its names, in the formulas of linked workbook sheets and in the
   * workbook's names. The cell changes are pushed to the history (inside `step`).
   */
  private rewriteSheet(shift: Rewrite, skip?: ReadonlySet<unknown>): void {
    const { g } = this;
    const model = g.columns;
    const links = model.links;
    const name = links?.nameOf?.(model)?.toLowerCase();
    const own: Rewrite = (ref) =>
      ref.sheet === undefined || ref.sheet.toLowerCase() === name ? shift(ref) : null;
    const nodes = new Map<unknown, RowNode<T>>(g.rows.allNodes().map((n) => [n.data, n]));
    const changes: CellChange[] = [];
    const untracked = this.untracked;
    rewriteModel(model, own, (row, col, value) => {
      // rows just added hold formulas written for where they are now
      if (skip?.has(row)) return;
      const node = nodes.get(row);
      if (!node) return col.setValue(row, value);
      const oldValue = col.getRaw(row);
      // the server's change: not an edit (the saved values move below)
      if (untracked) return col.setValue(row, value);
      g.rows.setValue(node, col, value);
      changes.push({ node, colId: col.colId, oldValue, newValue: value });
    });
    if (untracked) {
      // the saved values and the undo history point where the cells now do, so a revert or
      // an undo writes each reference as it stands after the server's rows
      this.rewriteSaved(own, skip);
      this.rewriteHistories(own, name);
      g.rows.touch();
    }
    if (changes.length) g.history.push({ kind: 'cells', changes });
    const names = g.opts.names;
    if (names) {
      const next: Record<string, string> = {};
      for (const [key, formula] of Object.entries(names))
        next[key] = rewriteText(String(formula), own);
      g.opts.names = next;
      this.applyFormulaOptions();
    }
    if (!links || name === undefined) return;
    const here: Rewrite = (ref) =>
      ref.sheet !== undefined && ref.sheet.toLowerCase() === name ? shift(ref) : null;
    this.rewriteLinked(() => here, here, !untracked);
  }

  /**
   * Rewrites the typed formulas of the other linked sheets (`fn` of each sheet's model) and the
   * workbook's names (`names`), in place: not marked changed, each sheet keeps its own change
   * tracking. With `undoable` an undo entry of this grid puts the other sheets' cells back.
   */
  private rewriteLinked(
    fn: (model: ColumnModel<RowData>) => Rewrite,
    names: Rewrite,
    undoable: boolean,
  ): void {
    const { g } = this;
    const links = g.columns.links;
    if (!links) return;
    const written: Array<{
      col: Column<RowData>;
      row: RowData;
      before: unknown;
      after: unknown;
    }> = [];
    for (const other of links.models?.() ?? []) {
      if (other === g.columns) continue;
      rewriteModel(other, fn(other), (row, col, value) => {
        written.push({ col, row, before: col.getRaw(row), after: value });
        col.setValue(row, value);
      });
    }
    links.rewriteNames?.(names);
    links.recalculate?.();
    if (!written.length || !undoable) return;
    const put = (undo: boolean) => {
      for (const w of written) {
        w.col.setValue(w.row, undo ? w.before : w.after);
        w.col.model?.clearFormulaResults();
      }
      links.recalculate?.();
    };
    g.history.push({
      kind: 'sheet',
      undo: () => put(true),
      redo: () => put(false),
      rewrite: (rewrite) => {
        for (const w of written) {
          const where = { owner: w.col.model, colId: w.col.colId };
          if (typeof w.before === 'string') w.before = rewrite(w.before, where);
          if (typeof w.after === 'string') w.after = rewrite(w.after, where);
        }
      },
    });
  }

  /** The saved values (`node.original`) of the sheet's formulas, rewritten by `own`. */
  private rewriteSaved(own: Rewrite, skip?: ReadonlySet<unknown>): void {
    const { g } = this;
    const model = g.columns;
    const cols = model.sheetColumns.filter((c) => c.def.formulas);
    if (!cols.length) return;
    for (const node of g.rows.allNodes()) {
      const saved = node.original;
      if (!saved || skip?.has(node.data)) continue;
      for (const col of cols) {
        const raw = col.getRaw(saved);
        if (!col.isFormulaText(raw)) continue;
        const next = rewriteReferences(raw.slice(1), own, model.isFieldName);
        if (next !== raw.slice(1)) col.setValue(saved, `=${next}`);
      }
    }
  }

  /**
   * The formula texts kept by undo entries, of this grid and of the linked sheets, rewritten
   * as the cells are: references to this sheet (`own` in its own texts, those naming it in
   * the others') follow the change, so an undo made after it writes them as they stand now.
   */
  private rewriteHistories(own: Rewrite, name: string | undefined): void {
    const { g } = this;
    const model = g.columns;
    const here: Rewrite = (ref) =>
      name !== undefined && ref.sheet !== undefined && ref.sheet.toLowerCase() === name
        ? own(ref)
        : null;
    // each history with the model of its sheet, the owner of texts that name none
    const histories: Array<[History, unknown]> = [[g.history, model]];
    for (const other of model.links?.models?.() ?? []) {
      const h = other === model ? undefined : model.links?.historyOf?.(other);
      if (h) histories.push([h, other]);
    }
    for (const [history, home] of histories)
      history.rewriteFormulas((text, where) => {
        // owners are the column models of linked sheets, of any row type (null: the names)
        const owner = (
          where.owner === undefined ? home : where.owner
        ) as ColumnModel<RowData> | null;
        const fn = owner === model ? own : here;
        if (where.colId === undefined) return rewriteText(text, fn);
        const col = owner?.get(where.colId);
        if (!col?.isFormulaText(text)) return text;
        const body = text.slice(1);
        const next = rewriteReferences(body, fn, owner!.isFieldName);
        return next === body ? text : `=${next}`;
      });
  }

  // ------------------------------------------------------------ cut and paste across sheets

  /**
   * Pastes cells cut in another linked sheet (`source`), as Excel moves them: `paste` writes
   * them here, then every reference to a cut cell, in any linked sheet, in this grid's names,
   * the source grid's names and the workbook's, points at the cell it went to (`moves`,
   * sheet places). A range
   * moves when all its cells were cut and moved by the same distance. One undo step of this
   * grid: its rewritten cells are edits (marked changed), those of the other sheets are
   * written without marking, as for an inserted column. `paste` returns whether it wrote.
   */
  pasteCut(
    source: ColumnModel<RowData>,
    moves: Array<{ from: { row: number; col: number }; to: { row: number; col: number } }>,
    paste: () => boolean,
  ): boolean {
    const { g } = this;
    const model = g.columns;
    const links = model.links;
    const from = links?.nameOf?.(source);
    const here = links?.nameOf?.(model);
    if (!links || from === undefined || here === undefined || source === model || !moves.length)
      return paste();
    const to = new Map(moves.map((m) => [`${m.from.row}:${m.from.col}`, m.to]));
    const at = (row: number, col: number) => to.get(`${row}:${col}`);
    const fromName = from.toLowerCase();
    /** The rewrite for references written in `owner`'s sheet (null: the workbook's names). */
    const follow =
      (owner: object | null): Rewrite =>
      (ref) => {
        const toSource =
          ref.sheet === undefined ? owner === source : ref.sheet.toLowerCase() === fromName;
        if (!toSource || ref.from.row < 0) return null;
        const sheet = owner === model ? undefined : here;
        if (!ref.to) {
          const t = at(ref.from.row, ref.from.col);
          return t ? { sheet, from: { ...ref.from, row: t.row, col: t.col } } : null;
        }
        const r0 = Math.min(ref.from.row, ref.to.row);
        const r1 = Math.max(ref.from.row, ref.to.row);
        const c0 = Math.min(ref.from.col, ref.to.col);
        const c1 = Math.max(ref.from.col, ref.to.col);
        if ((r1 - r0 + 1) * (c1 - c0 + 1) > to.size) return null;
        const first = at(r0, c0);
        if (!first) return null;
        const dr = first.row - r0;
        const dc = first.col - c0;
        for (let r = r0; r <= r1; r++)
          for (let c = c0; c <= c1; c++) {
            const t = at(r, c);
            if (!t || t.row - r !== dr || t.col - c !== dc) return null;
          }
        return {
          sheet,
          from: { ...ref.from, row: ref.from.row + dr, col: ref.from.col + dc },
          to: { ...ref.to, row: ref.to.row + dr, col: ref.to.col + dc },
        };
      };
    return this.step(() => {
      if (!paste()) return false;
      const nodes = new Map<unknown, RowNode<T>>(g.rows.allNodes().map((n) => [n.data, n]));
      const changes: CellChange[] = [];
      rewriteModel(model, follow(model), (row, col, value) => {
        const node = nodes.get(row);
        if (!node) return col.setValue(row, value);
        changes.push({ node, colId: col.colId, oldValue: col.getRaw(row), newValue: value });
        g.rows.setValue(node, col, value);
      });
      if (changes.length) g.history.push({ kind: 'cells', changes });
      if (g.opts.names) {
        const next: Record<string, string> = {};
        for (const [key, formula] of Object.entries(g.opts.names))
          next[key] = rewriteText(String(formula), follow(model));
        g.opts.names = next;
        this.applyFormulaOptions();
      }
      this.rewriteSourceNames(source, follow(source));
      this.rewriteLinked(follow, follow(null), true);
      this.redrawValues();
      return true;
    });
  }

  /**
   * The source grid's own names after a cut moved cells out of it, reached through the sheet
   * links (`namesOf`); an entry of this grid's undo step puts them back, as the other sheets'
   * cells are.
   */
  private rewriteSourceNames(source: ColumnModel<RowData>, fn: Rewrite): void {
    const { g } = this;
    const names = g.columns.links?.namesOf?.(source);
    const before = names?.get();
    if (!names || !before) return;
    const after: Record<string, string> = {};
    let changed = false;
    for (const [key, formula] of Object.entries(before)) {
      after[key] = rewriteText(String(formula), fn);
      if (after[key] !== String(formula)) changed = true;
    }
    if (!changed) return;
    const kept = { before: { ...before }, after };
    names.set({ ...after });
    g.history.push({
      kind: 'sheet',
      undo: () => names.set({ ...kept.before }),
      redo: () => names.set({ ...kept.after }),
      rewrite: (rewrite) => {
        for (const shape of [kept.before, kept.after])
          for (const [key, text] of Object.entries(shape))
            shape[key] = rewrite(text, { owner: source, name: true });
      },
    });
  }

  // ------------------------------------------------------------ inserting and deleting rows

  /** The rows of the sheet in its order (row 1 first), as nodes. */
  private sheetNodes(): RowNode<T>[] {
    return this.g.rows.allNodes();
  }

  /** Set while a change to the rows is followed already, so `addRows` inside does not again. */
  private followingRows = false;

  /**
   * Inserts a row above or below another one, as a sheet's Insert Row does: it is added as a
   * new row (`I`), references to the rows after it move one row on, and a merged area across
   * the place takes it in. `data` (default `spreadsheet.newRow()`, else `{}`) is the row
   * object. One undo step. Returns the new row, or null when the row is unknown, a group
   * row, or `beforeRowsAdd` cancelled.
   */
  insertRow(
    rowId: string | number,
    side: 'above' | 'below' = 'below',
    data?: T,
  ): RowNode<T> | null {
    return this.insertRows(rowId, side, data === undefined ? 1 : [data])[0] ?? null;
  }

  /**
   * Inserts rows above or below another one, as `insertRow` does for one: `rows` is how many
   * (each `spreadsheet.newRow()`, else `{}`) or the row objects. One undo step. Returns the
   * new rows (none when the row is unknown, a group row, or `beforeRowsAdd` cancelled).
   */
  insertRows(
    rowId: string | number,
    side: 'above' | 'below' = 'below',
    rows: number | T[] = 1,
  ): RowNode<T>[] {
    const { g } = this;
    const node = g.rows.get(String(rowId));
    if (!node || node.group || g.server.active) return [];
    const list =
      typeof rows === 'number'
        ? Array.from(
            { length: Math.max(0, Math.floor(rows)) },
            () => (sheetOptions(g.opts.spreadsheet)?.newRow?.() ?? {}) as T,
          )
        : rows;
    if (!list.length) return [];
    const siblings = node.parent ? node.parent.children! : g.rows.roots;
    const index = siblings.indexOf(node) + (side === 'below' ? 1 : 0);
    let made: RowNode<T>[] = [];
    this.followRows(() => {
      made = g.data.addRows(list, { index, parentId: node.parent?.id, focus: false });
      return made.length > 0;
    });
    return made;
  }

  /**
   * Deletes rows as `deleteRows` does (marked `D` until saved; new rows go at once), as one
   * undo step. References to rows that go away become `#REF!` and those after them move up;
   * rows marked deleted keep their number until saved, as everywhere.
   */
  removeRows(nodes: RowNode<T>[]): boolean {
    const { g } = this;
    if (!nodes.length) return false;
    return this.followRows(() => g.data.deleteRows(nodes).length > 0);
  }

  /**
   * Runs `addRows` / `deleteRows` called from code. In spreadsheet mode the references
   * follow their rows, as with the menu, in the same undo step; otherwise it just runs.
   */
  rowsFromCode<R>(run: () => R, changed: (result: R) => boolean): R {
    const { g } = this;
    if (this.followingRows || !sheetOptions(g.opts.spreadsheet) || g.server.active) return run();
    let out!: R;
    this.followRows(() => changed((out = run())));
    return out;
  }

  /**
   * Runs a change that adds or removes rows as one undo step, then lets the references and
   * the merged areas follow the rows (`afterRows`). `run` returns whether anything changed.
   */
  private followRows(run: () => boolean): boolean {
    return this.step(() => {
      const before = this.sheetNodes();
      this.followingRows = true;
      let done: boolean;
      try {
        done = run();
      } finally {
        this.followingRows = false;
      }
      if (done) this.afterRows(before);
      return done;
    });
  }

  /**
   * The rows before a change made by the server (`applyTransaction`), for `afterServerRows`;
   * null when references do not follow rows (not spreadsheet mode, or a change already
   * followed).
   */
  rowsBeforeServer(): RowNode<T>[] | null {
    const { g } = this;
    if (this.followingRows || !sheetOptions(g.opts.spreadsheet) || g.server.active) return null;
    return this.sheetNodes();
  }

  /**
   * Rows the server added or removed: references and merged areas follow them as they do for
   * the user's rows, but, like the rest of a transaction, not as the user's changes: the
   * rewritten cells are not marked changed and nothing goes to the undo history.
   */
  afterServerRows(before: RowNode<T>[]): void {
    this.untracked = true;
    try {
      this.afterRows(before);
    } finally {
      this.untracked = false;
    }
  }

  /** Rewrites without marking cells changed or pushing to the history (`afterServerRows`). */
  private untracked = false;

  /**
   * After rows were added or removed: references follow their rows (`remapRows`), a merged
   * area takes in rows added between two of its rows and lets go of rows removed.
   */
  private afterRows(beforeNodes: RowNode<T>[]): void {
    const afterNodes = this.sheetNodes();
    if (afterNodes.length === beforeNodes.length) return; // only marked deleted: numbers stay
    const before = beforeNodes.map((n) => n.data);
    const after = afterNodes.map((n) => n.data);
    const had = new Set(beforeNodes);
    const kept = new Set(afterNodes);
    const fresh = afterNodes.filter((n) => !had.has(n));
    this.remapRows(before, after, new Set(fresh.map((n) => n.data)));
    const added = new Set(fresh.map((n) => n.id));
    const removed = beforeNodes.filter((n) => !kept.has(n)).map((n) => n.id);
    let changed = removed.length ? this.dropFromMerges(removed, []) : false;
    if (added.size) {
      const order = afterNodes.map((n) => n.id);
      const place = new Map(order.map((id, i) => [id, i]));
      for (const m of this.merges) {
        if (m.legacy) continue;
        for (let i = m.rows.length - 1; i > 0; i--) {
          const a = place.get(m.rows[i - 1]);
          const b = place.get(m.rows[i]);
          if (a === undefined || b === undefined || b <= a + 1) continue;
          const between = order.slice(a + 1, b).filter((id) => added.has(id));
          if (!between.length) continue;
          m.rows.splice(i, 0, ...between);
          changed = true;
        }
      }
    }
    if (changed) this.mergesChanged();
  }

  /**
   * Rewrites row references after rows were added or removed: each reference follows its
   * row; one to a removed row is `#REF!`, and a range ending on one shrinks to the rows left.
   */
  private remapRows(before: T[], after: T[], skip?: ReadonlySet<unknown>): void {
    const at = new Map<T, number>(after.map((r, i) => [r, i]));
    const grow = after.length - before.length;
    const map = (row: number, edge: 'one' | 'lo' | 'hi'): number | null => {
      if (row >= before.length) return row + grow;
      const hit = at.get(before[row]);
      if (hit !== undefined) return hit;
      if (edge === 'lo') {
        for (let i = row + 1; i < before.length; i++) {
          const h = at.get(before[i]);
          if (h !== undefined) return h;
        }
      } else if (edge === 'hi') {
        for (let i = row - 1; i >= 0; i--) {
          const h = at.get(before[i]);
          if (h !== undefined) return h;
        }
      }
      return null;
    };
    this.rewriteSheet((ref) => {
      if (ref.from.row < 0) return null; // whole columns
      if (!ref.to) {
        const r = map(ref.from.row, 'one');
        if (r === null) return '#REF!';
        return r === ref.from.row ? null : { ...ref, from: { ...ref.from, row: r } };
      }
      const flip = ref.from.row > ref.to.row;
      const lo = map(Math.min(ref.from.row, ref.to.row), 'lo');
      const hi = map(Math.max(ref.from.row, ref.to.row), 'hi');
      if (lo === null || hi === null || lo > hi) return '#REF!';
      const from = flip ? hi : lo;
      const to = flip ? lo : hi;
      if (from === ref.from.row && to === ref.to.row) return null;
      return { ...ref, from: { ...ref.from, row: from }, to: { ...ref.to, row: to } };
    }, skip);
  }

  // ------------------------------------------------------------ merged cells

  /** The merged areas, by the ids of their rows and columns. */
  getMerges(): MergeArea[] {
    this.resolveLegacy();
    return this.merges.map((m) =>
      m.legacy
        ? { rowId: m.rows[0], colId: m.cols[0], ...m.legacy }
        : {
            rowId: m.rows[0],
            colId: m.cols[0],
            rowSpan: m.rows.length,
            colSpan: m.cols.length,
            rowIds: [...m.rows],
            colIds: [...m.cols],
          },
    );
  }

  get hasMerges(): boolean {
    return this.merges.length > 0;
  }

  /** Replaces every merged area (not an undo step: the app's or the saved state's). */
  setMerges(merges: MergeArea[]): void {
    this.merges = toMerges(merges);
    this.mergesChanged();
  }

  /**
   * Merges a range of the display into one cell. Areas it overlaps are taken in. Returns
   * false when the range is one cell, crosses a pinned edge or holds group rows. One undo
   * step.
   */
  merge(range: CellRange): boolean {
    const { g } = this;
    const r = this.expand(range);
    if (r.startRow === r.endRow && r.startCol === r.endCol) return false;
    const cols = g.columns.displayed;
    const pane = (i: number) => g.columns.paneOf(cols[i]);
    if (pane(r.startCol) !== pane(r.endCol)) return false;
    for (let i = r.startCol; i <= r.endCol; i++) if (!cols[i].isData) return false;
    const rows = g.display.rows;
    for (let i = r.startRow; i <= r.endRow; i++)
      if (!rows[i] || rows[i].group || rows[i].loading) return false;
    return this.step(() => {
      const inside = this.boxes().filter(
        (b) => b.r0 <= r.endRow && b.r1 >= r.startRow && b.c0 <= r.endCol && b.c1 >= r.startCol,
      );
      this.merges = this.merges.filter((m) => !inside.some((b) => b.area === m));
      this.merges.push({
        rows: rows.slice(r.startRow, r.endRow + 1).map((n) => n.id),
        cols: cols.slice(r.startCol, r.endCol + 1).map((c) => c.colId),
      });
      this.mergesChanged();
      return true;
    });
  }

  /**
   * Unmerges every merged area a range touches. Returns false when it touches none. One undo
   * step.
   */
  unmerge(range: CellRange): boolean {
    const hit = this.boxes().filter(
      (b) =>
        b.r0 <= range.endRow &&
        b.r1 >= range.startRow &&
        b.c0 <= range.endCol &&
        b.c1 >= range.startCol,
    );
    if (!hit.length) return false;
    return this.step(() => {
      this.merges = this.merges.filter((m) => !hit.some((b) => b.area === m));
      this.mergesChanged();
      return true;
    });
  }

  /** The merged area that covers a display cell, if any. */
  boxAt(rowIndex: number, colIndex: number): MergeBox | undefined {
    if (!this.merges.length) return undefined;
    return this.boxes().find(
      (b) => rowIndex >= b.r0 && rowIndex <= b.r1 && colIndex >= b.c0 && colIndex <= b.c1,
    );
  }

  /** Grows a range until it holds every merged area it touches. */
  expand(range: CellRange): CellRange {
    if (!this.merges.length) return range;
    let r = { ...range };
    for (let changed = true; changed;) {
      changed = false;
      for (const b of this.boxes()) {
        if (b.r0 > r.endRow || b.r1 < r.startRow || b.c0 > r.endCol || b.c1 < r.startCol) continue;
        if (b.r0 < r.startRow || b.r1 > r.endRow || b.c0 < r.startCol || b.c1 > r.endCol) {
          r = {
            startRow: Math.min(r.startRow, b.r0),
            endRow: Math.max(r.endRow, b.r1),
            startCol: Math.min(r.startCol, b.c0),
            endCol: Math.max(r.endCol, b.c1),
          };
          changed = true;
        }
      }
    }
    return r;
  }

  /**
   * Reads areas given by `rowSpan` / `colSpan` against the display, once their first row
   * shows: the rows and columns next to the anchor then become the area's ids.
   */
  private resolveLegacy(): void {
    const { g } = this;
    if (!this.merges.some((m) => m.legacy)) return;
    const rows = g.display.rows;
    if (!rows.length) return;
    const rowIndex = new Map<string, number>();
    rows.forEach((n, i) => rowIndex.set(String(n.id), i));
    const cols = g.columns.displayed;
    const left = g.columns.panes.left.length;
    const center = g.columns.panes.center.length;
    for (const m of this.merges) {
      if (!m.legacy) continue;
      const r0 = rowIndex.get(m.rows[0]);
      const c0 = cols.findIndex((col) => col.colId === m.cols[0]);
      if (r0 === undefined || c0 < 0) continue;
      // the area stops at the edge of its pinned side, at group rows and at the last row
      const paneEnd = c0 < left ? left : c0 < left + center ? left + center : cols.length;
      const c1 = Math.min(c0 + m.legacy.colSpan, paneEnd) - 1;
      let r1 = r0;
      while (
        r1 + 1 < Math.min(rows.length, r0 + m.legacy.rowSpan) &&
        !rows[r1 + 1].group &&
        !rows[r1 + 1].loading
      )
        r1++;
      m.rows = rows.slice(r0, r1 + 1).map((n) => n.id);
      m.cols = cols.slice(c0, c1 + 1).map((c) => c.colId);
      m.legacy = undefined;
    }
    this.merges = this.merges.filter((m) => m.legacy || m.rows.length * m.cols.length > 1);
  }

  /**
   * The merged areas in display coordinates, for the current rows and columns. An area is
   * drawn over the rows and columns of it that show, when they are next to each other on one
   * pinned side, in their order; after a sort that parts or turns them it is not drawn until they
   * are back.
   */
  boxes(): MergeBox[] {
    const { g } = this;
    const c = this.boxCache;
    if (
      c &&
      c.display === g.display &&
      c.columns === g.columns.displayed &&
      c.version === this.mergeVersion
    )
      return c.boxes;
    this.resolveLegacy();
    const boxes: MergeBox[] = [];
    if (this.merges.length) {
      const rowIndex = new Map<string, number>();
      const rows = g.display.rows;
      rows.forEach((n, i) => rowIndex.set(String(n.id), i));
      const cols = g.columns.displayed;
      const colIndex = new Map(cols.map((col, i) => [col.colId, i]));
      for (const area of this.merges) {
        if (area.legacy) continue;
        const rs = adjacentSpan(area.rows.map((id) => rowIndex.get(id)));
        const cs = adjacentSpan(area.cols.map((id) => colIndex.get(id)));
        if (!rs || !cs) continue;
        if (g.columns.paneOf(cols[cs[0]]) !== g.columns.paneOf(cols[cs[1]])) continue;
        let plain = true;
        for (let i = rs[0]; i <= rs[1]; i++) if (rows[i].group || rows[i].loading) plain = false;
        if (!plain) continue;
        if (rs[1] > rs[0] || cs[1] > cs[0])
          boxes.push({ area, r0: rs[0], r1: rs[1], c0: cs[0], c1: cs[1] });
      }
    }
    this.boxCache = {
      display: g.display,
      columns: g.columns.displayed,
      version: this.mergeVersion,
      boxes,
    };
    return boxes;
  }

  /** Takes rows and columns out of the merged areas; areas left with one cell go. */
  private dropFromMerges(rowIds: string[], colIds: string[]): boolean {
    const rows = new Set(rowIds);
    const cols = new Set(colIds);
    const was = JSON.stringify(this.merges);
    for (const m of this.merges) {
      if (m.legacy) {
        // an area not read yet loses its anchor only
        if (rows.has(m.rows[0]) || cols.has(m.cols[0])) m.rows = [];
        continue;
      }
      m.rows = m.rows.filter((id) => !rows.has(id));
      m.cols = m.cols.filter((id) => !cols.has(id));
    }
    this.merges = this.merges.filter(
      (m) => m.rows.length && m.cols.length && (m.legacy || m.rows.length * m.cols.length > 1),
    );
    return JSON.stringify(this.merges) !== was;
  }

  private mergesChanged(): void {
    const { g } = this;
    this.mergeVersion++;
    g.opts.mergeCells = this.getMerges();
    if (!g.started) return;
    g.editing.commitQuietly();
    g.body.invalidate();
    g.renderer.refresh();
    g.events.emit('mergedCellsChanged', { merges: this.getMerges() });
  }

  // ------------------------------------------------------------ freeze panes

  get freeze(): Required<FreezePanes> {
    return { ...this.frozen };
  }

  /** Rows at the top that stay in view, at most the rows shown. */
  get frozenRows(): number {
    return Math.min(this.frozen.rows, this.g.display.rows.length);
  }

  /** Applies `freeze`: pins the first data columns left, keeps the first rows at the top. */
  setFreeze(freeze: FreezePanes | null | undefined, emit = true): void {
    const { g } = this;
    g.editing.commitQuietly();
    g.opts.freeze = {
      rows: Math.max(0, Math.floor(freeze?.rows ?? 0)),
      columns: Math.max(0, Math.floor(freeze?.columns ?? 0)),
    };
    this.applyFreeze();
    g.columns.refresh();
    if (!g.started) return;
    g.body.clear();
    g.renderer.redraw();
    if (emit) g.events.emit('freezeChanged', { freeze: this.freeze });
  }

  /**
   * Pins the first `freeze.columns` data columns left (unpinning the ones an earlier freeze
   * pinned) and takes `freeze.rows`. Called again after the columns are set up.
   */
  applyFreeze(): void {
    const { g } = this;
    const next = {
      rows: Math.max(0, Math.floor(g.opts.freeze?.rows ?? 0)),
      columns: Math.max(0, Math.floor(g.opts.freeze?.columns ?? 0)),
    };
    for (const id of this.frozenCols) {
      const col = g.columns.get(id);
      if (col && col.pinned === 'left') col.pinned = undefined;
    }
    this.frozenCols.clear();
    // the first data columns in sheet order, those already pinned left counted
    let left = next.columns;
    for (const col of g.columns.all) {
      if (left <= 0) break;
      if (!col.isData || col.hidden || col.pinned === 'right') continue;
      if (col.pinned !== 'left') {
        col.pinned = 'left';
        this.frozenCols.add(col.colId);
      }
      left--;
    }
    this.frozen = next;
  }

  /** Freezes the rows above and the columns left of a display cell, as Excel does. */
  freezeAt(rowIndex: number, colIndex: number): void {
    const { g } = this;
    const cols = g.columns.displayed
      .slice(0, colIndex)
      .filter((c) => c.isData && c.pinned !== 'right');
    this.setFreeze({ rows: rowIndex, columns: cols.length });
  }
}

// ------------------------------------------------------------ helpers

function strip(formula: string): string {
  const t = String(formula).trim();
  return t.startsWith('=') ? t.slice(1) : t;
}

/** A name's formula (with or without `=`) with its references rewritten; unchanged text kept. */
function rewriteText(text: string, fn: Rewrite): string {
  const eq = text.trim().startsWith('=') ? '=' : '';
  const body = strip(text);
  const moved = rewriteReferences(body, fn);
  return moved === body ? text : `${eq}${moved}`;
}

/** Merged areas from the option or the state: by ids when given, else by spans. */
function toMerges(list: MergeArea[] | undefined): Merge[] {
  const out: Merge[] = [];
  for (const m of list ?? []) {
    if (!m) continue;
    if (m.rowIds?.length && m.colIds?.length) {
      const rows = m.rowIds.map(String);
      const cols = m.colIds.map(String);
      if (rows.length * cols.length > 1) out.push({ rows, cols });
      continue;
    }
    if (m.rowId === undefined || m.rowId === null || !m.colId) continue;
    const rowSpan = Math.max(1, Math.floor(Number(m.rowSpan) || 1));
    const colSpan = Math.max(1, Math.floor(Number(m.colSpan) || 1));
    if (rowSpan === 1 && colSpan === 1) continue;
    out.push({ rows: [String(m.rowId)], cols: [m.colId], legacy: { rowSpan, colSpan } });
  }
  return out;
}

function copyMerge(m: Merge): Merge {
  return m.legacy
    ? { rows: [...m.rows], cols: [...m.cols], legacy: { ...m.legacy } }
    : { rows: [...m.rows], cols: [...m.cols] };
}

/**
 * Puts `id` between `a` and `b` when they are next to each other in `ids` (an insert inside a
 * merged area widens it, as in Excel). True when it did.
 */
function widen(ids: string[], a: string, b: string, id: string): boolean {
  const i = ids.indexOf(a);
  const j = ids.indexOf(b);
  if (i < 0 || j < 0 || Math.abs(i - j) !== 1) return false;
  ids.splice(Math.max(i, j), 0, id);
  return true;
}

/**
 * The first and last of the indexes found (undefined: not shown) when they follow each other
 * one by one, in the order given; else null. A merged area whose rows a sort parted or turned
 * around is not drawn: its first cell would no longer be the one it shows.
 */
export function adjacentSpan(indexes: Array<number | undefined>): [number, number] | null {
  const found = indexes.filter((i): i is number => i !== undefined);
  if (!found.length) return null;
  for (let i = 1; i < found.length; i++) if (found[i] !== found[i - 1] + 1) return null;
  return [found[0], found[found.length - 1]];
}

/**
 * Columns (in definition order) put in the order of `ids`; a column not in it goes right
 * after the column before it in the definitions (first when there is none).
 */
function inOrder<T>(all: Column<T>[], ids: string[]): Column<T>[] {
  const rank = new Map(ids.map((id, i) => [id, i]));
  const out = all.filter((c) => rank.has(c.colId));
  out.sort((a, b) => rank.get(a.colId)! - rank.get(b.colId)!);
  all.forEach((c, i) => {
    if (rank.has(c.colId)) return;
    const before = all[i - 1];
    out.splice(before ? out.indexOf(before) + 1 : 0, 0, c);
  });
  return out;
}

/** The leaf column definitions in sheet order. */
function leafDefs<T>(defs: ColumnDef<T>[]): ColumnDef<T>[] {
  return leafSlots(defs).map((s) => s.list[s.at]);
}

/** A copy of the column tree: new lists and groups, the same leaf definitions. */
function cloneTree<T>(defs: ColumnDef<T>[]): ColumnDef<T>[] {
  return defs.map((d) => (d.children ? { ...d, children: cloneTree(d.children) } : d));
}

function sameList<V>(a: V[], b: V[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/** Where each leaf column definition sits: its list and its place in it, in sheet order. */
function leafSlots<T>(defs: ColumnDef<T>[]): Array<{ list: ColumnDef<T>[]; at: number }> {
  const out: Array<{ list: ColumnDef<T>[]; at: number }> = [];
  const walk = (list: ColumnDef<T>[]) =>
    list.forEach((d, at) => (d.children?.length ? walk(d.children) : out.push({ list, at })));
  walk(defs);
  return out;
}

/** Drops header groups left without columns. */
function pruneGroups<T>(defs: ColumnDef<T>[]): ColumnDef<T>[] {
  for (let i = defs.length - 1; i >= 0; i--) {
    const d = defs[i];
    if (!d.children) continue;
    pruneGroups(d.children);
    if (!d.children.length) defs.splice(i, 1);
  }
  return defs;
}

/**
 * Rewrites the cell references of a sheet's typed formulas, in its row data. `write` puts a
 * rewritten formula in (default: straight into the row).
 */
export function rewriteModel<R>(
  model: ColumnModel<R>,
  fn: (ref: FormulaReference) => FormulaReference | '#REF!' | null,
  write: (row: R, col: Column<R>, value: string) => void = (row, col, value) =>
    col.setValue(row, value),
): void {
  const cols = model.sheetColumns.filter((c) => c.def.formulas);
  if (!cols.length || !model.sheet) return;
  for (const row of model.sheet.rows()) {
    for (const col of cols) {
      const raw = col.getRaw(row);
      if (!col.isFormulaText(raw)) continue;
      const next = rewriteReferences(raw.slice(1), fn, model.isFieldName);
      if (next !== raw.slice(1)) write(row, col, `=${next}`);
    }
  }
  model.clearFormulaResults();
}
