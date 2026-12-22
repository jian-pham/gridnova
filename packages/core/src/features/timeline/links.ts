// The timeline's dependency arrows: finish to start, from the end of the task a row waits for
// to the start of the row. They cross rows, so they are drawn in one layer over the column's
// rows in view, not in the cells. An arrow whose waiting row can be written is pressed to open
// a menu that removes the link.
import type { GridCore } from '../../core/GridCore';
import type { Column } from '../../model/ColumnModel';
import type { RowNode, TimelineOptions } from '../../types';
import { getPath } from '../../utils/value';
import { dayWidth, rangeOf, spanOf } from './time';
import { nameOf, parseLinks, predecessorIds, type LinkType } from './fields';
import { isLate } from './linkMath';
import { canLinkTo, removeLink } from './linkEdit';
import { criticalLink, criticalOf } from './critical';
import { DOT, connectorLeft, linkable } from './bar';
import { calendarOf, toWorkSpan } from './calendar';

export { predecessorIds };

const SVG = 'http://www.w3.org/2000/svg';
/** Clip paths made, for unique ids in the page. */
let clips = 0;
/** How far an arrow runs out of a bar before it turns, in pixels. */
const STUB = 8;
/** Half the width of a milestone's diamond: arrows meet its points, not its middle. */
const DIAMOND = 6;

/** A link between two rows shown: their places in the display rows. */
interface Link<T> {
  from: RowNode<T>;
  to: RowNode<T>;
  fromIndex: number;
  toIndex: number;
  type: LinkType;
  lag: number;
}

/** The links of a column, worked out again when the rows shown or their values change. */
interface Known<T> {
  rows: readonly RowNode<T>[];
  version: number;
  links: Link<T>[];
}

export class TimelineLinks<T> {
  /** The layers of each timeline column with links, by column id (and `\u0000frozen` for the band). */
  private readonly layers = new Map<string, SVGSVGElement>();
  private readonly known = new Map<string, Known<T>>();

  constructor(private readonly g: GridCore<T>) {}

  /** Draws the arrows of every timeline column with `dependsOn`, for the rows in view. */
  draw(): void {
    const { g } = this;
    const cols = g.columns.displayed.filter(
      (c) => c.def.renderer === 'timeline' && c.def.timeline?.dependsOn,
    );
    const ids = new Set(cols.map((c) => c.colId));
    for (const [key, layer] of this.layers) {
      const id = key.split('\u0000')[0];
      if (ids.has(id)) continue;
      layer.remove();
      this.layers.delete(key);
      this.known.delete(id);
    }
    for (const col of cols) this.drawColumn(col);
  }

  destroy(): void {
    for (const layer of this.layers.values()) layer.remove();
    this.layers.clear();
    this.known.clear();
  }

  /** The layer of a column in a place: the body's rows, or the frozen rows' band. */
  private layerOf(col: Column<T>, where: 'body' | 'frozen'): SVGSVGElement {
    const key = where === 'body' ? col.colId : `${col.colId}\u0000frozen`;
    let layer = this.layers.get(key);
    if (!layer) {
      layer = document.createElementNS(SVG, 'svg');
      layer.setAttribute(
        'class',
        where === 'body' ? 'gn-timeline-links' : 'gn-timeline-links gn-timeline-links-frozen',
      );
      layer.setAttribute('aria-hidden', 'true');
      this.listen(layer, col.colId);
      this.layers.set(key, layer);
    }
    const pane = this.g.frame[where][this.g.columns.paneOf(col)];
    if (layer.parentNode !== pane) pane.appendChild(layer);
    return layer;
  }

  private drawColumn(col: Column<T>): void {
    const { g } = this;
    const o = col.def.timeline!;
    const links = this.linksOf(col, o);
    const [r0, r1] = g.frame.visibleRowRange();
    const { heights } = g;
    // the frozen rows (`freeze.rows`) are drawn again in a band over the body's top: the
    // arrows that touch them are drawn there too, over it
    const frozen = Math.min(g.sheetSvc.frozenRows, g.display.rows.length);
    const band = this.layers.get(`${col.colId}\u0000frozen`);
    if (!links.length || !frozen) band?.remove();
    if (!links.length || r1 <= r0) {
      this.layers.get(col.colId)?.remove();
      if (!links.length) return;
    } else {
      const layer = this.layerOf(col, 'body');
      const top = heights.top(r0);
      const height = heights.top(r1 - 1) + heights.heightOf(r1 - 1) - top;
      layer.style.left = `${col.left}px`;
      layer.style.top = `${top}px`;
      layer.setAttribute('width', String(col.width));
      layer.setAttribute('height', String(height));
      this.paint(
        layer,
        col,
        links,
        [r0, r1],
        (lo, hi) => hi >= r0 && lo < r1,
        (i) => heights.top(i) - top,
      );
    }
    if (!frozen) return;
    const layer = this.layerOf(col, 'frozen');
    const height = heights.top(frozen);
    const scrolled = g.frame.scroller.scrollTop;
    layer.style.left = `${col.left}px`;
    layer.style.top = '0px';
    layer.setAttribute('width', String(col.width));
    layer.setAttribute('height', String(height));
    // a row below the band is where it shows on screen, under it: the arrow runs out of
    // the band's bottom edge, and on in the body's layer
    this.paint(
      layer,
      col,
      links,
      [0, frozen],
      (lo) => lo < frozen,
      (i) => (i < frozen ? heights.top(i) : heights.top(i) - scrolled),
    );
  }

  /**
   * Draws the links between rows that `shown` keeps (by their first and last row) into a
   * layer, with each row's top in the layer given by `rowTop`.
   */
  private paint(
    layer: SVGSVGElement,
    col: Column<T>,
    links: Link<T>[],
    rows: [number, number],
    shown: (lo: number, hi: number) => boolean,
    rowTop: (i: number) => number,
  ): void {
    const { g } = this;
    const o = col.def.timeline!;
    const { heights } = g;
    const range = rangeOf(g, col);
    const perDay = dayWidth(range, col.width);
    const x = (n: number) => Math.round((n - range.from) * perDay * 10) / 10;
    const middle = (i: number) => rowTop(i) + heights.heightOf(i) / 2;

    const critical = criticalOf(g, col);
    const cal = calendarOf(o);
    layer.replaceChildren();
    const clip = this.dotHoles(layer, col, rows, x, rowTop);
    for (const link of links) {
      const lo = Math.min(link.fromIndex, link.toIndex);
      const hi = Math.max(link.fromIndex, link.toIndex);
      if (!shown(lo, hi)) continue; // the arrow does not cross the rows drawn here
      const a = spanOf(o, link.from);
      const b = spanOf(o, link.to);
      if (!a || !b) continue;
      // out of the end (finish …) going right, or the start (start …) going left; into the
      // start (… to start) from the left, or the end (… to finish) from the right
      const outRight = link.type === 'FS' || link.type === 'FF';
      const inLeft = link.type === 'FS' || link.type === 'SS';
      const out = outRight ? 1 : -1;
      const into = inLeft ? 1 : -1;
      const x1 = x(outRight ? a.end : a.start) + out * (a.milestone ? DIAMOND : 0);
      const x2 = x(inLeft ? b.start : b.end) - into * (b.milestone ? DIAMOND : 0);
      const y1 = middle(link.fromIndex);
      const y2 = middle(link.toIndex);
      const xa = x1 + out * STUB;
      const xb = x2 - into * STUB;
      // one turn down (or up) where both stubs reach; else round the edge of the row
      const across =
        out === into
          ? out * (xb - xa) >= 0
            ? xa
            : null
          : out === 1
            ? Math.max(xa, xb)
            : Math.min(xa, xb);
      let d: string;
      if (across !== null) d = `M${x1} ${y1}H${across}V${y2}H${x2}`;
      else {
        const turn = link.toIndex > link.fromIndex ? rowTop(link.toIndex) : rowTop(link.fromIndex);
        d = `M${x1} ${y1}H${xa}V${turn}H${xb}V${y2}H${x2}`;
      }
      const wa = toWorkSpan(cal, a);
      const wb = toWorkSpan(cal, b);
      const late = isLate(link.type, link.lag, wa, wb);
      const arrow = document.createElementNS(SVG, 'g');
      arrow.setAttribute(
        'class',
        critical && criticalLink(critical, link, wa, wb)
          ? 'gn-timeline-arrow gn-timeline-arrow-critical'
          : 'gn-timeline-arrow',
      );
      layer.appendChild(arrow);
      const path = document.createElementNS(SVG, 'path');
      path.setAttribute(
        'class',
        late ? 'gn-timeline-link gn-timeline-link-late' : 'gn-timeline-link',
      );
      path.setAttribute('d', d);
      path.dataset.from = link.from.id;
      path.dataset.to = link.to.id;
      if (link.type !== 'FS') path.dataset.type = link.type;
      arrow.appendChild(path);
      const head = document.createElementNS(SVG, 'path');
      head.setAttribute(
        'class',
        late ? 'gn-timeline-head gn-timeline-link-late' : 'gn-timeline-head',
      );
      head.setAttribute('d', `M${x2} ${y2}l${-5 * into} -4v8z`);
      arrow.appendChild(head);
      if (canLinkTo(g, col, link.to)) {
        // a wide, unseen stroke over the line: what the pointer presses to remove the link
        const hit = document.createElementNS(SVG, 'path');
        hit.setAttribute('class', 'gn-timeline-link-hit');
        hit.setAttribute('d', d);
        if (clip) hit.setAttribute('clip-path', `url(#${clip})`);
        hit.dataset.from = link.from.id;
        hit.dataset.to = link.to.id;
        arrow.appendChild(hit);
      }
    }
  }

  /**
   * The bars' connector dots, cut out of where the arrows can be pressed: an arrow leaves its
   * task where the dot is, and its wide pressable stroke would take the dot's presses (the
   * rows sit under this layer). A clip path with a hole over each dot drawn in `rows`; null
   * when no dots are drawn. Returns the clip path's id.
   */
  private dotHoles(
    layer: SVGSVGElement,
    col: Column<T>,
    [from, to]: [number, number],
    x: (n: number) => number,
    rowTop: (i: number) => number,
  ): string | null {
    const { g } = this;
    const o = col.def.timeline!;
    if (!linkable(g, col)) return null;
    const pad = 2;
    let d = `M-9999 -9999H9999V9999H-9999z`;
    for (let i = from; i < to; i++) {
      const node = g.display.rows[i];
      const span = node && spanOf(o, node);
      if (!span || span.summary) continue;
      const left = connectorLeft(span, x, col.width) - pad;
      const top = rowTop(i) + g.heights.heightOf(i) / 2 - DOT / 2 - pad;
      d += `M${left} ${top}h${DOT + 2 * pad}v${DOT + 2 * pad}h${-(DOT + 2 * pad)}z`;
    }
    // one id per layer, kept across draws
    const id = (layer.dataset.clip ??= `gn-timeline-dots-${++clips}`);
    const defs = document.createElementNS(SVG, 'defs');
    const clipPath = document.createElementNS(SVG, 'clipPath');
    clipPath.id = id;
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    path.setAttribute('clip-rule', 'evenodd');
    clipPath.appendChild(path);
    defs.appendChild(clipPath);
    layer.appendChild(defs);
    return id;
  }

  /** A press on an arrow opens its menu: Remove link. */
  private listen(layer: SVGSVGElement, colId: string): void {
    const { g } = this;
    const open = (e: MouseEvent) => {
      const hit = (e.target as Element).closest?.('.gn-timeline-link-hit') as SVGElement | null;
      const col = g.columns.get(colId);
      const from = hit && g.rows.get(hit.dataset.from ?? '');
      const to = hit && g.rows.get(hit.dataset.to ?? '');
      if (!col?.def.timeline || !from || !to) return;
      e.preventDefault();
      e.stopPropagation();
      const o = col.def.timeline;
      g.menu.open(
        [
          {
            id: 'removeLink',
            label: g.text('timelineRemoveLink', { from: nameOf(o, from), to: nameOf(o, to) }),
            action: () => removeLink(g, col, from, to),
          },
        ],
        e.clientX,
        e.clientY,
      );
    };
    layer.addEventListener('click', open);
    layer.addEventListener('contextmenu', open);
    // the body's own press (selection, range drag) must not start under an arrow
    layer.addEventListener('mousedown', (e) => {
      if ((e.target as Element).closest?.('.gn-timeline-link-hit')) e.stopPropagation();
    });
  }

  /** The links between rows shown, from each row's `dependsOn`. */
  private linksOf(col: Column<T>, o: TimelineOptions<T>): Link<T>[] {
    const { g } = this;
    const rows = g.display.rows;
    const version = g.rows.dataVersion;
    const known = this.known.get(col.colId);
    if (known && known.rows === rows && known.version === version) return known.links;
    const index = new Map<RowNode<T>, number>();
    rows.forEach((n, i) => index.set(n, i));
    const links: Link<T>[] = [];
    rows.forEach((to, toIndex) => {
      if (to.group || to.total) return;
      for (const { id, type, lag } of parseLinks(getPath(to.data, o.dependsOn!))) {
        const from = g.rows.get(id);
        const fromIndex = from ? index.get(from) : undefined;
        // a task filtered out, or under a closed parent, draws no arrow
        if (from && fromIndex !== undefined && from !== to)
          links.push({ from, to, fromIndex, toIndex, type, lag });
      }
    });
    this.known.set(col.colId, { rows, version, links });
    return links;
  }
}
