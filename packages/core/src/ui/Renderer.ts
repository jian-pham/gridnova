import type { RowNode } from '../types';
import type { GridCore } from '../core/GridCore';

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

  redraw(): void {
    const { frame, header, body, footer } = this.g;
    // the side panel takes its width first: the columns lay out in what is left
    this.g.side.render();
    this.g.toolbar.render();
    this.g.groupPanel.render();
    this.g.sheetBar.render();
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

  paint(): void {
    const { g } = this;
    g.body.paint();
    g.header.paint();
    g.stickyRows.render();
    g.statusBar.render();
    this.checkViewport();
    g.live.check();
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
