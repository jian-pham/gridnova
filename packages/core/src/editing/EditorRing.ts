import type { GridCore } from '../core/GridCore';

/** How far the editor may stand past the visible area and still count as inside (its -1px). */
const SLACK = 2;
/** How far the ring and its shadow reach out of the editor's box. */
const OUT = 32;

/**
 * The border, ring and shadow of the open cell editor, drawn on a layer over the whole grid.
 *
 * The editor sits in its cell, under the header, the filter row, the pinned rows and the
 * pinned columns, which are raised so the cells scroll beneath them: a ring drawn by the editor
 * itself is cut where it meets them. This layer draws them over those parts instead (and the
 * editor drops its own). When the editor is partly scrolled under them, the layer is cut flat
 * where they start, like the cell, and keeps its border, ring and shadow on the other sides.
 */
export class EditorRing<T> {
  private el: HTMLElement | null = null;
  private target: HTMLElement | null = null;
  private resize?: ResizeObserver;
  private last = '';

  constructor(private readonly g: GridCore<T>) {}

  /** Follows `editor` until `hide`. */
  show(editor: HTMLElement): void {
    this.hide();
    const { scroller } = this.g.frame;
    if (!this.el) {
      this.el = document.createElement('div');
      this.el.className = 'gn-editor-ring';
      this.el.setAttribute('aria-hidden', 'true');
    }
    // after the scroller, before the toolbar and the side panel, which stay over it
    scroller.after(this.el);
    this.target = editor;
    this.last = '';
    // a textarea resized by hand, a column resized: the editor changes size without a render
    if (typeof ResizeObserver === 'function') {
      this.resize = new ResizeObserver(() => this.update());
      this.resize.observe(editor);
    }
    this.update();
  }

  hide(): void {
    this.resize?.disconnect();
    this.resize = undefined;
    this.target?.classList.remove('gn-editor-ringed');
    this.target = null;
    this.el?.remove();
  }

  /**
   * Places the layer over the editor, cut where the editor runs under the header or the pinned
   * columns; hides it when none of the editor shows. Called
   * after every paint of the grid (scrolling, resizing, re-rendering) and when the editor resizes.
   */
  update(): void {
    const editor = this.target;
    const ring = this.el;
    if (!editor || !ring) return;
    const box = editor.isConnected ? editor.getBoundingClientRect() : null;
    const area = box && box.width > 0 ? this.visibleArea(editor) : null;
    // nothing of the editor shows: scrolled away, or under the header or the pinned columns
    const shows =
      !!box &&
      !!area &&
      box.bottom > area.top &&
      box.top < area.bottom &&
      box.right > area.left &&
      box.left < area.right;
    const invalid = editor.classList.contains('gn-editor-invalid');
    // full-row editing: the focused editor of the row, drawn lighter (see the CSS)
    const inRow = !!editor.parentElement?.classList.contains('gn-cell-row-editing');
    const root = this.g.frame.root.getBoundingClientRect();
    // a side the editor runs past is cut flat where the cover starts; the others draw the ring
    // and shadow over what lies around (OUT: far enough for the shadow)
    const clip = shows
      ? [
          box.top < area.top - SLACK ? area.top - box.top : -OUT,
          box.right > area.right + SLACK ? area.right - box.left : box.width + OUT,
          box.bottom > area.bottom + SLACK ? area.bottom - box.top : box.height + OUT,
          box.left < area.left - SLACK ? area.left - box.left : -OUT,
        ]
      : [];
    const key = shows
      ? `${box.left - root.left},${box.top - root.top},${box.width},${box.height},${invalid},${inRow},${clip.join(',')}`
      : 'off';
    if (key === this.last) return;
    this.last = key;
    ring.hidden = !shows;
    editor.classList.toggle('gn-editor-ringed', shows);
    if (!shows) return;
    const r = this.g.frame.root;
    const [top, right, bottom, left] = clip as [number, number, number, number];
    ring.classList.toggle('gn-editor-ring-invalid', invalid);
    ring.classList.toggle('gn-editor-ring-row', inRow);
    ring.style.left = `${box.left - root.left - r.clientLeft}px`;
    ring.style.top = `${box.top - root.top - r.clientTop}px`;
    ring.style.width = `${box.width}px`;
    ring.style.height = `${box.height}px`;
    ring.style.clipPath = `polygon(${left}px ${top}px, ${right}px ${top}px, ${right}px ${bottom}px, ${left}px ${bottom}px)`;
  }

  /**
   * The part of the scroller where cells show: under the header, the pinned top rows and the
   * sticky group rows, above the pinned bottom rows and the footer, and for a cell of the
   * center pane between the pinned columns.
   */
  private visibleArea(
    editor: HTMLElement,
  ): { top: number; bottom: number; left: number; right: number } | null {
    const f = this.g.frame;
    const s = f.scroller;
    const sb = s.getBoundingClientRect();
    if (!sb.width || !sb.height) return null;
    let top = sb.top + s.clientTop;
    let left = sb.left + s.clientLeft;
    let bottom = top + s.clientHeight;
    let right = left + s.clientWidth;
    const shown = (e: HTMLElement) => e.offsetHeight > 0 && e.style.display !== 'none';
    for (const part of [f.header.el, f.pinnedTop.el, f.stickyGroups.el])
      if (shown(part)) top = Math.max(top, part.getBoundingClientRect().bottom);
    for (const part of [f.pinnedBottom.el, f.footer.el])
      if (shown(part)) bottom = Math.min(bottom, part.getBoundingClientRect().top);
    if (editor.closest('.gn-pane-center')) {
      // a pinned pane on the left half of the scroller covers from the left, the other from
      // the right (in RTL the "left" pane is on the right). Not by the editor's middle: an
      // editor mostly under the left pane would count it as the right one.
      const mid = (sb.left + sb.right) / 2;
      for (const pane of [f.body.left, f.body.right]) {
        const p = pane.getBoundingClientRect();
        if (!p.width) continue;
        if ((p.left + p.right) / 2 < mid) left = Math.max(left, p.right);
        else right = Math.min(right, p.left);
      }
    }
    return { top, bottom, left, right };
  }
}
