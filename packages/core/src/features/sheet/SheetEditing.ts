import type { ColumnDef, MenuItem, RowData, RowNode } from '../../types';
import type { GridCore } from '../../core/GridCore';
import type { Column, ColumnModel } from '../../model/ColumnModel';
import type { CellChange, History } from '../../model/History';
import { rewriteReferences } from '../../formula/formula';
import { rewriteModel, rewriteText, type Rewrite } from '../../formula/rewriteModel';
import type { Merge } from '../../services/SheetService';
import type { FeatureService } from '../../core/modules';
import { FormulaBar } from './FormulaBar';
import { rowNumberItems, sheetItems } from './sheetMenu';
import { sheetOptions } from '../../ui/SheetBar';

declare module '../../core/modules' {
  interface FeatureServices<T> {
    /** Inserting and deleting columns and rows with the formulas that follow (`insertColumn`). */
    sheet: SheetEditing<T>;
  }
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

/**
 * The spreadsheet changes to the sheet itself: inserting and deleting columns and rows, as
 * undo steps together with the formulas they rewrite, here and in linked workbook sheets,
 * and cut cells pasted from another sheet; and the name box and formula bar.
 */
export class SheetEditing<T> implements FeatureService {
  /** The name box and formula bar. */
  readonly bar: FormulaBar<T>;

  constructor(private readonly g: GridCore<T>) {
    this.bar = new FormulaBar(g);
    g.frame.mount(this.bar.el, 'top', 20);
  }

  beforeLayout(): void {
    this.bar.render();
  }

  /** The spreadsheet's items in a cell's menu: columns, rows, merging, freeze panes. */
  cellMenuItems(node: RowNode<T>, col: Column<T>, rowIndex: number): MenuItem[] {
    return sheetItems(this.g, node, col, rowIndex);
  }

  /** The menu of a row number: insert, delete, move, hide and show rows. */
  rowNumberMenuItems(node: RowNode<T>, rowIndex: number): MenuItem[] {
    return rowNumberItems(this.g, node, rowIndex);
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
      merges: g.sheetSvc.copyMerges(),
      names: g.opts.names ? { ...g.opts.names } : undefined,
      workbook: g.columns.links?.saveNames?.(),
    };
  }

  private restore(shape: SheetShape<T>): void {
    const { g } = this;
    g.editing.commitQuietly();
    if (shape.names) g.opts.names = { ...shape.names };
    else delete g.opts.names;
    g.sheetSvc.applyFormulaOptions();
    shape.workbook?.();
    const merged = g.sheetSvc.restoreMerges(shape.merges);
    if (!sameList(leafDefs(g.opts.columns), shape.leaves))
      this.rebuildColumns(cloneTree(shape.columns), shape.states, shape.order);
    if (merged) this.g.sheetSvc.mergesChanged();
    this.g.sheetSvc.redrawValues();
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
      const wider =
        leftId !== undefined &&
        rightId !== undefined &&
        g.sheetSvc.widenMerges(leftId, rightId, id);
      if (wider) this.g.sheetSvc.mergesChanged();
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
      const shrunk = this.g.sheetSvc.dropFromMerges([], [colId]);
      this.rebuildColumns(pruneGroups(g.opts.columns));
      if (shrunk) this.g.sheetSvc.mergesChanged();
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
      this.g.sheetSvc.applyFormulaOptions();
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
        this.g.sheetSvc.applyFormulaOptions();
      }
      this.rewriteSourceNames(source, follow(source));
      this.rewriteLinked(follow, follow(null), true);
      this.g.sheetSvc.redrawValues();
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
    let changed = removed.length ? this.g.sheetSvc.dropFromMerges(removed, []) : false;
    if (added.size)
      changed =
        this.g.sheetSvc.takeInRows(
          afterNodes.map((n) => n.id),
          added,
        ) || changed;
    if (changed) this.g.sheetSvc.mergesChanged();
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
}

// ------------------------------------------------------------ helpers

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
