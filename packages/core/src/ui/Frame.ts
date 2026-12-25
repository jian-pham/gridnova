import type { GridCore } from '../core/GridCore';
import type { GridIconName } from '../types';
import { addIcon, ICON_VARS, iconUrl, isMaskIcon } from './icons';
import { el } from './elements';
import { updateSelectionCursors } from './cursors';
import { useNative } from './Select';

export type Pane = 'left' | 'center' | 'right';

export const PANES: Pane[] = ['left', 'center', 'right'];

/** How long a shake takes: the animation `gn-shake` in the CSS. */
const SHAKE_MS = 400;

/** A horizontal band (header, body or footer) split into pinned-left, center and pinned-right panes. */
export interface PaneSet {
  el: HTMLElement;
  left: HTMLElement;
  center: HTMLElement;
  right: HTMLElement;
}

/**
 * The grid skeleton and its geometry.
 *
 * ```
 * .gn-root
 *   .gn-scroller            native scrollbars
 *     .gn-content           full width of all columns
 *       .gn-header          sticky top     → left | center | right panes
 *       .gn-pinned-top      sticky rows under the header (pinnedTopRowData)
 *       .gn-sticky-groups   copies of open group rows (stickyGroupRows), no room in the flow
 *       .gn-frozen-rows     the first rows of the body while frozen (freeze panes), sticky
 *       .gn-body            virtual rows   → left | center | right panes
 *       .gn-footer          sticky bottom  → left | center | right panes
 *   .gn-overlay             "no rows" message
 *   .gn-loading             spinner over the body (`loading`)
 * ```
 * Pinned panes use `position: sticky`, so horizontal scroll needs no JavaScript.
 */
export class Frame<T> {
  readonly root: HTMLElement;
  readonly scroller: HTMLElement;
  readonly content: HTMLElement;
  readonly header: PaneSet;
  readonly body: PaneSet;
  /** Rows pinned under the header and above the footer. */
  readonly pinnedTop: PaneSet;
  readonly pinnedBottom: PaneSet;
  /** Copies of the open group rows above the rows in view (`stickyGroupRows`). */
  readonly stickyGroups: PaneSet;
  /**
   * The frozen rows (`freeze.rows`): the body's first rows drawn here, sticky under the
   * header. The body is pulled up under it by its height, so row positions stay the same.
   */
  readonly frozen: PaneSet;
  readonly footer: PaneSet;
  readonly overlay: HTMLElement;
  /** Small status chip (e.g. "Saving…") over the grid. */
  readonly status: HTMLElement;
  /** Spinner and text over the body while `loading` is on. */
  readonly loading: HTMLElement;
  private loadingOn = false;
  private lastWidth = -1;
  private resizeObserver?: ResizeObserver;
  /** The slot and order of each bar or panel around the grid (`mount`). */
  private readonly places = new Map<Element, { slot: 'top' | 'bottom'; order: number }>();

  constructor(private readonly g: GridCore<T>) {
    // The root holds the grid and its chrome (toolbars, pager, status bar, pop-ups); the
    // scroller is the grid itself: it takes the keyboard focus and has role grid, so the
    // grid owns only rows and the chrome sits beside it, not inside it.
    this.root = el('div', 'gn-root');
    this.scroller = el('div', 'gn-scroller', this.root);
    this.scroller.tabIndex = 0;
    this.scroller.setAttribute('role', 'grid');
    // root.focus() (as before, when the root had the focus) passes it on to the grid
    this.root.tabIndex = -1;
    this.root.addEventListener('focus', () => this.scroller.focus({ preventScroll: true }));
    // the selection cursors take the accent the grid has when the pointer comes over it
    this.root.addEventListener('pointerenter', () => updateSelectionCursors(this.root));
    this.content = el('div', 'gn-content', this.scroller);
    this.header = this.paneSet('gn-header');
    this.pinnedTop = this.paneSet('gn-pinned-rows gn-pinned-top');
    this.stickyGroups = this.paneSet('gn-sticky-groups');
    this.stickyGroups.el.setAttribute('aria-hidden', 'true');
    this.stickyGroups.el.style.display = 'none';
    this.frozen = this.paneSet('gn-frozen-rows');
    this.frozen.el.setAttribute('role', 'rowgroup');
    this.frozen.el.style.display = 'none';
    this.body = this.paneSet('gn-body');
    this.pinnedBottom = this.paneSet('gn-pinned-rows gn-pinned-bottom');
    this.footer = this.paneSet('gn-footer');
    this.pinnedTop.el.setAttribute('role', 'rowgroup');
    this.pinnedBottom.el.setAttribute('role', 'rowgroup');
    // the header holds a row per group level, the column headers and the filter row
    // (HeaderView); the footer is one row, its panes only split it for pinning
    this.header.el.setAttribute('role', 'rowgroup');
    this.body.el.setAttribute('role', 'rowgroup');
    this.footer.el.setAttribute('role', 'row');
    this.overlay = el('div', 'gn-overlay', this.root);
    this.status = el('div', 'gn-status-chip', this.root);
    this.status.setAttribute('role', 'status');
    this.status.hidden = true;
    this.loading = el('div', 'gn-loading', this.root);
    this.loading.setAttribute('role', 'status');
    this.loading.hidden = true;
  }

  /** The element with role grid, which has the keyboard focus: the scroller. */
  get grid(): HTMLElement {
    return this.scroller;
  }

  private paneSet(cls: string): PaneSet {
    const wrap = el('div', cls, this.content);
    const pane = (side: string) => {
      const p = el('div', `gn-pane gn-pane-${side}`, wrap);
      p.setAttribute('role', 'presentation');
      return p;
    };
    return { el: wrap, left: pane('left'), center: pane('center'), right: pane('right') };
  }

  applyRootStyle(): void {
    const o = this.g.opts;
    const density = o.density && o.density !== 'standard' ? ` gn-density-${o.density}` : '';
    this.root.className = `gn-root${o.rtl ? ' gn-rtl' : ''}${density}${o.theme ? ` ${o.theme}` : ''}${this.g.align?.grids.length ? ' gn-aligned' : ''}`;
    if (o.id) this.root.id = o.id;
    else this.root.removeAttribute('id');
    this.root.style.setProperty('--gn-row-height', `${this.g.rowHeight}px`);
    this.root.style.setProperty('--gn-header-height', `${this.g.headerHeight}px`);
    for (const [name, prop] of Object.entries(ICON_VARS)) {
      const icon = o.icons?.[name as GridIconName];
      if (icon && isMaskIcon(icon)) {
        this.root.style.setProperty(prop, iconUrl(icon as string | Element));
      } else this.root.style.removeProperty(prop);
    }
    // a separate descending icon is drawn as is, not as the turned ascending one
    this.root.classList.toggle('gn-own-sort-desc', !!o.icons?.sortDesc);
    // the browser draws check boxes and radio buttons too (see the CSS)
    this.root.classList.toggle('gn-native-controls', useNative(o));
    this.root.classList.toggle('gn-stable-gutter', o.scrollbarGutter === 'stable');
    this.root.classList.toggle('gn-shake', !!this.shakeTimer);
    updateSelectionCursors(this.root);
  }

  // ------------------------------------------------------------ refused actions

  private shakeTimer?: ReturnType<typeof setTimeout>;

  /** Something the user did could not be completed: shakes, unless `shakeOnRefusal` is off. */
  refused(): void {
    if (this.g.opts.shakeOnRefusal !== false) this.shake();
  }

  /**
   * Shakes the grid once. A shake under way is left to end: one refusal may be told from two
   * places, and a held key would start it over and over without it ever moving.
   */
  shake(): void {
    if (this.shakeTimer) return;
    this.root.classList.add('gn-shake');
    this.shakeTimer = setTimeout(() => {
      this.shakeTimer = undefined;
      this.root.classList.remove('gn-shake');
    }, SHAKE_MS);
  }

  // ------------------------------------------------------------ geometry

  /** Header rows (taller with `autoHeaderHeight`) and the filter row. */
  get headerHeight(): number {
    if (this.g.columns.listMode) return 0; // cards have no header
    return this.lettersHeight + this.g.header.height;
  }

  /** The row of column letters over the headers in spreadsheet mode, else 0. */
  get lettersHeight(): number {
    if (!this.g.sheetBar?.options?.columnLetters) return 0;
    return Math.max(20, Math.round(this.g.headerHeight * 0.6));
  }

  /** From the top of the grid to the first scrolling row: header and top pinned rows. */
  get bodyTop(): number {
    return this.headerHeight + this.g.pinned.height('top');
  }

  /** From the last scrolling row to the bottom: bottom pinned rows and footer. */
  get bodyBottom(): number {
    return this.footerHeight + this.g.pinned.height('bottom');
  }

  get footerHeight(): number {
    return this.g.showFooter ? this.g.rowHeight : 0;
  }

  /** Height available to rows between header and footer. */
  get bodyViewportHeight(): number {
    const h = this.scroller.clientHeight - this.bodyTop - this.bodyBottom;
    // without layout (tests, hidden containers) render a sensible amount
    return h > 0 ? h : this.g.rowHeight * 30;
  }

  /** Rows to render: [first, end). */
  visibleRowRange(): [number, number] {
    const buf = this.g.opts.rowBuffer;
    const { heights } = this.g;
    const n = this.g.display.rows.length;
    if (!n) return [0, 0];
    const top = this.scroller.scrollTop;
    const r0 = Math.max(0, heights.indexAt(top) - buf);
    const r1 = Math.min(n, heights.indexAt(top + this.bodyViewportHeight) + 1 + buf);
    return [r0, r1];
  }

  /** Center columns to render: [first, end), as indexes into the center pane. */
  visibleCenterRange(): [number, number] {
    const { columns } = this.g;
    const { left, right } = columns.widths;
    const sl = this.scroller.scrollLeft;
    let w = this.scroller.clientWidth - left - right;
    if (w <= 0) w = 2000;
    const [c0, c1] = columns.centerRange(sl, sl + w);
    return [Math.max(0, c0 - 2), Math.min(columns.panes.center.length, c1 + 2)];
  }

  /**
   * Sizes the content and panes to the current columns and rows. Returns true when the
   * columns on screen changed (`responsive` hid or showed some): the header must be redrawn.
   */
  layout(): boolean {
    const { columns, adaptive } = this.g;
    this.closeGutter();
    const width = this.scroller.clientWidth;
    const fit = this.g.opts.fitColumns;
    let changed = adaptive.update(width);
    columns.applyFlex(width, fit);
    this.lastWidth = width;
    this.sizeBody();
    // a vertical scrollbar may have appeared and narrowed the viewport
    const narrower = this.scroller.clientWidth;
    if (narrower !== width) {
      if (adaptive.update(narrower)) changed = true;
      columns.applyFlex(narrower, fit);
      this.lastWidth = narrower;
    }
    const { left, center, right } = columns.widths;
    const total = left + center + right;
    this.content.style.width = `${total}px`;
    const sets = [
      this.header,
      this.pinnedTop,
      this.stickyGroups,
      this.frozen,
      this.body,
      this.pinnedBottom,
    ];
    for (const set of [...sets, this.footer]) {
      set.el.style.width = `${total}px`;
      set.left.style.width = `${left}px`;
      set.center.style.width = `${center}px`;
      set.right.style.width = `${right}px`;
      set.left.style.display = left ? '' : 'none';
      set.right.style.display = right ? '' : 'none';
    }
    this.header.el.style.height = `${this.headerHeight}px`;
    // the header's colour goes on over the scrollbar's room (`scrollbarGutter`)
    this.root.style.setProperty('--gn-header-total', `${this.headerHeight}px`);
    this.header.el.style.display = columns.listMode ? 'none' : '';
    this.root.classList.toggle('gn-list-view', columns.listMode);
    this.footer.el.style.height = `${this.footerHeight}px`;
    // pinned rows stick under the header and above the footer
    for (const [set, side] of [
      [this.pinnedTop, 'top'],
      [this.pinnedBottom, 'bottom'],
    ] as const) {
      const h = this.g.pinned.height(side);
      set.el.style.height = `${h}px`;
      set.el.style.display = h ? '' : 'none';
    }
    this.pinnedTop.el.style.top = `${this.headerHeight}px`;
    this.pinnedBottom.el.style.bottom = `${this.footerHeight}px`;
    this.footer.el.style.display = this.g.showFooter ? '' : 'none';
    this.updateAria();
    this.root.classList.toggle('gn-has-left', left > 0);
    this.root.classList.toggle('gn-has-right', right > 0);
    this.fillGutter();
    this.g.notify('laidOut');
    return changed;
  }

  /** The width of the scrollbar's room while the last column is drawn over it, else 0. */
  private gutter = 0;

  private closeGutter(): void {
    this.gutter = 0;
    this.root.classList.remove('gn-gutter-filled', 'gn-gutter-clipped', 'gn-columns-fit');
  }

  /**
   * `scrollbarGutter: 'stable'` while the rows fit: the kept room at the end would look like an
   * empty column, so the rows, the header and the footer are drawn on over it. The columns
   * keep their width, so nothing moves when the scrollbar comes.
   *
   * Worked out from the rows and columns, not read from what scrolls now: rows still drawn for
   * wider columns bring a horizontal scrollbar for a moment, and the height it takes made these
   * rows look too many. Both scrollbars are switched here too, or on a zoomed page, where sizes
   * are fractions, a fraction too much brings one, and that one the other.
   */
  fillGutter(): void {
    this.closeGutter();
    if (this.g.opts.scrollbarGutter !== 'stable') return;
    const { scroller: s, root } = this;
    const room = s.offsetWidth - s.clientWidth;
    const { left, center, right } = this.g.columns.widths;
    const total = left + center + right;
    // under rows that scroll, a fraction of a pixel would still bring the horizontal scrollbar
    root.classList.toggle('gn-columns-fit', total <= s.clientWidth);
    // a border is never thinner than a pixel of the screen: far zoomed out it takes from the rows
    const slack = 1 + 2 * Math.max(0, root.clientTop - 1);
    const wide = total > s.offsetWidth + 1;
    // zoomed, a scrollbar can count as a pixel less in height than in width
    const bar = wide ? s.offsetHeight - s.clientHeight || room : 0;
    const rows = this.g.heights.total + this.bodyTop + this.bodyBottom + bar;
    // rows that scroll, and columns that end before the edge, leave the room as it is
    if (room <= 0 || rows > s.offsetHeight + slack || total < s.clientWidth - 1) return;
    this.gutter = room;
    // a few pixels more than the rest are drawn and cut off, not to leave a gap
    const rest = wide ? 0 : Math.max(0, s.offsetWidth - total) + 4;
    root.style.setProperty('--gn-gutter', `${rest}px`);
    root.classList.add('gn-gutter-filled');
    root.classList.toggle('gn-gutter-clipped', !wide);
    this.sizeBody(); // to the height without that scrollbar
  }

  /**
   * Tells assistive technology the grid's full size: only rows in view exist in the page,
   * so rows and cells carry their place (`aria-rowindex`, `aria-colindex`) in it.
   */
  updateAria(): void {
    const { g } = this;
    const r = this.grid;
    const rows = g.pipeline.rows.length;
    r.setAttribute('role', g.hierarchical ? 'treegrid' : 'grid');
    const pinned = g.pinned.count('top') + g.pinned.count('bottom');
    const head = this.headerRows;
    r.setAttribute('aria-rowcount', String(head + pinned + rows + (g.showFooter ? 1 : 0)));
    r.setAttribute('aria-colcount', String(g.columns.displayed.length));
    const multi = g.opts.enableRangeSelection || g.opts.rowSelection === 'multiple';
    r.setAttribute('aria-multiselectable', String(!!multi));
    if (g.opts.ariaLabel) r.setAttribute('aria-label', g.opts.ariaLabel);
    else r.removeAttribute('aria-label');
    this.footer.el.setAttribute('aria-rowindex', String(head + 1 + pinned + rows));
  }

  /**
   * Rows of the header for assistive technology: one per column group level, the column
   * headers, and the filter row. The first body row comes after them.
   */
  get headerRows(): number {
    return this.g.columns.headerDepth + (this.g.opts.filterRow ? 1 : 0);
  }

  /** Height of the frozen rows at the top of the body (`freeze.rows`), else 0. */
  get frozenHeight(): number {
    const n = this.g.sheetSvc.frozenRows;
    return n ? this.g.heights.top(n) : 0;
  }

  /** Sizes the frozen rows' band and pulls the body up under it. */
  layoutFrozen(): void {
    const h = this.frozenHeight;
    const band = this.frozen.el;
    band.style.display = h ? '' : 'none';
    band.style.height = `${h}px`;
    band.style.top = `${this.headerHeight + this.g.pinned.height('top')}px`;
    this.body.el.style.marginTop = h ? `${-h}px` : '';
  }

  /** Sets the body's height to the rows' total height (at least the viewport). */
  sizeBody(): void {
    const bodyH = Math.max(
      this.g.heights.total,
      this.scroller.clientHeight - this.bodyTop - this.bodyBottom,
    );
    this.body.el.style.height = `${bodyH}px`;
    // row heights or the rows shown changed: so may the frozen rows' band
    this.layoutFrozen();
  }

  updateOverlay(): void {
    // "No rows" while the rows are still coming would be wrong
    const empty = this.g.display.rows.length === 0 && !this.loadingOn;
    this.overlay.textContent = empty ? this.g.text('noRows') : '';
    this.overlay.classList.remove('gn-has-icon');
    if (empty && addIcon(this.g, this.overlay, 'empty')) {
      this.overlay.prepend(this.overlay.lastChild!); // icon above the text
    }
    this.overlay.style.display = empty ? '' : 'none';
    // the group panel (when shown) sits above the scroller
    this.overlay.style.top = `${this.bodyTop + this.scroller.offsetTop}px`;
    this.placeLoading();
  }

  /** Whether the loading overlay shows. */
  get isLoading(): boolean {
    return this.loadingOn;
  }

  /** Shows the loading overlay (a string replaces `localeText.loading`) or hides it. */
  setLoading(on: boolean | string | undefined): void {
    this.loadingOn = !!on;
    const box = this.loading;
    box.hidden = !on;
    box.replaceChildren();
    if (on) {
      el('span', 'gn-loading-spinner', box).setAttribute('aria-hidden', 'true');
      el('span', 'gn-loading-text', box).textContent =
        typeof on === 'string' ? on : this.g.text('loading');
    }
    this.updateBusy();
    this.updateOverlay();
  }

  /** Covers the body only: the header stays usable. */
  private placeLoading(): void {
    if (!this.loadingOn) return;
    const s = this.scroller;
    const height = s.clientHeight - this.bodyTop - this.bodyBottom;
    this.loading.style.top = `${s.offsetTop + this.bodyTop}px`;
    this.loading.style.height = height > 0 ? `${height}px` : '';
  }

  /** `aria-busy` on the grid while it saves or loads. */
  updateBusy(): void {
    const busy = this.loadingOn || this.g.saver.isSaving;
    this.grid.setAttribute('aria-busy', String(busy));
  }

  setStatus(text: string | null): void {
    this.status.textContent = text ?? '';
    this.status.hidden = !text;
  }

  /**
   * Scrolls so the cell is in view, clear of the pinned panes, header and footer. A row of -1
   * scrolls the column only (the header keyboard).
   */
  ensureVisible(rowIndex: number, colIndex?: number): void {
    const s = this.scroller;
    // sticky group rows and frozen rows cover the top of the body: keep the row below them;
    // a frozen row is always in view
    if (rowIndex >= 0 && rowIndex >= this.g.sheetSvc.frozenRows) {
      const y = this.g.heights.top(rowIndex);
      const rh = this.g.heights.heightOf(rowIndex);
      const vh = this.bodyViewportHeight;
      const cover = Math.max(this.g.stickyRows.cover(rowIndex), this.frozenHeight);
      if (y - cover < s.scrollTop) s.scrollTop = Math.max(0, y - cover);
      else if (y + rh > s.scrollTop + vh) s.scrollTop = y + rh - vh;
    }
    if (colIndex === undefined) return;
    const col = this.g.columns.displayed[colIndex];
    if (!col || col.pinned) return;
    const { left, right } = this.g.columns.widths;
    const view = s.clientWidth - left - right;
    if (col.left < s.scrollLeft) s.scrollLeft = col.left;
    else if (col.left + col.width > s.scrollLeft + view) s.scrollLeft = col.left + col.width - view;
  }

  observeResize(): void {
    if (typeof ResizeObserver === 'undefined') return;
    // the work runs in the next frame, not inside the observer's callback: laying the grid out
    // again there resizes what is observed, and Safari then reports "ResizeObserver loop
    // completed with undelivered notifications" as a page error
    this.resizeObserver = new ResizeObserver(() => {
      if (this.g.destroyed || this.resizeFrame) return;
      this.resizeFrame = requestAnimationFrame(() => {
        this.resizeFrame = 0;
        this.onResize();
      });
    });
    this.resizeObserver.observe(this.root);
  }

  private resizeFrame = 0;

  private onResize(): void {
    if (this.g.destroyed) return;
    const widthChanged = this.scroller.clientWidth - this.gutter !== this.lastWidth;
    const { opts, columns } = this.g;
    if (
      widthChanged &&
      (opts.fitColumns ||
        opts.responsive ||
        opts.listView ||
        columns.displayed.some((c) => c.def.flex))
    )
      this.g.renderer.redraw();
    else if (this.layout()) this.g.renderer.redraw();
    else {
      this.g.body.render();
      this.g.renderer.paint();
    }
  }

  /**
   * Puts a bar or panel around the grid: `top` ones above it (toolbar 10, sheet bar 20, group
   * panel 30), `bottom` ones after it (pager 10, status bar 20, announcer 30, side panel 40),
   * each slot in `order`, whichever is mounted first.
   */
  mount(part: HTMLElement, slot: 'top' | 'bottom', order: number): void {
    this.places.set(part, { slot, order });
    const children = [...this.root.children].filter((c) => c !== part);
    const after = children.find((c) => {
      const place = this.places.get(c);
      return place?.slot === slot && place.order > order;
    });
    const end = slot === 'top' ? children.find((c) => this.places.get(c)?.slot !== 'top') : null;
    this.root.insertBefore(part, after ?? end ?? null);
  }

  dispose(): void {
    this.resizeObserver?.disconnect();
    cancelAnimationFrame(this.resizeFrame);
    this.root.remove();
  }
}
