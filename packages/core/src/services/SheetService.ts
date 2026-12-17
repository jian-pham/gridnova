import type { CellRange, ColumnDef, FreezePanes, MergeArea } from '../types';
import type { GridCore } from '../core/GridCore';
import type { ColumnModel } from '../model/ColumnModel';
import { isValidName, rewriteReferences, type FormulaReference } from '../formula/formula';
import { sheetOptions } from '../ui/SheetBar';

/** A merged area in display coordinates, clipped to the rows and the pinned side it lies in. */
export interface MergeBox {
  area: MergeArea;
  r0: number;
  r1: number;
  c0: number;
  c1: number;
}

/**
 * The spreadsheet features that change the sheet itself: named ranges and serial dates for
 * formulas, inserting and deleting columns, merged cells and freeze panes.
 */
export class SheetService<T> {
  private merges: MergeArea[] = [];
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
    this.merges = (this.g.opts.mergeCells ?? []).map(normalize).filter((a) => a !== null);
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

  // ------------------------------------------------------------ inserting and deleting columns

  /**
   * Inserts a column to the left or right of another one (`colId`), as a sheet's Insert
   * Column does: the columns after it move one letter on, and formulas that point at them
   * follow. Returns the new column's id.
   */
  insertColumn(
    colId: string,
    side: 'left' | 'right' = 'right',
    def: Partial<ColumnDef<T>> = {},
  ): string | null {
    const { g } = this;
    const index = g.columns.sheetColumns.findIndex((c) => c.colId === colId);
    if (index < 0) return null;
    const at = side === 'left' ? index : index + 1;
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
    const id = g.columns.sheetColumns[at]?.colId ?? field;
    g.events.emit('columnInserted', { colId: id, field, index: at });
    return id;
  }

  /**
   * Deletes a column, as a sheet's Delete Column does: formulas that pointed at it give
   * `#REF!`, those after it move one letter back. The values stay in the row objects.
   */
  removeColumn(colId: string): boolean {
    const { g } = this;
    const index = g.columns.sheetColumns.findIndex((c) => c.colId === colId);
    if (index < 0) return false;
    const field = g.columns.sheetColumns[index].field;
    this.shiftColumns(index, -1);
    const slot = leafSlots(g.opts.columns)[index];
    slot.list.splice(slot.at, 1);
    this.merges = this.merges.filter((m) => m.colId !== colId);
    this.rebuildColumns(pruneGroups(g.opts.columns));
    g.events.emit('columnRemoved', { colId, field });
    return true;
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

  /** Sets the columns again, keeping what the user changed (pins, hidden columns, freeze). */
  private rebuildColumns(columns: ColumnDef<T>[]): void {
    const { g } = this;
    const kept = new Map(
      g.columns.all.map((c) => [c.colId, { pinned: c.pinned, hidden: c.hidden }]),
    );
    g.editing.commitQuietly();
    g.opts.columns = columns;
    g.cols.setup();
    for (const c of g.columns.all) {
      const k = kept.get(c.colId);
      if (!k) continue;
      c.pinned = k.pinned;
      c.hidden = k.hidden;
    }
    g.columns.refresh();
    g.view.forgetText();
    g.renderer.refresh();
    g.events.emit('columnsChanged', { columns: [...g.columns.all] });
  }

  /**
   * Moves the column part of cell references at or after sheet column `at` by `by` (+1 for an
   * insert, -1 for a delete of column `at`), in this sheet's formulas and in the formulas of
   * linked sheets that point here.
   */
  private shiftColumns(at: number, by: 1 | -1): void {
    const model = this.g.columns;
    const mapLo = (c: number) => (by > 0 ? (c >= at ? c + 1 : c) : c > at ? c - 1 : c);
    const mapHi = (c: number) => (by > 0 ? (c >= at ? c + 1 : c) : c >= at ? c - 1 : c);
    const shift = (ref: FormulaReference): FormulaReference | '#REF!' | null => {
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
    };
    const own = (ref: FormulaReference) => (ref.sheet === undefined ? shift(ref) : null);
    rewriteModel(model, own);
    // the grid's own names
    for (const [key, formula] of model.formulas.names)
      model.formulas.names.set(key, rewriteReferences(formula, own));
    const links = model.links;
    const name = links?.nameOf?.(model);
    if (!links || name === undefined) return;
    const here = (ref: FormulaReference) =>
      ref.sheet !== undefined && ref.sheet.toLowerCase() === name.toLowerCase() ? shift(ref) : null;
    for (const other of links.models?.() ?? []) rewriteModel(other, here);
    links.rewriteNames?.(here);
  }

  // ------------------------------------------------------------ merged cells

  /** The merged areas, as set. */
  getMerges(): MergeArea[] {
    return this.merges.map((m) => ({ ...m }));
  }

  get hasMerges(): boolean {
    return this.merges.length > 0;
  }

  setMerges(merges: MergeArea[]): void {
    this.merges = merges.map(normalize).filter((a) => a !== null);
    this.mergesChanged();
  }

  /**
   * Merges a range of the display into one cell. Areas it overlaps are taken in. Returns
   * false when the range is one cell, crosses a pinned edge or holds group rows.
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
    const inside = this.boxes().filter(
      (b) => b.r0 <= r.endRow && b.r1 >= r.startRow && b.c0 <= r.endCol && b.c1 >= r.startCol,
    );
    this.merges = this.merges.filter((m) => !inside.some((b) => b.area === m));
    this.merges.push({
      rowId: rows[r.startRow].id,
      colId: cols[r.startCol].colId,
      rowSpan: r.endRow - r.startRow + 1,
      colSpan: r.endCol - r.startCol + 1,
    });
    this.mergesChanged();
    return true;
  }

  /** Unmerges every merged area a range touches. Returns false when it touches none. */
  unmerge(range: CellRange): boolean {
    const hit = this.boxes().filter(
      (b) =>
        b.r0 <= range.endRow &&
        b.r1 >= range.startRow &&
        b.c0 <= range.endCol &&
        b.c1 >= range.startCol,
    );
    if (!hit.length) return false;
    this.merges = this.merges.filter((m) => !hit.some((b) => b.area === m));
    this.mergesChanged();
    return true;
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

  /** The merged areas in display coordinates, for the current rows and columns. */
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
    const boxes: MergeBox[] = [];
    if (this.merges.length) {
      const rowIndex = new Map<string, number>();
      g.display.rows.forEach((n, i) => rowIndex.set(String(n.id), i));
      const cols = g.columns.displayed;
      const left = g.columns.panes.left.length;
      const center = g.columns.panes.center.length;
      for (const area of this.merges) {
        const r0 = rowIndex.get(String(area.rowId));
        const c0 = cols.findIndex((col) => col.colId === area.colId);
        if (r0 === undefined || c0 < 0) continue;
        // a merge stops at the edge of its pinned side, at group rows and at the last row
        const paneEnd = c0 < left ? left : c0 < left + center ? left + center : cols.length;
        const c1 = Math.min(c0 + area.colSpan, paneEnd) - 1;
        let r1 = r0;
        const rows = g.display.rows;
        while (
          r1 + 1 < Math.min(rows.length, r0 + area.rowSpan) &&
          !rows[r1 + 1].group &&
          !rows[r1 + 1].loading
        )
          r1++;
        if (r1 > r0 || c1 > c0) boxes.push({ area, r0, r1, c0, c1 });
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

function normalize(m: MergeArea): MergeArea | null {
  if (!m || m.rowId === undefined || m.rowId === null || !m.colId) return null;
  const rowSpan = Math.max(1, Math.floor(Number(m.rowSpan) || 1));
  const colSpan = Math.max(1, Math.floor(Number(m.colSpan) || 1));
  if (rowSpan === 1 && colSpan === 1) return null;
  return { rowId: m.rowId, colId: m.colId, rowSpan, colSpan };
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

/** Rewrites the cell references of a sheet's typed formulas, in its row data. */
export function rewriteModel(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  model: ColumnModel<any>,
  fn: (ref: FormulaReference) => FormulaReference | '#REF!' | null,
): void {
  const cols = model.sheetColumns.filter((c) => c.def.formulas);
  if (!cols.length || !model.sheet) return;
  const isName = (name: string) =>
    !!model.get(name) || model.sheetColumns.some((c) => c.field === name);
  for (const row of model.sheet.rows()) {
    for (const col of cols) {
      const raw = col.getRaw(row);
      if (!col.isFormulaText(raw)) continue;
      const next = rewriteReferences(raw.slice(1), fn, isName);
      if (next !== raw.slice(1)) col.setValue(row, `=${next}`);
    }
  }
  model.clearFormulaResults();
}
