import type { RowNode } from '../types';
import type { GridCore } from '../core/GridCore';
import type { Column } from '../model/ColumnModel';

const DEFAULT_HEIGHT = 240;
/** Responsive details: padding of the panel, and one line per hidden column (a guess). */
const PANEL_PADDING = 24;
const LINE_HEIGHT = 26;

/** Master–detail: which rows are open, and how tall their detail panels are. */
export class DetailService<T> {
  private readonly open = new Set<RowNode<T>>();
  /** Content heights of `detailHeight: 'auto'` panels. */
  private measured = new WeakMap<RowNode<T>, number>();
  private toggleCache: { displayed: unknown; col: Column<T> | undefined } | null = null;

  constructor(private readonly g: GridCore<T>) {}

  /** Panels exist: `detailRenderer`, or `responsive` hiding some column. */
  get enabled(): boolean {
    return !!this.g.opts.detailRenderer || this.g.adaptive.active;
  }

  /** Whether panels fit their content: `detailHeight: 'auto'`, or responsive details. */
  get autoHeight(): boolean {
    return this.g.opts.detailHeight === 'auto' || this.g.adaptive.active;
  }

  /** Whether a row has `detailRenderer` content (it may also have responsive details). */
  hasContent(node: RowNode<T>): boolean {
    if (!this.g.opts.detailRenderer || node.group || node.loading) return false;
    return this.g.opts.isRowMaster?.(node.data) ?? true;
  }

  /** Forgets measured heights: what the panels hold changed. */
  forgetHeights(): void {
    this.measured = new WeakMap();
  }

  /** True when some row has its detail open. */
  get anyOpen(): boolean {
    return this.enabled && this.open.size > 0;
  }

  /** True when a row can show a detail panel. */
  isMaster(node: RowNode<T>): boolean {
    if (!this.enabled || node.group || node.loading) return false;
    // the values of columns hidden for lack of room open under every data row
    if (this.g.adaptive.active && !node.pinned) return true;
    return this.hasContent(node);
  }

  isOpen(node: RowNode<T>): boolean {
    return this.open.has(node) && this.isMaster(node);
  }

  /** The column that shows the open / close toggle. */
  get toggleColumn(): Column<T> | undefined {
    const displayed = this.g.columns.displayed;
    if (this.toggleCache?.displayed !== displayed) {
      const col =
        displayed.find((c) => c.special === 'expand') ??
        displayed.find((c) => c.def.detailToggle) ??
        displayed.find((c) => c.isData && !c.special);
      this.toggleCache = { displayed, col };
    }
    return this.toggleCache.col;
  }

  /** Height of a row's detail panel; 0 when it is closed. */
  height(node: RowNode<T>): number {
    if (!this.open.size || !this.isOpen(node)) return 0;
    const h = this.g.opts.detailHeight;
    if (this.g.adaptive.active) {
      const measured = this.measured.get(node);
      if (measured !== undefined) return measured;
      // a guess until the panel is measured: a line per hidden column, and the content
      const lines = PANEL_PADDING + this.g.adaptive.hidden.length * LINE_HEIGHT;
      return lines + (this.hasContent(node) ? this.contentHeight(node) : 0);
    }
    if (h === 'auto') return this.measured.get(node) ?? DEFAULT_HEIGHT;
    return this.contentHeight(node);
  }

  /** Height of the `detailRenderer` content: `detailHeight`, or the default. */
  contentHeight(node: RowNode<T>): number {
    const h = this.g.opts.detailHeight;
    if (h === 'auto') return DEFAULT_HEIGHT;
    const v = typeof h === 'function' ? h({ data: node.data, node }) : h;
    return v && v > 0 ? Math.round(v) : DEFAULT_HEIGHT;
  }

  /** Records the content height of an auto-height panel. Returns true when it changed. */
  measure(node: RowNode<T>, height: number): boolean {
    if (!this.autoHeight || this.measured.get(node) === height) return false;
    this.measured.set(node, height);
    this.g.heights.invalidate();
    return true;
  }

  /** Opens or closes a row's detail (toggles it without `open`). Returns the new state. */
  set(node: RowNode<T>, open?: boolean): boolean {
    const { g } = this;
    if (!this.isMaster(node)) return false;
    const now = open ?? !this.open.has(node);
    if (now === this.open.has(node)) return now;
    if (now) this.open.add(node);
    else this.open.delete(node);
    g.heights.invalidate();
    g.renderer.redrawBody();
    g.events.emit('rowDetailToggled', { node, open: now });
    return now;
  }

  /** Opens or closes every master row (closing also forgets rows no longer in the data). */
  setAll(open: boolean): void {
    const { g } = this;
    if (open) {
      for (const n of g.rows.allNodes()) if (this.isMaster(n)) this.open.add(n);
    } else this.open.clear();
    g.heights.invalidate();
    g.renderer.redrawBody();
  }

  /** Opens exactly these rows (restoring a saved state); the caller redraws. */
  setOpenIds(ids: string[]): void {
    this.open.clear();
    for (const id of ids) {
      const node = this.g.rows.get(id);
      if (node && this.isMaster(node)) this.open.add(node);
    }
    this.g.heights.invalidate();
  }

  /** Rows with an open detail, in data order. */
  openNodes(): RowNode<T>[] {
    return this.g.rows.allNodes().filter((n) => this.isOpen(n));
  }
}
