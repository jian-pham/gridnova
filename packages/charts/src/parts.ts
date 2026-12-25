/**
 * Pieces every chart kind draws with: SVG elements, axis steps and labels, the color slots and
 * the legend. Kept apart from the panel (RangeChart.ts) and the kinds (kinds.ts).
 */
import { CHART_SLOTS } from 'gridnova/internal';

export const SVG_NS = 'http://www.w3.org/2000/svg';

/** Categorical slots in fixed order (see --gn-chart-1…8). More categories fold into "Other". */
export const SLOTS = CHART_SLOTS;

/** The color of slot `i`, as a CSS variable of the theme. */
export const slotColor = (i: number) => `var(--gn-chart-${(i % SLOTS) + 1})`;

/** A color the format may set for a series or category (by its key), else the slot's. */
export type Paint = (i: number, key: string) => string;

/** One entry of a legend. */
export interface LegendItem {
  name: string;
  color: string;
  /** Drawn as a short line (a line series), not a square. */
  line?: boolean;
  /** The series' key: a legend that toggles series (`legendToggle`) finds it by this. */
  key?: string;
  /** A hidden series, still listed so it can be shown again: drawn faded. */
  off?: boolean;
}

/** Where a chart kind draws: a box inside the SVG. */
export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * An SVG element with attributes. A `style` goes through the CSSOM, not a style attribute: a
 * strict Content Security Policy (style-src without 'unsafe-inline') refuses the attribute.
 */
export function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
  parent?: Element,
): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'style') {
      for (const decl of String(v).split(';')) {
        const at = decl.indexOf(':');
        if (at > 0) e.style.setProperty(decl.slice(0, at).trim(), decl.slice(at + 1).trim());
      }
    } else e.setAttribute(k, String(v));
  }
  parent?.appendChild(e);
  return e;
}

/** A `<title>` (the tooltip) on a mark. */
export function tip(mark: Element, text: string): void {
  svg('title', {}, mark).textContent = text;
}

/** "Nice" round steps for an axis from `min` to `max`. */
export function ticks(min: number, max: number, count = 5): number[] {
  if (min === max) max = min + 1;
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.floor(min / step) * step; v <= max + step * 0.001; v += step)
    out.push(Number(v.toPrecision(12)));
  if (out[out.length - 1] < max) out.push(out[out.length - 1] + step);
  return out;
}

/**
 * Axis steps for `lo`…`hi`, kept inside a range the format fixes (`min` / `max`): with both
 * set the axis runs exactly between them.
 */
export function axisTicks(lo: number, hi: number, min?: number, max?: number): number[] {
  const from = min ?? lo;
  const to = max ?? hi;
  if (min !== undefined && max !== undefined && max > min) {
    const t = ticks(min, max).filter((v) => v >= min && v <= max);
    if (t[0] !== min) t.unshift(min);
    if (t[t.length - 1] !== max) t.push(max);
    return t;
  }
  const t = ticks(Math.min(from, to), Math.max(from, to));
  return min !== undefined
    ? t.filter((v) => v >= min)
    : max !== undefined
      ? t.filter((v) => v <= max)
      : t;
}

/** An axis label: compact for large steps (2K), with as many decimals as the step needs. */
export function tickText(axis: number[], v: number, locale?: string): string {
  const step = axis.length > 1 ? Math.abs(axis[1] - axis[0]) : 1;
  if (step >= 1)
    return new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(
      v,
    );
  const digits = Math.min(
    6,
    Math.ceil(-Math.log10(step) - 1e-9) + ((step * 10 ** Math.ceil(-Math.log10(step))) % 1 ? 1 : 0),
  );
  return new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(v);
}

/** Rough width of a text in the chart's 11–12px font, for layout before it is drawn. */
export const textWidth = (s: string) => s.length * 6.5;

/** Height of one legend row. */
export const LEGEND_ROW = 18;

/** Rows a legend laid out left to right needs in `width`. */
export function legendRows(items: LegendItem[], width: number): LegendItem[][] {
  const rows: LegendItem[][] = [[]];
  let x = 0;
  for (const item of items) {
    const w = 26 + textWidth(item.name);
    if (x + w > width && rows[rows.length - 1].length) {
      rows.push([]);
      x = 0;
    }
    rows[rows.length - 1].push(item);
    x += w;
  }
  return rows.filter((r) => r.length);
}

/** Draws a legend: in rows from (x, y), or one item under the other. */
export function drawLegend(
  root: Element,
  items: LegendItem[],
  x: number,
  y: number,
  width: number,
  vertical: boolean,
): void {
  const legend = svg('g', { class: 'gn-chart-legend' }, root);
  const rows = vertical ? items.map((i) => [i]) : legendRows(items, width);
  rows.forEach((row, r) => {
    let cx = x;
    const top = y + r * LEGEND_ROW;
    for (const item of row) {
      const g = svg(
        'g',
        { class: `gn-chart-legend-item${item.off ? ' gn-chart-legend-off' : ''}` },
        legend,
      );
      if (item.key !== undefined) g.setAttribute('data-key', item.key);
      // the whole row of the item answers a press, not only its square and text
      svg(
        'rect',
        {
          x: cx - 3,
          y: top - LEGEND_ROW / 2,
          width: 22 + textWidth(item.name),
          height: LEGEND_ROW,
          class: 'gn-chart-legend-hit',
        },
        g,
      );
      if (item.line)
        svg(
          'rect',
          { x: cx, y: top - 1.5, width: 12, height: 3, rx: 1.5, style: `fill:${item.color}` },
          g,
        );
      else
        svg(
          'rect',
          { x: cx, y: top - 5, width: 10, height: 10, rx: 2, style: `fill:${item.color}` },
          g,
        );
      const t = svg('text', { x: cx + 16, y: top, class: 'gn-chart-legend-text' }, g);
      t.textContent = item.name;
      cx += 26 + textWidth(item.name);
    }
  });
}

/** Axis titles of a cartesian plot; returns the room they take on the left and at the bottom. */
export function axisTitleRoom(x?: string, y?: string): { left: number; bottom: number } {
  return { left: y ? 18 : 0, bottom: x ? 18 : 0 };
}

/** Draws the axis titles along the plot's left and bottom edges. */
export function drawAxisTitles(root: Element, area: Area, x?: string, y?: string): void {
  if (x) {
    const t = svg(
      'text',
      {
        x: area.x + area.width / 2,
        y: area.y + area.height - 4,
        class: 'gn-chart-axis-title gn-chart-axis-title-x',
      },
      root,
    );
    t.textContent = x;
  }
  if (y) {
    const cx = area.x + 10;
    const cy = area.y + area.height / 2;
    const t = svg(
      'text',
      {
        x: cx,
        y: cy,
        transform: `rotate(-90 ${cx} ${cy})`,
        class: 'gn-chart-axis-title gn-chart-axis-title-y',
      },
      root,
    );
    t.textContent = y;
  }
}

/** A value written next to a mark (`dataLabels`). */
export function dataLabel(root: Element, x: number, y: number, text: string, cls = ''): void {
  const t = svg('text', { x, y, class: `gn-chart-label ${cls}`.trim() }, root);
  t.textContent = text;
}

const SWAPPED: Record<string, string> = { start: 'end', end: 'start' };

/**
 * Mirrors a drawn chart for a right-to-left page: the first category on the right, the value
 * axis and its ticks on the right, the legend from the right. The marks are flipped as one
 * group; each text is flipped back where it stands, so it still reads left to right, and its
 * `start` / `end` anchor swaps so it still hangs away from its axis or swatch. A text turned
 * by its own transform (an axis title) keeps its anchor: its run is upright, not across. The
 * legend's (→) for a series on the second axis turns to (←), the side that axis is on now.
 * Run it once the SVG is in the page: the anchors come from the page's CSS.
 */
export function mirrorChart(root: SVGSVGElement, width: number): void {
  const group = svg('g', {
    class: 'gn-chart-mirror',
    transform: `matrix(-1 0 0 1 ${width} 0)`,
  });
  group.append(...Array.from(root.childNodes));
  root.appendChild(group);
  root.classList.add('gn-chart-rtl');
  const view = root.ownerDocument.defaultView;
  for (const t of root.querySelectorAll('text')) {
    const x = parseFloat(t.getAttribute('x') ?? '') || 0;
    const own = t.getAttribute('transform');
    t.setAttribute('transform', `matrix(-1 0 0 1 ${2 * x} 0)${own ? ` ${own}` : ''}`);
    if (own) continue;
    const anchor = t.style.textAnchor || view?.getComputedStyle(t).textAnchor || 'start';
    if (SWAPPED[anchor]) t.style.textAnchor = SWAPPED[anchor];
  }
  // the second value axis is now on the left: its series' legend mark points there
  for (const t of root.querySelectorAll('.gn-chart-legend-text'))
    if (t.textContent?.endsWith(' (→)')) t.textContent = `${t.textContent.slice(0, -4)} (←)`;
}
