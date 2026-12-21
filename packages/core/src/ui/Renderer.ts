import type { RowNode } from '../types';
import type { GridCore } from '../core/GridCore';

/** True when two lists of displayed rows show the same rows in the same order. */
function sameRows<T>(a: RowNode<T>[], b: RowNode<T>[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    // group rows may be built again: the same group at the same place is the same row
    if (x !== y && !(x.group && y.group && x.id === y.id && x.total === y.total)) return false;
  }
  return true;
}

/**
 * Decides how much to redraw:
 * - `refresh`: recompute rows (filter, sort, group) and redraw everything
 * - `redraw`: same rows, new layout / header (columns changed)
 * - `invalidate`: same layout, cell contents changed
 * - `paint`: only selection classes changed
 */
export class Renderer<T> {
  private frameId = 0;

  constructor(private readonly g: GridCore<T>) {}

  refresh(): void {
    if (this.g.destroyed) return;
    this.g.editing.commitQuietly();
    // animateRows: where the rows are now, to slide them from there
    this.g.body.snapshot();
    this.g.view.compute();
    this.redraw();
  }

  /**
   * The sort changed: the rows are worked out again, the rows that stay in view keep their
   * elements and the header keeps its cells, only their sort marks change. Rebuilt under the
   * pointer, the header cell would lose its hover look for a moment and blink.
   */
  resort(): void {
    const { g } = this;
    if (g.destroyed) return;
    g.editing.commitQuietly();
    g.body.snapshot();
    g.view.compute();
    if (!this.moveRows([])) return this.redraw();
    g.header.updateSort();
    g.notify('redrawn');
  }

  redraw(): void {
    const { frame, header, body, footer } = this.g;
    // the bars and panels around the body (side panel first) take their room: the columns lay
    // out in what is left
    this.g.notify('beforeLayout');
    frame.layout();
    header.render();
    body.clear();
    this.g.stickyRows.invalidate();
    body.render();
    this.g.pinned.render();
    footer.render();
    this.g.pager.render();
    this.paint();
    frame.updateOverlay();
    // columns may have changed width, order or side: aligned grids follow
    this.g.align.afterLayout();
    this.g.notify('redrawn');
  }

  /** Redraws rows and footer but keeps the header (and the focus in a filter input). */
  redrawBody(): void {
    const { frame, body, footer } = this.g;
    // `responsive` changed the columns: the header follows
    if (frame.layout()) return this.redraw();
    body.clear();
    this.g.stickyRows.invalidate();
    body.render();
    this.g.pinned.render();
    footer.render();
    this.g.pager.render();
    this.paint();
    frame.updateOverlay();
    // columns may have changed width, order or side: aligned grids follow
    this.g.align.afterLayout();
    this.g.notify('redrawn');
  }

  invalidate(): void {
    // rebuilding rows would drop an open editor
    if (this.g.editing.current) this.g.editing.commitQuietly();
    this.g.body.invalidate();
    this.g.stickyRows.invalidate();
    this.g.body.render();
    this.g.footer.render();
    this.paint();
  }

  /** Redraws the rows of the given nodes, and the footer. Used after edits. */
  invalidateRows(nodes: Iterable<RowNode<T>>): void {
    const list = [...nodes];
    const open = this.g.editing.current;
    if (open && list.includes(open.node)) this.g.editing.commitQuietly();
    this.g.body.refreshNodes(list);
    this.g.stickyRows.invalidate();
    this.g.footer.render();
    this.paint();
  }

  /**
   * Redraws the rows of the given nodes (or all rows in view) where they stand, keeping the
   * row and cell elements, and the footer. Used for values pushed from outside
   * (`applyTransaction`, `viewportSource`): rows do not move and an open editor stays.
   */
  updateRows(nodes: Iterable<RowNode<T>> | 'all'): void {
    // an open editor's own cell is left alone, so the editor stays open
    this.g.body.updateNodes(nodes);
    this.g.stickyRows.invalidate();
    this.g.footer.render();
    this.paint();
  }

  /**
   * Works the rows out again (sort, filter, groups, totals). When every row stays where it
   * was, updates the given nodes in place (`updateRows`) and returns true; otherwise
   * redraws as `refresh` does and returns false.
   */
  recomputeInPlace(nodes: Iterable<RowNode<T>> | 'all'): boolean {
    const { g } = this;
    if (g.destroyed) return false;
    const before = g.display.rows;
    g.body.snapshot();
    g.view.compute();
    if (!sameRows(before, g.display.rows)) {
      if (!this.moveRows(nodes)) this.redraw();
      return false;
    }
    this.updateRows(nodes);
    return true;
  }

  /**
   * Rows moved (or came and went) but the columns did not change: the rows that stay in view
   * keep their elements (`BodyView.moveRows`), the header is left alone. False when that
   * cannot be done; nothing was drawn then.
   */
  private moveRows(nodes: Iterable<RowNode<T>> | 'all'): boolean {
    const { g } = this;
    const { frame, body, columns } = g;
    if (!body.canMove) return false;
    const widths = (): string => columns.displayed.map((c) => c.width).join(',');
    const before = widths();
    const displayed = columns.displayed;
    // a column came, went or changed width (`responsive`, a scrollbar): every row is built
    if (frame.layout() || columns.displayed !== displayed || widths() !== before) {
      this.redraw();
      return true;
    }
    body.moveRows(nodes);
    g.stickyRows.invalidate();
    g.pinned.render();
    g.footer.render();
    g.pager.render();
    this.paint();
    frame.updateOverlay();
    return true;
  }

  paint(): void {
    const { g } = this;
    g.body.paint();
    g.header.paint();
    g.stickyRows.render();
    this.checkViewport();
    g.notify('painted');
    if (g.server.active) {
      // a data source loads the blocks of the rows in view
      const [r0, r1] = g.frame.visibleRowRange();
      const offset = g.opts.pagination ? g.state.page * g.state.pageSize : 0;
      g.server.want(r0 + offset, r1 + offset);
    }
    // the open editor moved with the rows: its ring layer follows
    g.editing.ring.update();
  }

  private viewport = '';

  /** Emits `viewportChanged` when the rows in view differ from last time. */
  private checkViewport(): void {
    const { g } = this;
    if (!g.events.has('viewportChanged')) return;
    const rowCount = g.display.rows.length;
    const top = g.frame.scroller.scrollTop;
    const firstRow = g.heights.indexAt(top);
    const bottom = top + g.frame.bodyViewportHeight;
    // the last row that starts above the bottom edge
    const lastRow = Math.max(firstRow, g.heights.indexAt(Math.max(0, bottom - 1)));
    const key = `${firstRow}:${lastRow}:${rowCount}`;
    if (key === this.viewport) return;
    this.viewport = key;
    g.events.emit('viewportChanged', { firstRow, lastRow, rowCount });
  }

  /** Renders rows on the next animation frame (used while scrolling). */
  schedule(): void {
    if (this.frameId) return;
    this.frameId = requestAnimationFrame(() => {
      this.frameId = 0;
      if (this.g.destroyed) return;
      this.g.body.render();
      this.paint();
    });
  }

  dispose(): void {
    cancelAnimationFrame(this.frameId);
  }
}
