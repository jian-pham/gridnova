import type { RowNode } from '../types';
import type { GridCore } from '../core/GridCore';
import type { NamedRowHeight } from '../core/modules';
import type { Column } from '../model/ColumnModel';

/** A displayed column whose module asks for row heights, and how it asks. */
interface Asking<T> {
  col: Column<T>;
  fn: NamedRowHeight;
}

/**
 * Row heights and positions of the displayed rows. With one height for every row (the
 * default) positions are plain multiplication; otherwise a table of row tops is kept, built
 * from `setRowHeight`, the `getRowHeight` option and heights measured from `autoHeight` cells.
 */
export class RowHeights<T> {
  /** Heights set with `grid.setRowHeight`. */
  private readonly fixed = new Map<RowNode<T>, number>();
  /** Heights measured from autoHeight cells. */
  private measured = new WeakMap<RowNode<T>, number>();
  private stamp = 0;
  private built: {
    display: unknown;
    stamp: number;
    data: number;
    auto: boolean;
    base: number;
    /** The columns that asked for heights (`contributes.rowHeights`), by id. */
    asking: string;
  } | null = null;
  /** Top of each display row, and the total height last. Empty when rows are uniform. */
  private tops: number[] = [];

  constructor(private readonly g: GridCore<T>) {}

  /** Default row height: in list view, the cards' height. */
  get base(): number {
    const { g } = this;
    if (!g.columns.listMode) return g.rowHeight;
    const h = g.opts.listView?.rowHeight;
    return typeof h === 'number' && h > 0 ? Math.round(h) : g.rowHeight * 3;
  }

  /** `getRowHeight`, which sizes table rows, not cards. */
  private get rowHeightFn() {
    return this.g.columns.listMode ? undefined : this.g.opts.getRowHeight;
  }

  /** True when any column grows rows to fit its content. */
  get auto(): boolean {
    return this.g.columns.displayed.some((c) => c.def.autoHeight);
  }

  /** `asking`, kept for the displayed columns it was worked out for. */
  private askingFor: { displayed: unknown; list: Asking<T>[] } | null = null;

  /** The displayed columns whose module asks for row heights (`contributes.rowHeights`). */
  private get asking(): Asking<T>[] {
    const { g } = this;
    if (!g.namedRowHeights.size || g.columns.listMode) return [];
    const displayed = g.columns.displayed;
    if (this.askingFor?.displayed === displayed) return this.askingFor.list;
    const list: Asking<T>[] = [];
    for (const col of displayed) {
      const name = col.def.renderer;
      const fn = typeof name === 'string' ? g.namedRowHeights.get(name) : undefined;
      if (fn) list.push({ col, fn });
    }
    this.askingFor = { displayed, list };
    return list;
  }

  /** True when rows may differ in height. */
  get variable(): boolean {
    return (
      !!this.rowHeightFn ||
      this.asking.length > 0 ||
      this.fixed.size > 0 ||
      this.auto ||
      this.g.details.anyOpen ||
      this.listGroups
    );
  }

  /** List view of grouped rows: group rows keep the table's row height, not a card's. */
  private get listGroups(): boolean {
    const { g } = this;
    return g.columns.listMode && g.hierarchical && !g.rows.isTree;
  }

  /** Sets (or with null clears) a row's own height. */
  set(node: RowNode<T>, height: number | null): void {
    if (height === null || !(height > 0)) this.fixed.delete(node);
    else this.fixed.set(node, Math.round(height));
    this.stamp++;
  }

  /** Records a measured content height. Returns true when it changed. */
  measure(node: RowNode<T>, height: number): boolean {
    if (this.measured.get(node) === height) return false;
    this.measured.set(node, height);
    this.stamp++;
    return true;
  }

  /** Forgets measured and set heights. */
  reset(): void {
    this.fixed.clear();
    this.measured = new WeakMap();
    this.stamp++;
  }

  /** Forces the table to be rebuilt (options changed). */
  invalidate(): void {
    this.stamp++;
  }

  /** The height a node asks for, before measuring. */
  private wanted(node: RowNode<T>, asking = this.asking): number {
    const own = this.fixed.get(node);
    if (own !== undefined) return own;
    if (node.group && this.g.columns.listMode) return this.g.rowHeight;
    const fn = this.rowHeightFn;
    const h = fn && !node.loading ? fn({ data: node.data, node }) : undefined;
    let out = h && h > 0 ? Math.round(h) : this.base;
    // a module's column (the scheduler's stacked events) may need the row taller
    if (!node.group && !node.loading)
      for (const a of asking) {
        const need = a.fn(this.g, a.col, node);
        if (need && need > out) out = Math.round(need);
      }
    return out;
  }

  private ensure(): number[] {
    const { g } = this;
    if (!this.variable) {
      this.tops = [];
      this.built = null;
      return this.tops;
    }
    const data = g.rows.dataVersion;
    const auto = this.auto;
    const base = this.base;
    const asking = this.asking;
    const askingKey = asking.map((a) => a.col.colId).join('\u0000');
    const b = this.built;
    if (
      b &&
      b.display === g.display &&
      b.stamp === this.stamp &&
      b.data === data &&
      b.auto === auto &&
      b.base === base &&
      b.asking === askingKey
    )
      return this.tops;
    const rows = g.display.rows;
    const tops = new Array<number>(rows.length + 1);
    let y = 0;
    for (let i = 0; i < rows.length; i++) {
      tops[i] = y;
      let h = this.wanted(rows[i], asking);
      if (auto) h = Math.max(h, this.measured.get(rows[i]) ?? 0);
      y += h + this.g.details.height(rows[i]);
    }
    tops[rows.length] = y;
    this.tops = tops;
    this.built = { display: g.display, stamp: this.stamp, data, auto, base, asking: askingKey };
    return tops;
  }

  /** Top of a display row; `top(rowCount)` is the total height. */
  top(index: number): number {
    const tops = this.ensure();
    if (!tops.length) return index * this.base;
    const n = tops.length - 1;
    if (index <= 0) return 0;
    return index >= n ? tops[n] + (index - n) * this.base : tops[index];
  }

  heightOf(index: number): number {
    return this.top(index + 1) - this.top(index);
  }

  /** Height of a row's cells: the row without its detail panel. */
  cellHeight(index: number): number {
    const node = this.g.display.rows[index];
    return this.heightOf(index) - (node ? this.g.details.height(node) : 0);
  }

  /** Bottom of a row's cells (above its detail panel). */
  bottom(index: number): number {
    return this.top(index) + this.cellHeight(index);
  }

  get total(): number {
    return this.top(this.g.display.rows.length);
  }

  /** Display row at a height in the body, clamped to the rows. */
  indexAt(y: number): number {
    const n = this.g.display.rows.length;
    if (!n) return 0;
    const tops = this.ensure();
    if (!tops.length) return Math.max(0, Math.min(n - 1, Math.floor(y / this.base)));
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (tops[mid] <= y) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }
}
