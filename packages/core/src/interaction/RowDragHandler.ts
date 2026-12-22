import type { RowDropPosition, RowDropTargetOptions, RowNode } from '../types';
import type { GridCore } from '../core/GridCore';
import { el } from '../ui/elements';

/** How far, in CSS pixels, the pointer goes past a zone border before the drop changes. */
const HOLD = 4;

const pixelRatio = (): number => window.devicePixelRatio || 1;

/** The drop line's thickness in CSS pixels: about 2, in whole device pixels. */
function lineSize(): number {
  const dpr = pixelRatio();
  return Math.max(1, Math.round(2 * dpr)) / dpr;
}

interface Drop<T> {
  target: RowNode<T>;
  position: RowDropPosition;
}

function sameDrop<T>(a: Drop<T> | null, b: Drop<T>): boolean {
  return !!a && a.target === b.target && a.position === b.position;
}

/** Somewhere else rows can be dropped: another grid, or any element. */
interface DropTarget<T> {
  el: HTMLElement;
  /** Set when the target is another grid. */
  grid?: GridCore<unknown>;
  options: RowDropTargetOptions<T>;
}

/**
 * Dragging rows by their handle (`column.rowDrag`): a line shows where they will go, or a
 * box around the row they will go into (tree data). Esc cancels.
 */
export class RowDragHandler<T> {
  private nodes: RowNode<T>[] | null = null;
  private drop: Drop<T> | null = null;
  private marker: HTMLElement | null = null;
  private readonly targets: DropTarget<T>[] = [];
  /** The other target under the pointer while dragging. */
  private over: DropTarget<T> | null = null;
  private lastEvent: MouseEvent | null = null;
  /** Line shown in this grid while rows of another grid are dragged over it. */
  private incoming: HTMLElement | null = null;

  constructor(private readonly g: GridCore<T>) {}

  /** True when rows can be dragged out of this grid. */
  get hasTargets(): boolean {
    return this.targets.length > 0;
  }

  /** Lets rows be dropped on another grid or an element. Returns a remover. */
  addTarget(target: DropTarget<T>): () => void {
    this.targets.push(target);
    this.g.renderer.invalidate(); // the handles may appear
    return () => {
      const i = this.targets.indexOf(target);
      if (i >= 0) this.targets.splice(i, 1);
      if (!this.g.destroyed) this.g.renderer.invalidate();
    };
  }

  attach(): void {
    const { g } = this;
    // capture: the handle press must not also start a range selection
    g.listeners.on<MouseEvent>(g.frame.body.el, 'mousedown', (e) => this.onDown(e), {
      capture: true,
    });
    g.listeners.on<MouseEvent>(document, 'mousemove', (e) => this.onMove(e));
    g.listeners.on<MouseEvent>(document, 'mouseup', () => this.finish(true));
    g.listeners.on<KeyboardEvent>(document, 'keydown', (e) => {
      if (this.nodes && e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.finish(false);
      }
    });
  }

  onDown(e: MouseEvent): void {
    const { g } = this;
    if (e.button !== 0 || !g.owns(e.target) || !(e.target as Element).closest('.gn-row-drag'))
      return;
    e.preventDefault();
    e.stopPropagation();
    if (!g.canDragRows) return;
    if (g.editing.current && !g.editing.stop()) return;
    const row = (e.target as Element).closest<HTMLElement>('.gn-row');
    const node = row?.dataset.r ? g.display.rows[Number(row.dataset.r)] : undefined;
    if (!node || node.group || node.loading) return;
    g.grid.focus({ preventScroll: true });
    // a selected row takes the other selected rows along
    this.nodes = node.selected ? g.select.selectedNodes().filter((n) => !n.group) : [node];
    this.marker = el('div', 'gn-row-drop', g.frame.body.el);
    this.marker.hidden = true;
    g.root.classList.add('gn-row-dragging');
  }

  onMove(e: MouseEvent): void {
    if (!this.nodes) return;
    e.preventDefault();
    const { g } = this;
    const s = g.frame.scroller;
    const rect = s.getBoundingClientRect();
    const top = rect.top + g.frame.bodyTop;
    const bottom = rect.bottom - g.frame.bodyBottom - (s.offsetHeight - s.clientHeight);
    // scroll when the pointer nears the top or bottom edge
    const edge = 24;
    this.lastEvent = e;
    const out = this.targetAt(e.clientX, e.clientY);
    if (out !== this.over) {
      this.leave();
      this.over = out;
      out?.el.classList.add('gn-row-drop-over');
    }
    if (out) {
      this.drop = null;
      this.showMarker();
      out.grid?.rowDrag.showIncoming(e.clientY);
      return;
    }
    if (e.clientY > bottom - edge) s.scrollTop += Math.min(30, e.clientY - (bottom - edge));
    else if (e.clientY < top + edge) s.scrollTop -= Math.min(30, top + edge - e.clientY);
    // inside the grid rows move only in the data's own order
    this.drop = g.canMoveRows ? this.dropAt(e.clientY) : null;
    this.showMarker();
  }

  /** The other drop target under a point. */
  private targetAt(x: number, y: number): DropTarget<T> | null {
    for (const t of this.targets) {
      if (!t.el.isConnected || (t.grid && t.grid.destroyed)) continue;
      const r = t.el.getBoundingClientRect();
      if (x >= r.left && x < r.right && y >= r.top && y < r.bottom) return t;
    }
    return null;
  }

  private leave(): void {
    const t = this.over;
    if (!t) return;
    t.el.classList.remove('gn-row-drop-over');
    t.grid?.rowDrag.hideIncoming();
    this.over = null;
  }

  // ------------------------------------------------------------ rows from another grid

  /** Where rows from another grid dropped at a screen height go: `addRows` arguments. */
  incomingPlace(clientY: number): { index: number; parentId?: string; line: number } {
    const { g } = this;
    const rows = g.display.rows;
    const end = { index: -1, line: g.heights.total };
    // sorted or grouped rows have no place to aim at: the rows go at the end
    if (!rows.length || !g.canMoveRows) return end;
    const y = clientY - g.frame.body.el.getBoundingClientRect().top;
    const i = g.heights.indexAt(y);
    const node = rows[i];
    if (!node || node.group || node.loading) return end;
    const after = y - g.heights.top(i) >= g.heights.heightOf(i) / 2;
    const line = g.heights.top(after ? i + 1 : i);
    if (after && node.expanded && node.children?.length)
      return { index: 0, parentId: node.id, line };
    const siblings = node.parent ? node.parent.children! : g.rows.roots;
    return { index: siblings.indexOf(node) + (after ? 1 : 0), parentId: node.parent?.id, line };
  }

  showIncoming(clientY: number): void {
    const line = (this.incoming ??= el('div', 'gn-row-drop', this.g.frame.body.el));
    if (!line.isConnected) this.g.frame.body.el.appendChild(line);
    this.placeLine(line, this.incomingPlace(clientY).line);
  }

  hideIncoming(): void {
    this.incoming?.remove();
    this.incoming = null;
  }

  /** Drops the dragged rows on another target. */
  private dropOn(t: DropTarget<T>, nodes: RowNode<T>[], event: MouseEvent): void {
    const rows = nodes.map((n) => n.data);
    if (t.grid) {
      const place = t.grid.rowDrag.incomingPlace(event.clientY);
      // copies: the rows may stay here (copy, or deleted rows kept until saved)
      const added = t.grid.data.addRows(
        rows.map((r) => ({ ...(r as object) })),
        { index: place.index, parentId: place.parentId },
      );
      if (!added.length) return; // beforeRowsAdd said no
      t.grid.grid.focus({ preventScroll: true });
      if (!t.options.copy) this.g.data.deleteRows(nodes);
    }
    t.options.onDrop?.({ rows, nodes, event });
  }

  /**
   * Where rows dropped at a screen height would go, or null where they cannot. The drop
   * shown last holds while the pointer is within a few pixels of where it applies, so a
   * pointer resting on the border of two zones does not flip the marker between a line and
   * a box, or on and off, at every pixel it trembles.
   */
  private dropAt(clientY: number): Drop<T> | null {
    const y = clientY - this.g.frame.body.el.getBoundingClientRect().top;
    const drop = this.dropAtY(y);
    const last = this.drop;
    if (!last || sameDrop(drop, last)) return drop;
    return sameDrop(this.dropAtY(y - HOLD), last) || sameDrop(this.dropAtY(y + HOLD), last)
      ? last
      : drop;
  }

  /** The drop at a height in the body, whatever was shown before. */
  private dropAtY(y: number): Drop<T> | null {
    const { g } = this;
    const rows = g.display.rows;
    if (!rows.length) return null;
    const index = g.heights.indexAt(y);
    const frac = Math.max(0, Math.min(1, (y - g.heights.top(index)) / g.heights.heightOf(index)));
    let target = rows[index];
    if (!target || target.group || target.loading) return null;
    let position: RowDropPosition;
    if (g.rows.isTree) position = frac < 0.25 ? 'before' : frac > 0.75 ? 'after' : 'inside';
    else position = frac < 0.5 ? 'before' : 'after';
    // below an open parent the line sits above its first child: that is where the rows go
    if (position === 'after' && target.expanded && target.children?.length) {
      target = target.children[0];
      position = 'before';
    }
    const moving = new Set(this.nodes);
    for (let n: RowNode<T> | undefined = target; n; n = n.parent) if (moving.has(n)) return null;
    return { target, position };
  }

  private showMarker(): void {
    const m = this.marker;
    if (!m) return;
    const d = this.drop;
    const index = d ? this.g.display.rows.indexOf(d.target) : -1;
    if (!d || index < 0) {
      m.hidden = true;
      return;
    }
    const { heights } = this.g;
    m.hidden = false;
    m.className = d.position === 'inside' ? 'gn-row-drop gn-row-drop-inside' : 'gn-row-drop';
    if (d.position === 'inside') {
      const top = this.snap(heights.top(index));
      m.style.top = `${top}px`;
      m.style.height = `${this.snap(heights.top(index) + heights.heightOf(index)) - top}px`;
      m.style.setProperty('--gn-row-drop-size', `${lineSize()}px`);
    } else this.placeLine(m, heights.top(index + (d.position === 'after' ? 1 : 0)));
    // the line starts at the drop's tree level
    m.style.left = d.position === 'inside' ? '0' : `${d.target.level * 18}px`;
  }

  /**
   * Puts a drop line on the border of rows at a height in the body, centred on it and on
   * whole device pixels. Placed in CSS pixels, 2px at a display scale of 125% is 2.5 device
   * pixels, and the body itself often starts part way into a pixel, so the line was drawn
   * 2 or 3 pixels thick, sharp or blurred, depending on the row it sat under.
   */
  private placeLine(line: HTMLElement, y: number): void {
    const size = lineSize();
    line.style.top = `${this.snap(y - size / 2)}px`;
    line.style.height = '';
    line.style.setProperty('--gn-row-drop-size', `${size}px`);
  }

  /** A height in the body, moved to the nearest device pixel on the screen. */
  private snap(y: number): number {
    const dpr = pixelRatio();
    const base = this.g.frame.body.el.getBoundingClientRect().top;
    return Math.round((base + y) * dpr) / dpr - base;
  }

  finish(apply: boolean): void {
    const nodes = this.nodes;
    if (!nodes) return;
    const drop = this.drop;
    const over = this.over;
    const event = this.lastEvent;
    this.leave();
    this.nodes = null;
    this.drop = null;
    this.lastEvent = null;
    this.marker?.remove();
    this.marker = null;
    this.g.root.classList.remove('gn-row-dragging');
    if (!apply) return;
    if (over && event) this.dropOn(over, nodes, event);
    else if (drop) this.g.data.moveRows(nodes, drop.target, drop.position);
  }
}
