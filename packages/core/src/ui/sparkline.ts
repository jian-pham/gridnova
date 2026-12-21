import type {
  CellParams,
  CellRendererResult,
  DataBarOptions,
  RowData,
  SparklineOptions,
} from '../types';
import { ratingRenderer } from './renderers/rating';
import { progressRenderer } from './renderers/slider';
import { avatarRenderer, imageRenderer } from './renderers/media';
import { tagsRenderer } from './renderers/tags';
import { fileRenderer } from '../editing/fileInput';
import { treeSelectRenderer } from '../editing/treeSelect';
import type { GridCore } from '../core/GridCore';
import type { Column } from '../model/ColumnModel';
import { isBlank, toNumber } from '../utils/value';

const SVG = 'http://www.w3.org/2000/svg';
/** Horizontal padding of a cell, both sides (see `.gn-cell`). */
const CELL_PADDING = 20;

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
  parent?: Element,
): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  parent?.appendChild(e);
  return e;
}

const round = (n: number) => Math.round(n * 10) / 10;

/** Numbers from a cell value: an array (`[3, 5, 2]`) or text (`"3, 5, 2"`). Blanks stay as gaps. */
export function sparkValues(value: unknown): Array<number | null> {
  const list = Array.isArray(value)
    ? value
    : typeof value === 'string' && value.trim()
      ? value.split(/[,;\s]+/)
      : [];
  return list.map((v) => (isBlank(v) ? null : toNumber(v)));
}

/**
 * Draws a small chart of the numbers in a cell: `renderer: 'sparkline'`. Built in SVG at the
 * cell's size; each point has a tooltip.
 */
export function renderSparkline<T>(g: GridCore<T>, params: CellParams<T>): Node | null {
  const col = params.column;
  const o: SparklineOptions = col.def.sparkline ?? {};
  const values = sparkValues(params.value);
  const present = values.filter((v): v is number => v !== null);
  if (!present.length) return null;
  const type = o.type ?? 'line';

  const w = Math.max(16, col.width - CELL_PADDING);
  const h = Math.max(8, Math.min(o.height ?? 22, g.heights.base - 8));
  const pad = type === 'line' || type === 'area' ? 2 : 0; // room for markers
  let min = o.min ?? Math.min(...present);
  let max = o.max ?? Math.max(...present);
  if (type === 'bar' || type === 'winloss') {
    min = Math.min(min, 0);
    max = Math.max(max, 0);
  }
  if (max === min) {
    max += 1;
    min -= type === 'line' || type === 'area' ? 1 : 0;
  }
  const y = (v: number) => round(pad + (h - 2 * pad) * (1 - (v - min) / (max - min)));
  const n = values.length;
  const step = n > 1 ? (w - 2 * pad) / (n - 1) : 0;
  const x = (i: number) => round(n > 1 ? pad + i * step : w / 2);
  const slot = w / n; // one point's share of the width, for bars and hover areas

  const svg = svgEl('svg', {
    class: 'gn-spark',
    'data-type': type,
    width: w,
    height: h,
    viewBox: `0 0 ${w} ${h}`,
    role: 'img',
    'aria-label': present.join(', '),
  });
  if (o.color) svg.style.setProperty('--gn-spark-color', o.color);
  if (o.negativeColor) svg.style.setProperty('--gn-spark-negative', o.negativeColor);
  const label = (i: number) => {
    const v = values[i];
    const text = v === null ? '–' : formatNumber(col, v, g.opts.locale);
    return o.labels?.[i] !== undefined ? `${o.labels[i]}: ${text}` : text;
  };

  if (type === 'line' || type === 'area') {
    // a gap in the data breaks the line
    const runs: Array<Array<[number, number]>> = [[]];
    values.forEach((v, i) => {
      if (v === null) runs.push([]);
      else runs[runs.length - 1].push([x(i), y(v)]);
    });
    for (const run of runs) {
      if (!run.length) continue;
      const pts = run.map(([px, py]) => `${px},${py}`).join(' ');
      if (type === 'area' && run.length > 1) {
        const base = y(Math.max(min, Math.min(max, 0)));
        svgEl(
          'polygon',
          {
            class: 'gn-spark-fill',
            points: `${run[0][0]},${base} ${pts} ${run[run.length - 1][0]},${base}`,
          },
          svg,
        );
      }
      if (run.length > 1) svgEl('polyline', { class: 'gn-spark-line', points: pts }, svg);
      else svgEl('circle', { class: 'gn-spark-dot', cx: run[0][0], cy: run[0][1], r: 1.5 }, svg);
    }
    if (o.markers !== false) {
      const mark = (i: number, kind: string) => {
        const v = values[i];
        if (v !== null)
          svgEl('circle', { class: `gn-spark-${kind}`, cx: x(i), cy: y(v), r: 2 }, svg);
      };
      const lo = values.indexOf(Math.min(...present));
      const hi = values.indexOf(Math.max(...present));
      if (o.markers === 'all') values.forEach((_, i) => mark(i, 'dot'));
      else if (present.length > 2) {
        mark(lo, 'low');
        mark(hi, 'high');
      }
      let last = n - 1;
      while (last > 0 && values[last] === null) last--;
      mark(last, 'last');
    }
  } else {
    const zero = y(0);
    const gap = slot > 4 ? 1 : 0;
    values.forEach((v, i) => {
      if (v === null || (type === 'winloss' && v === 0)) return;
      let top: number;
      let height: number;
      if (type === 'winloss') {
        height = h / 2 - 1;
        top = v > 0 ? 0 : h / 2 + 1;
      } else {
        top = Math.min(zero, y(v));
        height = Math.max(1, Math.abs(y(v) - zero));
      }
      svgEl(
        'rect',
        {
          class: v < 0 ? 'gn-spark-bar gn-spark-neg' : 'gn-spark-bar',
          x: round(i * slot + gap / 2),
          y: round(top),
          width: round(Math.max(1, slot - gap)),
          height: round(height),
        },
        svg,
      );
    });
  }

  // invisible columns, one per point, carry the tooltips
  values.forEach((_, i) => {
    const hit = svgEl(
      'rect',
      {
        class: 'gn-spark-hit',
        x: round(i * slot),
        y: 0,
        width: round(slot),
        height: h,
      },
      svg,
    );
    svgEl('title', {}, hit).textContent = label(i);
  });
  return svg;
}

function formatNumber<T>(col: Column<T>, v: number, locale?: string): string {
  return new Intl.NumberFormat(locale, col.def.numberFormat ?? { maximumFractionDigits: 2 }).format(
    v,
  );
}

/** Lowest and highest value of a column across the rows that pass the filters, per data state. */
const ranges = new WeakMap<object, { key: unknown; version: number; min: number; max: number }>();

export function columnRange<T>(g: GridCore<T>, col: Column<T>): { min: number; max: number } {
  const key = g.display.leaves;
  const version = g.rows.dataVersion;
  const hit = ranges.get(col);
  if (hit && hit.key === key && hit.version === version) return hit;
  let min = Infinity;
  let max = -Infinity;
  for (const node of g.display.leaves) {
    const n = toNumber(col.getValue(node.data));
    if (n === null) continue;
    if (n < min) min = n;
    if (n > max) max = n;
  }
  if (min > max) min = max = 0; // no numbers
  const out = { key, version, min, max };
  ranges.set(col, out);
  return out;
}

/**
 * A bar behind the number, as long as the value is large: `renderer: 'bar'`. The scale runs
 * from 0 (or the lowest negative) to the column's highest value, unless `dataBar` sets it.
 */
export function renderDataBar<T>(g: GridCore<T>, params: CellParams<T>): Node | null {
  const col = params.column;
  const n = toNumber(params.value);
  if (n === null) return null;
  const o: DataBarOptions = col.def.dataBar ?? {};
  const range = o.min === undefined || o.max === undefined ? columnRange(g, col) : null;
  const min = Math.min(0, o.min ?? range!.min);
  const max = Math.max(0, o.max ?? range!.max);
  const span = max - min || 1;
  const zero = ((0 - min) / span) * 100;
  const end = ((Math.max(min, Math.min(max, n)) - min) / span) * 100;

  const box = document.createElement('span');
  box.className = 'gn-databar';
  if (o.color) box.style.setProperty('--gn-spark-color', o.color);
  if (o.negativeColor) box.style.setProperty('--gn-spark-negative', o.negativeColor);
  const fill = document.createElement('span');
  fill.className = n < 0 ? 'gn-databar-fill gn-spark-neg' : 'gn-databar-fill';
  fill.style.left = `${round(Math.min(zero, end))}%`;
  fill.style.width = `${round(Math.abs(end - zero))}%`;
  box.appendChild(fill);
  if (o.showValue !== false) {
    const text = document.createElement('span');
    text.className = 'gn-databar-text';
    text.textContent = col.format(params.value, params, g.opts.locale);
    box.appendChild(text);
  }
  return box;
}

/** Renderers every grid knows by name, unless one is registered under the same name. */
export const BUILTIN_RENDERERS: Record<
  string,
  <T>(g: GridCore<T>, p: CellParams<T>) => CellRendererResult
> = {
  sparkline: renderSparkline,
  bar: renderDataBar,
  rating: byName(ratingRenderer),
  progress: byName(progressRenderer),
  image: byName(imageRenderer),
  avatar: byName(avatarRenderer),
  tags: <T>(_g: GridCore<T>, p: CellParams<T>) => tagsRenderer<T>(p.column.def.tags)(p),
  file: byName(fileRenderer),
  treeselect: byName(treeSelectRenderer),
};

/**
 * One shared renderer of a kind, for its name: these read their options from the column
 * (`rating`, `progress`, `image`…) on each call.
 */
function byName(make: () => (p: CellParams<RowData>) => CellRendererResult) {
  let made: ((p: CellParams<RowData>) => CellRendererResult) | undefined;
  // the renderer reads only the cell and its column, whatever the row type
  return <T>(_g: GridCore<T>, p: CellParams<T>) => (made ??= make())(p as CellParams<RowData>);
}
