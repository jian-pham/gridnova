import type { GridCore } from '../core/GridCore';
import type { Column } from '../model/ColumnModel';

/**
 * Fits the grid to its width: with `responsive`, the columns that do not fit hide (lowest
 * `hidingPriority` first) and a + column opens their values under the row; with `listView`,
 * rows turn into cards below a breakpoint.
 */
export class Adaptive<T> {
  /** Ids of the columns hidden for lack of room, last reported. */
  private reported = '';

  constructor(private readonly g: GridCore<T>) {}

  /** The columns hidden for lack of room, in display order. */
  get hidden(): Column<T>[] {
    return this.g.columns.shown.filter((c) => c.autoHidden);
  }

  /** True while `responsive` hides some column: the + column and its details show. */
  get active(): boolean {
    const { opts, columns } = this.g;
    return !!opts.responsive && !columns.listMode && columns.shown.some((c) => c.autoHidden);
  }

  /**
   * Hides and shows columns for a grid `width` pixels wide. Returns true when the columns on
   * screen changed (the caller lays out again). A width of 0 (hidden, not laid out) changes
   * nothing.
   */
  update(width: number): boolean {
    const { g } = this;
    const { columns } = g;
    const list = this.wantsList(width);
    const listChanged = list !== columns.listMode;
    columns.listMode = list;
    const before = columns.all.map((c) => c.autoHidden);
    // cards show no columns: nothing to hide
    if (list || !g.opts.responsive) this.setHidden(new Set());
    else if (width > 0) this.setHidden(this.toHide(width));
    const changed = listChanged || columns.all.some((c, i) => c.autoHidden !== before[i]);
    if (!changed) return false;
    columns.refresh();
    g.selection.clamp(g.display.rows.length, columns.displayed.length);
    // detail panels come and go, and hold other values
    g.details.forgetHeights();
    g.heights.invalidate();
    this.report();
    if (listChanged)
      queueMicrotask(() => {
        if (!g.destroyed) g.events.emit('listViewChanged', { active: list });
      });
    return true;
  }

  private setHidden(hide: Set<Column<T>>): void {
    for (const c of this.g.columns.all) {
      if (c.special === 'expand') c.autoHidden = !hide.size;
      else c.autoHidden = hide.has(c);
    }
  }

  /**
   * Cards (`listView`): always without a breakpoint, else while the grid is narrower than it.
   * Unknown width (hidden, not laid out): no change.
   */
  private wantsList(width: number): boolean {
    const { g } = this;
    const lv = g.opts.listView;
    if (!lv) return false;
    if (lv.breakpoint === undefined) return true;
    const w = g.root.clientWidth || width;
    return w > 0 ? w < lv.breakpoint : g.columns.listMode;
  }

  /** True while rows show as cards. */
  get listMode(): boolean {
    return this.g.columns.listMode;
  }

  /** Emits `responsiveColumnsChanged` after the redraw that caused it. */
  private report(): void {
    const ids = this.hidden.map((c) => c.colId);
    const key = ids.join('\u0000');
    if (key === this.reported) return;
    this.reported = key;
    queueMicrotask(() => {
      if (!this.g.destroyed) this.g.events.emit('responsiveColumnsChanged', { hidden: ids });
    });
  }

  /**
   * The columns to hide so the rest fit `width`. Columns are measured at the width they ask
   * for (before `fitColumns` grows them). Never hides the column with the tree toggles or the
   * last data column.
   */
  private toHide(width: number): Set<Column<T>> {
    const { g } = this;
    const shown = g.columns.shown;
    const tree = shown.find((c) => c.def.tree) ?? shown.find((c) => c.isData);
    const data = shown.filter((c) => c.isData);
    const ranked = data.some((c) => c.def.hidingPriority !== undefined);
    // lowest priority first; on a tie the later column goes first
    const candidates = ranked
      ? data
          .filter((c) => c !== tree && c.def.hidingPriority !== undefined)
          .map((c, i) => ({ c, i }))
          .sort((a, b) => a.c.def.hidingPriority! - b.c.def.hidingPriority! || b.i - a.i)
          .map((x) => x.c)
      : data.filter((c) => c !== tree && !c.pinned).reverse();
    // once a column hides, the + column takes room too
    const plus = g.columns.all.find((c) => c.special === 'expand')?.width ?? 0;
    const hide = new Set<Column<T>>();
    let total = shown.reduce((s, c) => s + natural(c), 0);
    let left = data.length;
    for (const c of candidates) {
      if (total <= (hide.size ? width - plus : width) || left <= 1) break;
      hide.add(c);
      total -= natural(c);
      left--;
    }
    return hide;
  }
}

/** The width a column asks for: its own, or the one it was given by hand. */
function natural<T>(c: Column<T>): number {
  const w = c.flexLocked ? c.width : c.baseWidth;
  return Math.max(c.minWidth, Math.min(c.maxWidth, w));
}
