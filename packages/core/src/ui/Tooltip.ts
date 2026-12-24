import type { GridCore } from '../core/GridCore';
import { el, placeFixed } from './elements';
import { presenceText } from './CellView';

let tipId = 0;

/** What a tooltip shows, and whether it is a validation message or a cell note. */
interface TipContent {
  text: string;
  error: boolean;
  note?: boolean;
}

/**
 * One tooltip for the whole grid: cell tooltips (`tooltip` on a column), header tooltips
 * (`headerTooltip`, or the header text when it is cut off) and validation messages.
 * Shown after `tooltipDelay` on hover, at once when moving from one tooltip to the next,
 * and for an invalid cell when it gets the keyboard focus.
 */
export class Tooltip<T> {
  private tip: HTMLElement | null = null;
  private anchor: HTMLElement | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Until this time a new tooltip shows without the delay. */
  private warmUntil = 0;
  private readonly id = `gn-tooltip-${++tipId}`;

  constructor(private readonly g: GridCore<T>) {}

  attach(): void {
    const { g } = this;
    const hide = () => this.hide();
    g.listeners.on<MouseEvent>(g.root, 'mouseover', (e) => this.onOver(e));
    g.listeners.on(g.root, 'mouseleave', hide);
    g.listeners.on(g.root, 'mousedown', hide);
    g.listeners.on(g.root, 'wheel', hide, { passive: true });
    g.listeners.on(g.frame.scroller, 'scroll', hide, { passive: true });
    g.listeners.on(window, 'blur', hide);
    // Escape dismisses it without moving the pointer (WCAG 1.4.13)
    g.listeners.on<KeyboardEvent>(g.root.ownerDocument, 'keydown', (e) => {
      if (e.key === 'Escape' && this.anchor) hide();
    });
    g.events.on('editStart', hide);
    // an invalid cell tells its message when the keyboard reaches it
    g.events.on('focusChanged', () => {
      const f = g.selection.focus;
      if (!f) return;
      // with the keyboard elsewhere only the tooltip of the cell left behind goes
      const here = g.root.ownerDocument.activeElement === g.grid;
      const cell = here ? g.body.visibleCell(f.rowIndex, f.colIndex) : null;
      const content = cell && this.contentOf(cell);
      if (cell && content?.error) this.show(cell, content);
      else if (this.anchor && !this.anchor.isConnected) this.hide();
      else if (this.anchor?.classList.contains('gn-cell')) this.hide();
    });
  }

  private onOver(e: MouseEvent): void {
    const target = e.target as Element;
    const anchor = target.closest?.<HTMLElement>('.gn-cell, .gn-header-leaf');
    if (anchor === this.anchor && (this.tip || this.timer)) return;
    if (
      target.closest(
        '.gn-resize, .gn-header-tool, .gn-editor, .gn-menu, .gn-filter-menu, .gn-note-editor',
      )
    ) {
      this.hide();
      return;
    }
    this.hide();
    if (!anchor || !this.g.owns(anchor)) return;
    this.anchor = anchor;
    const delay = Date.now() < this.warmUntil ? 0 : (this.g.opts.tooltipDelay ?? 500);
    const run = () => {
      this.timer = null;
      if (this.anchor !== anchor || !anchor.isConnected || this.g.editing.current) return;
      const content = this.contentOf(anchor);
      if (content) this.show(anchor, content);
    };
    if (delay <= 0) run();
    else this.timer = setTimeout(run, delay);
  }

  /** The tooltip of a body cell or a header cell, or null when it has none. */
  contentOf(anchor: HTMLElement): TipContent | null {
    const { g } = this;
    if (anchor.classList.contains('gn-header-leaf')) {
      const col = g.columns.get(anchor.dataset.colId ?? '');
      if (col?.special === 'status') return { text: g.text('rowStateHeader'), error: false };
      if (!col || col.special) return null;
      if (col.def.headerTooltip) return { text: col.def.headerTooltip, error: false };
      const label = anchor.querySelector<HTMLElement>('.gn-header-label');
      return label && overflows(label) ? { text: col.header, error: false } : null;
    }
    const hit = g.body.cellAt(anchor);
    if (!hit) return null;
    const node = g.display.rows[hit.rowIndex];
    const col = g.columns.displayed[hit.colIndex];
    if (col?.special === 'status' && node && !node.group && node.state !== 'normal') {
      const key = (
        { added: 'rowStateAdded', changed: 'rowStateChanged', deleted: 'rowStateDeleted' } as const
      )[node.state];
      return { text: g.text(key), error: false };
    }
    if (!node || !col || col.special) return null;
    const err = node.errors?.[col.colId];
    if (err) return { text: err, error: true };
    const conflict = node.conflicts?.[col.colId];
    if (conflict) {
      const params = g.cellParams(node, col, hit.rowIndex);
      const server = col.format(
        conflict.server,
        { ...params, value: conflict.server },
        g.opts.locale,
      );
      return { text: g.text('cellConflict', { value: server }), error: false };
    }
    const people = g.presence.at(node, col.colId);
    if (people.length) return { text: presenceText(g, people), error: false };
    // a note says more than the column's tooltip, which is often the value again
    const note = g.notes.of(node, col.colId);
    if (note !== null) return { text: note, error: false, note: true };
    const how = col.def.tooltip;
    if (!how || node.group) return null;
    const params = g.cellParams(node, col, hit.rowIndex);
    let text: string | null | undefined;
    if (typeof how === 'function') text = how(params);
    else if (
      how === true ||
      overflows(anchor.querySelector<HTMLElement>('.gn-cell-content') ?? anchor)
    )
      text = col.format(params.value, params, g.opts.locale);
    return text ? { text, error: false } : null;
  }

  private show(anchor: HTMLElement, content: TipContent): void {
    const { g } = this;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.anchor && this.anchor !== anchor) this.anchor.removeAttribute('aria-describedby');
    this.anchor = anchor;
    const tip = (this.tip ??= el('div', 'gn-tooltip', g.root));
    tip.id = this.id;
    tip.setAttribute('role', 'tooltip');
    tip.classList.toggle('gn-tooltip-error', content.error);
    tip.classList.toggle('gn-tooltip-note', !!content.note);
    tip.textContent = content.text;
    anchor.setAttribute('aria-describedby', this.id);
    this.place(anchor, tip);
    this.warmUntil = Number.POSITIVE_INFINITY;
  }

  /** Below the anchor, or above it when there is no room; inside the window. */
  private place(anchor: HTMLElement, tip: HTMLElement): void {
    const a = anchor.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = document.documentElement.clientHeight || window.innerHeight;
    let top = a.bottom + 4;
    if (top + t.height > vh - 4 && a.top - t.height - 4 >= 4) top = a.top - t.height - 4;
    const left = Math.max(4, Math.min(a.left, vw - t.width - 4));
    placeFixed(tip, left, top);
  }

  /**
   * Shows the message of the invalid cell the grid just took the user to, as after a refused
   * save, when the keyboard is not in the grid (the save button has it). Waits a frame:
   * scrolling to the cell would hide a tooltip shown earlier. `text` is a message that is not
   * the cell's own, such as one about the whole row.
   */
  showErrorAt(rowIndex: number, colIndex: number, text?: string): void {
    const { g } = this;
    requestAnimationFrame(() => {
      const f = g.selection.focus;
      // the user moved on in the meantime
      if (g.destroyed || f?.rowIndex !== rowIndex || f.colIndex !== colIndex) return;
      const cell = g.body.visibleCell(rowIndex, colIndex);
      const content = cell && (text ? { text, error: true } : this.contentOf(cell));
      if (cell && content?.error) this.show(cell, content);
    });
  }

  /**
   * Shows a validation message on an element after the next frame (moving to it may scroll),
   * as for a row that full-row editing refused to save. `stillWanted` is asked again then.
   */
  showMessageAt(anchor: HTMLElement, text: string, stillWanted: () => boolean): void {
    requestAnimationFrame(() => {
      if (this.g.destroyed || !anchor.isConnected || !stillWanted()) return;
      this.show(anchor, { text, error: true });
    });
  }

  hide(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.tip) {
      this.tip.remove();
      this.tip = null;
      this.warmUntil = Date.now() + 300; // the next tooltip shows at once
    }
    this.anchor?.removeAttribute('aria-describedby');
    this.anchor = null;
  }

  /** The tooltip on screen: its text, or null. For tests and wrappers. */
  get text(): string | null {
    return this.tip?.textContent ?? null;
  }
}

/** True when an element's text is cut off. */
function overflows(node: HTMLElement): boolean {
  return node.scrollWidth > node.clientWidth + 1;
}
