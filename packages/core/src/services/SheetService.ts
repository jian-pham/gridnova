import type { CellRange, FreezePanes, MergeArea } from '../types';
import type { GridCore } from '../core/GridCore';
import { isValidName } from '../formula/formula';
import { strip } from '../formula/rewriteModel';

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

/**
 * The sheet's named ranges and serial dates for formulas, merged cells and freeze panes. The
 * changes to the sheet itself (inserting and deleting columns and rows) are the sheet module
 * (`gridnova/modules/sheet`).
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

  redrawValues(): void {
    if (!this.g.started) return;
    this.g.view.forgetText();
    this.g.renderer.refresh();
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
    return this.mergeStep(() => {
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
    return this.mergeStep(() => {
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

  /** Runs a change to the merged areas as one undo step; `run` returns false when none. */
  private mergeStep(run: () => boolean): boolean {
    const { g } = this;
    g.editing.commitQuietly();
    const before = this.copyMerges();
    let done = false;
    g.history.batch(() => {
      done = run();
      if (!done) return;
      const after = this.copyMerges();
      const put = (list: Merge[]) => {
        g.editing.commitQuietly();
        if (this.restoreMerges(list)) this.mergesChanged();
      };
      g.history.push({ kind: 'sheet', undo: () => put(before), redo: () => put(after) });
    });
    if (done) g.edits.emitHistory();
    return done;
  }

  /** A copy of the merged areas, for an undo step. */
  copyMerges(): Merge[] {
    return this.merges.map(copyMerge);
  }

  /** Puts merged areas back (an undo step); true when they differ. Call `mergesChanged` then. */
  restoreMerges(list: Merge[]): boolean {
    const changed = JSON.stringify(this.merges) !== JSON.stringify(list);
    this.merges = list.map(copyMerge);
    return changed;
  }

  /** A column inserted between two of an area's columns joins it; true when one did. */
  widenMerges(leftId: string, rightId: string, id: string): boolean {
    let wider = false;
    for (const m of this.merges) wider = widen(m.cols, leftId, rightId, id) || wider;
    return wider;
  }

  /** Rows added between two of an area's rows join it (`order`: row ids now); true when any did. */
  takeInRows(order: string[], added: ReadonlySet<string>): boolean {
    let changed = false;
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
    return changed;
  }

  /** Takes rows and columns out of the merged areas; areas left with one cell go. */
  dropFromMerges(rowIds: string[], colIds: string[]): boolean {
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

  mergesChanged(): void {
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

export function copyMerge(m: Merge): Merge {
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
