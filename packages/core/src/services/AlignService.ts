import type { GridCore } from '../core/GridCore';
import type { Grid } from '../api/Grid';
import type { Column } from '../model/ColumnModel';
import type { RowData } from '../types';

/** What this service reads of a peer's columns: none of it depends on the row type. */
type LaidOut = Pick<Column<unknown>, 'colId' | 'width' | 'hidden' | 'pinned' | 'special'>;

/** The side of an aligned service that its peers call. */
interface AlignLink {
  readonly peers: Set<AlignPeer>;
  mark(): void;
  copyFrom(src: AlignPeer): void;
}

/** A peer grid's engine, as seen from here: peers may hold rows of other types. */
interface AlignPeer {
  readonly destroyed: boolean;
  readonly frame: { readonly scroller: HTMLElement };
  readonly columns: { readonly all: readonly LaidOut[] };
  readonly align: AlignLink;
  readonly api: object;
}

/** The engine behind a grid's public API object. */
function coreOf(grid: Grid<RowData>): AlignPeer | undefined {
  // `core` is private to the API object: element access reaches it with its type
  return grid['core'];
}

/**
 * Aligned grids (`alignedGrids`, `setAlignedGrids`): grids that keep their columns lined up.
 * Links go both ways. When a grid's column layout changes (width, order, visibility, pinning,
 * a fit to a new width) its peers copy it for the columns they share by `colId`; horizontal
 * scrolling is copied too. A peer passes a change on to its own peers, so chains work.
 */
export class AlignService<T> implements AlignLink {
  readonly peers = new Set<AlignPeer>();
  /** The layout last sent, so a redraw that changed nothing sends nothing. */
  private last = '';
  /** True while this grid copies another one's layout: it must not send it back. */
  private applying = false;

  constructor(private readonly g: GridCore<T>) {}

  /** Starts copying horizontal scroll to the peers. */
  attach(): void {
    const { g } = this;
    g.listeners.on(g.frame.scroller, 'scroll', () => this.sendScroll(), { passive: true });
  }

  /** The grids this one is aligned with. */
  get grids(): Array<Grid<RowData>> {
    // each peer's API object, whatever its row type (the public type is `GridApi<any>`)
    return [...this.peers].map((p) => p.api as Grid<RowData>);
  }

  /**
   * Replaces the grids this one is aligned with. Joining takes the layout and scroll position
   * of the first grid listed, so a totals grid made after the main grid follows the main grid.
   */
  set(grids: ReadonlyArray<Grid<RowData>>): void {
    for (const p of [...this.peers]) this.unlink(p);
    let first: AlignPeer | undefined;
    for (const grid of grids) {
      const p = coreOf(grid);
      if (!p || p === this.g || p.destroyed) continue;
      this.peers.add(p);
      p.align.peers.add(this.g);
      p.align.mark();
      first ??= p;
    }
    this.mark();
    if (!first || !this.g.started) return;
    this.copyFrom(first);
    this.g.frame.scroller.scrollLeft = first.frame.scroller.scrollLeft;
    // the peers that were not the source take the joined layout too
    this.send(first);
  }

  /** Unlinks this grid from every peer (it is being destroyed). */
  dispose(): void {
    for (const p of [...this.peers]) this.unlink(p);
  }

  private unlink(p: AlignPeer): void {
    this.peers.delete(p);
    p.align.peers.delete(this.g);
    p.align.mark();
    this.mark();
  }

  /** `gn-aligned` on the root reserves the vertical scrollbar's room, so widths line up. */
  mark(): void {
    if (!this.g.destroyed) this.g.root.classList.toggle('gn-aligned', this.peers.size > 0);
  }

  /** Called after every layout of this grid: sends the column layout when it changed. */
  afterLayout(): void {
    if (!this.peers.size || this.applying) return;
    const sig = this.signature();
    if (sig === this.last) return;
    this.last = sig;
    this.send();
  }

  private send(except?: AlignPeer): void {
    for (const p of this.peers) if (p !== except && !p.destroyed) p.align.copyFrom(this.g);
  }

  private sendScroll(): void {
    const left = this.g.frame.scroller.scrollLeft;
    for (const p of this.peers) {
      const s = p.frame.scroller;
      if (!p.destroyed && Math.abs(s.scrollLeft - left) >= 1) s.scrollLeft = left;
    }
  }

  private signature(): string {
    return this.g.columns.all
      .filter((c) => !c.special)
      .map((c) => `${c.colId}:${c.width}:${c.hidden ? 1 : 0}:${c.pinned ?? ''}`)
      .join('|');
  }

  /** Takes the widths, order, visibility and pinning of the columns shared with `src`. */
  copyFrom(src: AlignPeer): void {
    const { g } = this;
    if (this.applying || g.destroyed || !g.started) return;
    const mine = new Map<string, Column<T>>();
    for (const c of g.columns.all) if (!c.special) mine.set(c.colId, c);
    let changed = false;
    const order: Column<T>[] = [];
    for (const s of src.columns.all) {
      const c = s.special ? undefined : mine.get(s.colId);
      if (!c) continue;
      order.push(c);
      if (c.width !== s.width) {
        c.width = s.width;
        c.flexLocked = true; // its own fit or flex must not undo the copied width
        changed = true;
      }
      if (c.hidden !== s.hidden) {
        c.hidden = s.hidden;
        changed = true;
      }
      if (c.pinned !== s.pinned) {
        c.pinned = s.pinned;
        changed = true;
      }
    }
    // shared columns take the source's order, in the places they hold among this grid's columns
    const all = g.columns.all;
    const shared = new Set(order);
    const slots = all.flatMap((c, i) => (shared.has(c) ? [i] : []));
    slots.forEach((slot, k) => {
      if (all[slot] !== order[k]) {
        all[slot] = order[k];
        changed = true;
      }
    });
    if (!changed) return;
    this.applying = true;
    try {
      g.editing.commitQuietly();
      g.columns.refresh();
      g.selection.clamp(g.display.rows.length, g.columns.displayed.length);
      g.renderer.redraw();
      this.last = this.signature();
    } finally {
      this.applying = false;
    }
    // a chain: pass it on to this grid's other peers
    this.send(src);
  }
}
