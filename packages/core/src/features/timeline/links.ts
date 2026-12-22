// The timeline's dependency arrows: finish to start, from the end of the task a row waits for
// to the start of the row. They cross rows, so they are drawn in one layer over the column's
// rows in view, not in the cells.
import type { GridCore } from '../../core/GridCore';
import type { Column } from '../../model/ColumnModel';
import type { RowNode, TimelineOptions } from '../../types';
import { getPath, isBlank } from '../../utils/value';
import { dayWidth, rangeOf, spanOf } from './time';

const SVG = 'http://www.w3.org/2000/svg';
/** How far an arrow runs out of a bar before it turns, in pixels. */
const STUB = 8;
/** Half the width of a milestone's diamond: arrows meet its points, not its middle. */
const DIAMOND = 6;

/** The ids of the tasks a row waits for: an array, or text with commas, semicolons or spaces. */
export function predecessorIds(value: unknown): string[] {
  if (isBlank(value)) return [];
  const list = Array.isArray(value) ? value : String(value).split(/[,;\s]+/);
  return list.filter((v) => !isBlank(v)).map((v) => String(v).trim());
}

/** A link between two rows shown: their places in the display rows. */
interface Link<T> {
  from: RowNode<T>;
  to: RowNode<T>;
  fromIndex: number;
  toIndex: number;
}

/** The links of a column, worked out again when the rows shown or their values change. */
interface Known<T> {
  rows: readonly RowNode<T>[];
  version: number;
  links: Link<T>[];
}

export class TimelineLinks<T> {
  /** The layer of each timeline column with links, by column id. */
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
    for (const [id, layer] of this.layers)
      if (!ids.has(id)) {
        layer.remove();
        this.layers.delete(id);
        this.known.delete(id);
      }
    for (const col of cols) this.drawColumn(col);
  }

  destroy(): void {
    for (const layer of this.layers.values()) layer.remove();
    this.layers.clear();
    this.known.clear();
  }

  private drawColumn(col: Column<T>): void {
    const { g } = this;
    const o = col.def.timeline!;
    const links = this.linksOf(col, o);
    const [r0, r1] = g.frame.visibleRowRange();
    let layer = this.layers.get(col.colId);
    const pane = g.frame.body[g.columns.paneOf(col)];
    if (!links.length || r1 <= r0) {
      layer?.remove();
      return;
    }
    if (!layer) {
      layer = document.createElementNS(SVG, 'svg');
      layer.setAttribute('class', 'gn-timeline-links');
      layer.setAttribute('aria-hidden', 'true');
      this.layers.set(col.colId, layer);
    }
    if (layer.parentNode !== pane) pane.appendChild(layer);

    const { heights } = g;
    const top = heights.top(r0);
    const height = heights.top(r1 - 1) + heights.heightOf(r1 - 1) - top;
    layer.style.left = `${col.left}px`;
    layer.style.top = `${top}px`;
    layer.setAttribute('width', String(col.width));
    layer.setAttribute('height', String(height));

    const range = rangeOf(g, col);
    const perDay = dayWidth(range, col.width);
    const x = (n: number) => Math.round((n - range.from) * perDay * 10) / 10;
    const middle = (i: number) => heights.top(i) + heights.heightOf(i) / 2 - top;

    layer.replaceChildren();
    for (const link of links) {
      const lo = Math.min(link.fromIndex, link.toIndex);
      const hi = Math.max(link.fromIndex, link.toIndex);
      if (hi < r0 || lo >= r1) continue; // the arrow does not cross the rows in view
      const a = spanOf(o, link.from);
      const b = spanOf(o, link.to);
      if (!a || !b) continue;
      const x1 = x(a.end) + (a.milestone ? DIAMOND : 0);
      const x2 = x(b.start) - (b.milestone ? DIAMOND : 0);
      const y1 = middle(link.fromIndex);
      const y2 = middle(link.toIndex);
      let d: string;
      if (x2 - STUB >= x1 + STUB) {
        // room between the two: out of the end, down (or up), into the start
        d = `M${x1} ${y1}H${x1 + STUB}V${y2}H${x2}`;
      } else {
        // the start is left of the end: out, to the edge of the row, back, and in
        const turn =
          link.toIndex > link.fromIndex
            ? heights.top(link.toIndex) - top
            : heights.top(link.fromIndex) - top;
        d = `M${x1} ${y1}H${x1 + STUB}V${turn}H${x2 - STUB}V${y2}H${x2}`;
      }
      const late = b.start < a.end;
      const path = document.createElementNS(SVG, 'path');
      path.setAttribute(
        'class',
        late ? 'gn-timeline-link gn-timeline-link-late' : 'gn-timeline-link',
      );
      path.setAttribute('d', d);
      path.dataset.from = link.from.id;
      path.dataset.to = link.to.id;
      layer.appendChild(path);
      const head = document.createElementNS(SVG, 'path');
      head.setAttribute(
        'class',
        late ? 'gn-timeline-head gn-timeline-link-late' : 'gn-timeline-head',
      );
      head.setAttribute('d', `M${x2} ${y2}l-5 -4v8z`);
      layer.appendChild(head);
    }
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
      for (const id of predecessorIds(getPath(to.data, o.dependsOn!))) {
        const from = g.rows.get(id);
        const fromIndex = from ? index.get(from) : undefined;
        // a task filtered out, or under a closed parent, draws no arrow
        if (from && fromIndex !== undefined && from !== to)
          links.push({ from, to, fromIndex, toIndex });
      }
    });
    this.known.set(col.colId, { rows, version, links });
    return links;
  }
}
