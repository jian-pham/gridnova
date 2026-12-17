import type { RowNode } from '../types';
import type { GridCore } from '../core/GridCore';
import { PANES, type Pane } from './Frame';
import { createCell } from './CellView';
import { clear, el } from './elements';

/** One row of the sticky stack: a display row index, where it is drawn and how tall. */
interface StickyItem {
  index: number;
  /** Top inside the stack, in pixels; less than the slot when the next group pushes it up. */
  y: number;
  height: number;
}

/** For each display row: the row of its parent (or -1), and the last row under it. */
interface Links {
  display: unknown;
  parent: Int32Array;
  end: Int32Array;
}

/**
 * `stickyGroupRows`: while the rows of an open group (or tree parent) scroll under the header,
 * its group row stays pinned there, with the rows of its parents stacked above it. The rows
 * are copies drawn over the body (the real rows stay where they are, so this layer is hidden
 * from assistive technology); a click on one collapses its group.
 */
export class StickyGroupRows<T> {
  private items: StickyItem[] = [];
  private key = '';
  private dirty = true;
  private links: Links | null = null;

  constructor(private readonly g: GridCore<T>) {}

  get enabled(): boolean {
    return !!this.g.opts.stickyGroupRows && this.g.hierarchical;
  }

  /** The rows changed: draw the stack again on the next render. */
  invalidate(): void {
    this.dirty = true;
  }

  /** Display indexes of the rows in the stack, outermost first. */
  get indexes(): number[] {
    return this.items.map((i) => i.index);
  }

  attach(): void {
    const { g } = this;
    const layer = g.frame.stickyGroups.el;
    // keep the focus and the range where they are: this layer is not part of the body
    g.listeners.on<MouseEvent>(layer, 'mousedown', (e) => e.preventDefault());
    g.listeners.on<MouseEvent>(layer, 'click', (e) => {
      const row = (e.target as Element).closest?.<HTMLElement>('.gn-row');
      if (row?.dataset.r) this.collapse(Number(row.dataset.r));
    });
  }

  /**
   * Collapses the group of a sticky row. The body first scrolls so the real group row sits
   * where its copy was, so the rows after the group move up under it.
   */
  private collapse(index: number): void {
    const { g } = this;
    const node = g.display.rows[index];
    if (!node) return;
    g.frame.scroller.scrollTop = Math.max(0, g.heights.top(index) - this.cover(index));
    g.view.toggleNode(node, false);
  }

  /** Height of the sticky rows that would cover the rows above `index` when it is at the top. */
  cover(index: number): number {
    if (!this.enabled) return 0;
    const { parent } = this.ensureLinks();
    let h = 0;
    for (let p = parent[index] ?? -1; p >= 0; p = parent[p]) h += this.g.heights.cellHeight(p);
    return h;
  }

  private ensureLinks(): Links {
    const rows = this.g.display.rows;
    if (this.links?.display === this.g.display) return this.links;
    const n = rows.length;
    const parent = new Int32Array(n).fill(-1);
    const end = new Int32Array(n);
    const open: number[] = [];
    for (let i = 0; i < n; i++) {
      const level = rows[i].level;
      while (open.length && rows[open[open.length - 1]].level >= level) end[open.pop()!] = i - 1;
      if (open.length) parent[i] = open[open.length - 1];
      open.push(i);
    }
    for (const i of open) end[i] = n - 1;
    this.links = { display: this.g.display, parent, end };
    return this.links;
  }

  /** A row that can stick: an open group row or tree parent. */
  private sticks(node: RowNode<T> | undefined): boolean {
    return !!node && node.expanded && (!!node.group || !!node.children?.length);
  }

  /** The rows to show, for the current scroll position. */
  private compute(): StickyItem[] {
    const { g } = this;
    const rows = g.display.rows;
    if (!this.enabled || !rows.length) return [];
    const { heights } = g;
    const { parent, end } = this.ensureLinks();
    const s = g.frame.scroller.scrollTop;
    const out: StickyItem[] = [];
    let cum = 0;
    for (let depth = 0; depth < 32; depth++) {
      const at = heights.indexAt(s + cum);
      // the row under the stack, its parents outermost first, and itself when it can stick
      const chain: number[] = [];
      for (let p = parent[at]; p >= 0; p = parent[p]) chain.unshift(p);
      if (this.sticks(rows[at])) chain.push(at);
      const index = chain[depth];
      if (index === undefined || !this.sticks(rows[index])) break;
      // the row under the stack belongs to another group than the stack above
      if (out.some((item, k) => item.index !== chain[k])) break;
      // still in its own place, fully in view
      if (heights.top(index) >= s + cum) break;
      const height = heights.cellHeight(index);
      // the end of the group pushes its row up, so the next group's row takes the place
      const bottom = heights.top(end[index] + 1) - s;
      const y = Math.min(cum, bottom - height);
      out.push({ index, y, height });
      cum = y + height;
      if (cum <= 0) break;
    }
    return out;
  }

  render(): void {
    const { g } = this;
    const set = g.frame.stickyGroups;
    const items = this.compute();
    this.items = items;
    if (!items.length) {
      if (this.key !== '') {
        for (const p of PANES) {
          g.mounts.disposeWithin(set[p]);
          clear(set[p]);
        }
        this.key = '';
      }
      set.el.style.display = 'none';
      return;
    }
    const [c0, c1] = g.frame.visibleCenterRange();
    const key = `${items.map((i) => `${i.index}:${i.height}`).join(',')}|${c0}:${c1}`;
    if (this.dirty || key !== this.key) this.draw(items, c0, c1);
    this.key = key;
    this.dirty = false;
    const height = Math.max(...items.map((i) => i.y + i.height));
    set.el.style.display = '';
    set.el.style.top = `${g.frame.bodyTop}px`;
    set.el.style.height = `${height}px`;
    // takes no room in the flow: the body starts where it would without the layer
    set.el.style.marginBottom = `${-height}px`;
    for (const p of PANES) {
      set[p].style.height = `${height}px`;
      set[p].querySelectorAll<HTMLElement>(':scope > .gn-row').forEach((row, i) => {
        row.style.transform = `translateY(${items[i].y}px)`;
      });
    }
  }

  private draw(items: StickyItem[], c0: number, c1: number): void {
    const { g } = this;
    const set = g.frame.stickyGroups;
    const rows = g.display.rows;
    const offsets: Record<Pane, number> = {
      left: 0,
      center: g.columns.centerStart,
      right: g.columns.centerStart + g.columns.panes.center.length,
    };
    for (const p of PANES) {
      const pane = set[p];
      g.mounts.disposeWithin(pane);
      clear(pane);
      const cols = g.columns.panes[p];
      if (!cols.length) continue;
      for (const item of items) {
        const node = rows[item.index];
        let cls = `gn-row gn-row-sticky gn-level-${node.level}`;
        if (node.group) cls += ' gn-row-group';
        const extra = g.opts.rowClass?.(node);
        if (extra) cls += ` ${extra}`;
        const row = el('div', cls, pane);
        row.dataset.r = String(item.index);
        row.dataset.rowId = String(node.id);
        row.style.height = `${item.height}px`;
        row.style.width = `${g.columns.widths[p]}px`;
        if (item.height !== g.heights.base)
          row.style.setProperty('--gn-row-height', `${item.height}px`);
        const from = p === 'center' ? c0 : 0;
        const to = p === 'center' ? c1 : cols.length;
        for (let i = from; i < to; i++) {
          row.appendChild(createCell(g, node, cols[i], item.index, offsets[p] + i));
        }
      }
    }
  }
}
