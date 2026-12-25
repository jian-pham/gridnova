import type { Column } from '../model/ColumnModel';
import type { RowDropPosition, RowDropTargetOptions, RowNode } from '../types';
import type { GridCore } from '../core/GridCore';
import { el } from '../ui/elements';

/** How far, in CSS pixels, the pointer goes past a zone border before the drop changes. */
const HOLD = 4;

/** How long, in milliseconds, the pointer rests on a closed parent before it opens. */
const OPEN_DELAY = 500;

const pixelRatio = (): number => window.devicePixelRatio || 1;

/** The drop line's thickness in CSS pixels: about 1.5, in whole device pixels. */
function lineSize(): number {
  const dpr = pixelRatio();
  return Math.max(1, Math.round(1.5 * dpr)) / dpr;
}

interface Drop<T> {
  target: RowNode<T>;
  position: RowDropPosition;
}

function sameDrop<T>(a: Drop<T> | null, b: Drop<T>): boolean {
  return !!a && a.target === b.target && a.position === b.position;
}

/** What the pointer is over: a drop, a row the dragged rows cannot go to, or neither. */
interface Aim<T> {
  drop: Drop<T> | null;
  /** The row under the pointer, where it is below a dragged row: rows cannot go inside themselves. */
  blocked?: RowNode<T>;
}

/** Somewhere else rows can be dropped: another grid, or any element. */
interface DropTarget<T> {
  el: HTMLElement;
  /** Set when the target is another grid. */
  grid?: GridCore<unknown>;
  options: RowDropTargetOptions<T>;
}

/**
 * Dragging rows by their handle (`column.rowDrag`): a line shows where they will go, or the
 * row they will go into is filled (tree data). With tree data the line starts at the level
 * the rows get, and their new parent is tinted. A red fill marks a row they cannot go to; a
 * closed parent opens when the pointer rests on it. A label at the pointer names the rows and
 * says the same in words. Esc cancels.
 */
export class RowDragHandler<T> {
  private nodes: RowNode<T>[] | null = null;
  private drop: Drop<T> | null = null;
  private marker: HTMLElement | null = null;
  /** Tints the row that becomes the parent of rows dropped at the line. */
  private parentMarker: HTMLElement | null = null;
  private blocked: RowNode<T> | null = null;
  /** The label at the pointer: the rows' name, and what a drop here does. */
  private ghost: HTMLElement | null = null;
  /** The column whose handle was pressed: its text names rows outside tree data. */
  private handleCol: Column<T> | undefined;
  /** The closed parent under the pointer, about to open. */
  private opening: { node: RowNode<T>; timer: ReturnType<typeof setTimeout> } | null = null;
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
    g.listeners.on<MouseEvent>(document, 'mousemove', (e) => {
      // the button was let go where the page could not see it (another window, a screenshot
      // tool): dropping at the next click would move rows the user no longer drags
      if (this.nodes && !(e.buttons & 1)) this.finish(false);
      else this.onMove(e);
    });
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
    this.finish(false); // a drag whose release was missed must not leave its marker behind
    const cell = (e.target as Element).closest<HTMLElement>('.gn-cell');
    this.handleCol = g.columns.displayed[Number(cell?.dataset.c)];
    this.nodes = node.selected ? g.select.selectedNodes().filter((n) => !n.group) : [node];
    this.marker = el('div', 'gn-row-drop', g.frame.body.el);
    this.marker.hidden = true;
    this.parentMarker = el('div', 'gn-row-drop-parent', g.frame.body.el);
    this.parentMarker.hidden = true;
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
      this.blocked = null;
      this.openLater();
      this.showMarker();
      this.showGhost(e);
      out.grid?.rowDrag.showIncoming(e.clientY);
      return;
    }
    if (e.clientY > bottom - edge) s.scrollTop += Math.min(30, e.clientY - (bottom - edge));
    else if (e.clientY < top + edge) s.scrollTop -= Math.min(30, top + edge - e.clientY);
    // inside the grid rows move only in the data's own order
    const aim: Aim<T> = g.canMoveRows ? this.dropAt(e.clientY) : { drop: null };
    this.drop = aim.drop;
    this.blocked = aim.blocked ?? null;
    this.openLater();
    this.showMarker();
    this.showGhost(e);
  }

  /** Opens the closed parent the rows would go into, once the pointer has rested on it. */
  private openLater(): void {
    const { g, drop } = this;
    const node =
      drop?.position === 'inside' && !drop.target.expanded && g.canOpen(drop.target)
        ? drop.target
        : null;
    if (node === (this.opening?.node ?? null)) return;
    if (this.opening) clearTimeout(this.opening.timer);
    this.opening = node && {
      node,
      timer: setTimeout(() => {
        this.opening = null;
        g.view.toggleNode(node, true);
        this.showMarker();
      }, OPEN_DELAY),
    };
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
   * Where rows dropped at a screen height would go, or why they cannot. The drop
   * shown last holds while the pointer is within a few pixels of where it applies, so a
   * pointer resting on the border of two zones does not flip the marker between a line and
   * a box, or on and off, at every pixel it trembles.
   */
  private dropAt(clientY: number): Aim<T> {
    const y = clientY - this.g.frame.body.el.getBoundingClientRect().top;
    const aim = this.dropAtY(y);
    const last = this.drop;
    if (!last || sameDrop(aim.drop, last)) return aim;
    const near = (dy: number) => sameDrop(this.dropAtY(y + dy).drop, last);
    return near(-HOLD) || near(HOLD) ? { drop: last } : aim;
  }

  /** The drop at a height in the body, whatever was shown before. */
  private dropAtY(y: number): Aim<T> {
    const { g } = this;
    const rows = g.display.rows;
    if (!rows.length) return { drop: null };
    const index = g.heights.indexAt(y);
    const frac = Math.max(0, Math.min(1, (y - g.heights.top(index)) / g.heights.heightOf(index)));
    let target = rows[index];
    if (!target || target.group || target.loading) return { drop: null };
    const hovered = target;
    let position: RowDropPosition;
    if (g.rows.isTree) position = frac < 0.25 ? 'before' : frac > 0.75 ? 'after' : 'inside';
    else position = frac < 0.5 ? 'before' : 'after';
    // below an open parent the line sits above its first child: that is where the rows go
    if (position === 'after' && target.expanded && target.children?.length) {
      target = target.children[0];
      position = 'before';
    }
    const moving = new Set(this.nodes);
    // over a dragged row itself nothing would change; below one the drop is refused
    if (moving.has(hovered)) return { drop: null };
    for (let n = hovered.parent; n; n = n.parent)
      if (moving.has(n)) return { drop: null, blocked: hovered };
    if (moving.has(target)) return { drop: null }; // already the first child
    return { drop: { target, position } };
  }

  private showMarker(): void {
    const m = this.marker;
    const p = this.parentMarker;
    if (!m || !p) return;
    const { rows } = this.g.display;
    const d = this.drop;
    const box = this.blocked ?? (d?.position === 'inside' ? d.target : null);
    const index = box ? rows.indexOf(box) : d ? rows.indexOf(d.target) : -1;
    const parent = !box && d?.target.parent ? rows.indexOf(d.target.parent) : -1;
    p.hidden = index < 0 || parent < 0;
    if (!p.hidden) this.placeBox(p, parent);
    m.hidden = index < 0;
    if (index < 0) return;
    m.className = 'gn-row-drop';
    m.classList.toggle('gn-row-drop-inside', !!box);
    m.classList.toggle('gn-row-drop-blocked', !!this.blocked);
    m.classList.toggle('gn-row-drop-level', !box && this.g.rows.isTree);
    if (box) this.placeBox(m, index);
    else {
      this.placeLine(m, this.g.heights.top(index + (d!.position === 'after' ? 1 : 0)));
      m.style.setProperty('--gn-row-drop-at', `${this.levelStart(index)}px`);
    }
  }

  /** Where a tree row's text starts, in pixels from the start edge of the body. */
  private levelStart(index: number): number {
    const body = this.g.frame.body.el;
    const text = body.querySelector(`.gn-row[data-r="${index}"] .gn-cell-tree > .gn-cell-content`);
    if (!text) return 0;
    const a = body.getBoundingClientRect();
    const b = text.getBoundingClientRect();
    return Math.max(0, Math.round(this.g.rtl ? a.right - b.right : b.left - a.left));
  }

  /** Puts a marker over a whole row. */
  private placeBox(box: HTMLElement, index: number): void {
    const { heights } = this.g;
    const top = this.snap(heights.top(index));
    box.style.top = `${top}px`;
    box.style.height = `${this.snap(heights.top(index) + heights.heightOf(index)) - top}px`;
  }

  /** What names a row in the label: its text in the tree column, or beside the handle. */
  private nameOf(node: RowNode<T>): string {
    const { g } = this;
    const col = (g.rows.isTree && g.treeColumn) || this.handleCol;
    return col?.isData ? g.view.textOf(col, node) : '';
  }

  /** What a drop here does, in words; empty where it does nothing. */
  private dropText(): string {
    const { g, drop } = this;
    if (this.blocked) return g.text('rowDropBlocked');
    if (!drop) return '';
    const row = this.nameOf(drop.target);
    if (!row) return ''; // an unnamed row: the marker alone has to do
    if (drop.position === 'inside') return g.text('rowDropInside', { row });
    const before = drop.position === 'before';
    const parent = drop.target.parent && this.nameOf(drop.target.parent);
    return parent
      ? g.text(before ? 'rowDropBeforeIn' : 'rowDropAfterIn', { row, parent })
      : g.text(before ? 'rowDropBefore' : 'rowDropAfter', { row });
  }

  private showGhost(e: MouseEvent): void {
    const { g, nodes } = this;
    if (!nodes) return;
    if (!this.ghost) {
      this.ghost = el('div', 'gn-drag-ghost gn-row-drag-ghost', document.body);
      this.ghost.dir = g.rtl ? 'rtl' : 'ltr';
      this.ghost.setAttribute('aria-hidden', 'true');
      el('div', 'gn-row-drag-name', this.ghost).textContent =
        nodes.length === 1
          ? this.nameOf(nodes[0])
          : g.text('rowDropCount', { count: g.announcer.number(nodes.length) });
      el('div', 'gn-row-drag-action', this.ghost);
    }
    const { ghost } = this;
    const [name, action] = ghost.children as unknown as HTMLElement[];
    action.textContent = this.dropText();
    ghost.hidden = !name.textContent && !action.textContent;
    ghost.classList.toggle('gn-row-drag-refused', !!this.blocked);
    g.root.classList.toggle('gn-row-drag-refused', !!this.blocked);
    // beside the pointer, and kept inside the window
    const x = g.rtl ? e.clientX - 14 - ghost.offsetWidth : e.clientX + 14;
    const max = document.documentElement.clientWidth - ghost.offsetWidth - 4;
    ghost.style.left = `${Math.max(4, Math.min(x, max))}px`;
    const below = e.clientY + 18;
    const fits = below + ghost.offsetHeight <= window.innerHeight;
    ghost.style.top = `${fits ? below : e.clientY - 10 - ghost.offsetHeight}px`;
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
    const { drop, blocked } = this;
    const over = this.over;
    const event = this.lastEvent;
    this.leave();
    this.nodes = null;
    this.drop = null;
    this.openLater(); // no drop: stops the timer
    this.lastEvent = null;
    this.marker?.remove();
    this.marker = null;
    this.parentMarker?.remove();
    this.parentMarker = null;
    this.ghost?.remove();
    this.ghost = null;
    this.blocked = null;
    this.g.root.classList.remove('gn-row-dragging', 'gn-row-drag-refused');
    if (!apply) return;
    if (over && event) this.dropOn(over, nodes, event);
    else if (drop) this.g.data.moveRows(nodes, drop.target, drop.position);
    else if (blocked) this.g.frame.refused();
  }
}
