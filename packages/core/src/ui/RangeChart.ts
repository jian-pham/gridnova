import type { CellRange, PivotConfig, PivotResult, RowNode } from '../types';
import type { ColumnDef } from '../types';
import type { LocaleText } from '../core/locale';
import type { GridCore } from '../core/GridCore';
import { Column } from '../model/ColumnModel';
import { el } from './elements';
import { toNumber } from '../utils/value';

/**
 * Chart kinds. `bar`, `line`, `area` draw each series side by side or over each other;
 * `stackedBar` / `percentBar` / `stackedArea` stack the series (the percent kind scales every
 * category to 100%); `combo` draws the first series as bars and the others as lines (or as
 * `series` says); `scatter` plots the first series as x against the others; `pie` the first
 * series.
 */
export type RangeChartType =
  | 'bar'
  | 'line'
  | 'pie'
  | 'area'
  | 'scatter'
  | 'stackedBar'
  | 'percentBar'
  | 'stackedArea'
  | 'combo';

/** How one series is drawn in `bar`, `line`, `area` and `combo` charts. */
export interface RangeChartSeriesOptions {
  /** Draw this series as bars, a line or an area, whatever the chart type. */
  type?: 'bar' | 'line' | 'area';
  /** `'secondary'` puts the series on a second value axis at the right. */
  axis?: 'primary' | 'secondary';
}

/** Numbers of a cell range, ready to chart: one category per row, one series per column. */
export interface RangeChartData {
  categories: string[];
  series: Array<{ colId: string; name: string; values: Array<number | null> }>;
}

export interface RangeChartOptions {
  type?: RangeChartType;
  /** Cells to chart. Default the selected range. */
  range?: CellRange;
  /** Draw into this element instead of a panel over the grid. */
  container?: HTMLElement;
  title?: string;
  /** Per series (by column id): bars, line or area, and which value axis. */
  series?: Record<string, RangeChartSeriesOptions>;
  /** The type buttons in the chart's head. Default bar, line and pie. */
  types?: RangeChartType[];
}

/** Options of `openPivotChart`: a chart of a pivot's rows (categories) and columns (series). */
export interface PivotChartOptions<T = unknown> extends Omit<RangeChartOptions, 'range'> {
  /** The pivot to chart. Default the grid's own pivot (pivot mode), followed as it changes. */
  pivot?: PivotConfig<T>;
}

/** An open chart: it follows edits of its cells until closed. */
export interface RangeChartHandle {
  readonly element: HTMLElement;
  readonly type: RangeChartType;
  setType(type: RangeChartType): void;
  /** Charts another range (default the selected one). */
  setRange(range?: CellRange): void;
  /** Changes how series are drawn (see `RangeChartOptions.series`). */
  setSeries(series: Record<string, RangeChartSeriesOptions>): void;
  getData(): RangeChartData;
  close(): void;
}

/** An open pivot chart: it follows the rows and the pivot until closed. */
export interface PivotChartHandle<T = unknown> extends Omit<RangeChartHandle, 'setRange'> {
  /** Charts another pivot; null goes back to the grid's own. */
  setPivot(config: PivotConfig<T> | null): void;
}

const SVG = 'http://www.w3.org/2000/svg';
/** Categorical slots in fixed order (see --gn-chart-1…8). More series fold into "Other" (pie). */
const SLOTS = 8;

const TYPE_TEXT: Record<RangeChartType, keyof LocaleText> = {
  bar: 'chartBar',
  line: 'chartLine',
  pie: 'chartPie',
  area: 'chartArea',
  scatter: 'chartScatter',
  stackedBar: 'chartStackedBar',
  percentBar: 'chartPercentBar',
  stackedArea: 'chartStackedArea',
  combo: 'chartCombo',
};

function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
  parent?: Element,
): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) {
    // through the CSSOM, not a style attribute: a strict Content Security Policy
    // (style-src without 'unsafe-inline') refuses the attribute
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

/**
 * Reads a range: a first column of text (or dates) names the rows; columns with numbers become
 * series. Without a text column the rows are numbered.
 */
export function rangeChartData<T>(g: GridCore<T>, range: CellRange): RangeChartData {
  const rows: Array<{ node: RowNode<T>; r: number }> = [];
  for (let r = range.startRow; r <= range.endRow; r++) {
    const node = g.display.rows[r];
    if (node && !node.group && !node.loading) rows.push({ node, r });
  }
  const cols = g.columns.displayed
    .slice(range.startCol, range.endCol + 1)
    .filter((c) => c.isData && !c.special);
  const numeric = (c: Column<T>) =>
    c.type === 'number' || rows.some(({ node }) => typeof c.valueOf(node) === 'number');
  const label = cols[0] && !numeric(cols[0]) ? cols[0] : null;
  const categories = rows.map(({ node, r }) => {
    if (!label) return String(g.display.rowNumbers[r] || r + 1);
    const v = label.valueOf(node);
    return v == null ? '' : label.format(v, g.cellParams(node, label, r), g.opts.locale);
  });
  const series = cols
    .filter((c) => c !== label && numeric(c))
    .map((c) => ({
      colId: c.colId,
      name: c.header,
      values: rows.map(({ node }) => toNumber(c.valueOf(node))),
    }));
  return { categories, series };
}

/**
 * Reads a pivot result: one category per pivot row (its row field labels joined with ` / `),
 * one series per value column; the Total columns are left out when there are column fields.
 */
export function pivotChartData(result: PivotResult, locale?: string): RangeChartData {
  const rowCols = result.columns.filter((d) => !d.children && d.pinned === 'left');
  const valueDefs = result.columns.filter((d) => !(d.pinned === 'left' && !d.children));
  // one value: the outer header group is the value's name, the leaves say the column values
  const single = valueDefs.length === 1 && !!valueDefs[0].children;
  const leaves: Array<{ def: ColumnDef<Record<string, unknown>>; path: string[] }> = [];
  const walk = (defs: ColumnDef<Record<string, unknown>>[], path: string[]) => {
    for (const d of defs) {
      if (d.children) walk(d.children, [...path, d.header ?? '']);
      else leaves.push({ def: d, path: [...path, d.header ?? ''] });
    }
  };
  walk(valueDefs, []);
  const hasColumnFields = leaves.some((l) => !String(l.def.colId).endsWith(':*'));
  const shown = hasColumnFields
    ? leaves.filter((l) => !String(l.def.colId).endsWith(':*'))
    : leaves;
  const labels = rowCols.map((d) => new Column(d, d.colId ?? '', []));
  return {
    categories: result.rows.map((row) =>
      labels
        .map((c) => {
          const v = row[c.colId];
          return v == null ? '' : c.format(v, { value: v, row } as never, locale);
        })
        .join(' / '),
    ),
    series: shown.map(({ def, path }) => ({
      colId: def.colId!,
      name: (single ? path.slice(1) : path).join(' · '),
      values: result.rows.map((row) => toNumber(row[def.colId!])),
    })),
  };
}

/** "Nice" round steps for an axis from `min` to `max`. */
function ticks(min: number, max: number, count = 5): number[] {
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

/** An axis label: compact for large steps (2K), with as many decimals as the step needs. */
function tickText(axis: number[], v: number, locale?: string): string {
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

const color = (i: number) => `var(--gn-chart-${(i % SLOTS) + 1})`;

/** Draws the chart as SVG at the given size. */
export function drawChart(
  data: RangeChartData,
  type: RangeChartType,
  width: number,
  height: number,
  locale?: string,
  seriesOptions: Record<string, RangeChartSeriesOptions> = {},
): SVGSVGElement {
  const root = svg('svg', {
    class: `gn-chart-svg gn-chart-${type}`,
    width,
    height,
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
  });
  const fmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const { categories, series } = data;
  root.setAttribute(
    'aria-label',
    series
      .map(
        (s) => `${s.name}: ${s.values.map((v) => (v === null ? '–' : fmt.format(v))).join(', ')}`,
      )
      .join('; '),
  );
  if (!series.length || !categories.length) {
    const t = svg('text', { x: width / 2, y: height / 2, class: 'gn-chart-empty' }, root);
    t.textContent = '—';
    return root;
  }
  if (type === 'pie') drawPie(root, data, width, height, fmt);
  else if (type === 'scatter') drawScatter(root, data, width, height, locale);
  else drawCartesian(root, data, type, width, height, locale, seriesOptions);
  return root;
}

function drawPie(
  root: SVGSVGElement,
  data: RangeChartData,
  width: number,
  height: number,
  fmt: Intl.NumberFormat,
): void {
  // one series; slices past the last slot fold into "Other"
  const s = data.series[0];
  let parts = data.categories
    .map((name, i) => ({ name, value: Math.max(0, s.values[i] ?? 0) }))
    .filter((p) => p.value > 0);
  if (parts.length > SLOTS) {
    const rest = parts.slice(SLOTS - 1).reduce((t, p) => t + p.value, 0);
    parts = [...parts.slice(0, SLOTS - 1), { name: 'Other', value: rest }];
  }
  const total = parts.reduce((t, p) => t + p.value, 0) || 1;
  const legendW = Math.min(160, width * 0.4);
  const r = Math.max(10, Math.min((width - legendW) / 2, height / 2) - 12);
  const cx = r + 12;
  const cy = height / 2;
  let a0 = -Math.PI / 2;
  parts.forEach((p, i) => {
    const a1 = a0 + (p.value / total) * Math.PI * 2;
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const pt = (a: number) => `${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}`;
    const d =
      parts.length === 1
        ? `M${cx - r},${cy}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0`
        : `M${cx},${cy}L${pt(a0)}A${r},${r} 0 ${large} 1 ${pt(a1)}Z`;
    const slice = svg('path', { d, class: 'gn-chart-mark', style: `fill:${color(i)}` }, root);
    svg('title', {}, slice).textContent =
      `${p.name}: ${fmt.format(p.value)} (${Math.round((p.value / total) * 100)}%)`;
    a0 = a1;
  });
  legend(
    root,
    parts.map((p, i) => ({ name: p.name, color: color(i) })),
    cx + r + 16,
    Math.max(12, cy - (parts.length * 18) / 2),
    true,
  );
}

type Kind = 'bar' | 'line' | 'area';

/** Bars, lines and areas over categories, with one or two value axes. */
function drawCartesian(
  root: SVGSVGElement,
  data: RangeChartData,
  type: RangeChartType,
  width: number,
  height: number,
  locale: string | undefined,
  options: Record<string, RangeChartSeriesOptions>,
): void {
  const { categories, series } = data;
  const fmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const stacked = type === 'stackedBar' || type === 'percentBar' || type === 'stackedArea';
  const percent = type === 'percentBar';
  const base: Kind =
    type === 'stackedArea' || type === 'area' ? 'area' : type === 'line' ? 'line' : 'bar';
  const kinds: Kind[] = series.map((s, i) => {
    if (stacked) return base;
    const own = options[s.colId]?.type;
    if (own) return own;
    return type === 'combo' ? (i === 0 ? 'bar' : 'line') : base;
  });
  // stacked charts share one axis; otherwise a series may ask for the secondary one
  const secondary = series.map((s) => !stacked && options[s.colId]?.axis === 'secondary');
  const twoAxes = secondary.some(Boolean) && secondary.some((x) => !x);

  // values as drawn: percent charts scale each category to 100
  const shown = series.map((s) =>
    s.values.map((v, i) => {
      if (v === null || !percent) return v;
      const total = series.reduce((t, x) => t + Math.abs(x.values[i] ?? 0), 0);
      return total ? (Math.abs(v) / total) * 100 : 0;
    }),
  );
  // stacked: each series sits on the ones before it, positives up and negatives down
  const lows: number[][] = [];
  const highs: number[][] = [];
  if (stacked) {
    const up = categories.map(() => 0);
    const down = categories.map(() => 0);
    shown.forEach((vals, si) => {
      lows[si] = [];
      highs[si] = [];
      vals.forEach((v, i) => {
        const x = v ?? 0;
        const from = x >= 0 ? up[i] : down[i];
        lows[si][i] = from;
        highs[si][i] = from + x;
        if (x >= 0) up[i] += x;
        else down[i] += x;
      });
    });
  }
  const extent = (pick: (si: number) => boolean): [number, number] => {
    const all: number[] = [];
    shown.forEach((vals, si) => {
      if (!pick(si)) return;
      if (stacked) all.push(...highs[si], ...lows[si]);
      else for (const v of vals) if (v !== null) all.push(v);
    });
    return [Math.min(0, ...all), Math.max(0, ...all)];
  };
  const axisL = percent
    ? [0, 25, 50, 75, 100]
    : ticks(...extent((si) => !secondary[si] || !twoAxes));
  const axisR = twoAxes ? ticks(...extent((si) => secondary[si])) : null;

  const legendH = series.length > 1 ? 22 : 0;
  const pad = { top: 10 + legendH, right: axisR ? 48 : 12, bottom: 26, left: 44 };
  const w = Math.max(10, width - pad.left - pad.right);
  const h = Math.max(10, height - pad.top - pad.bottom);
  const scale = (axis: number[]) => {
    const lo = axis[0];
    const hi = axis[axis.length - 1];
    return (v: number) => pad.top + h - ((v - lo) / (hi - lo)) * h;
  };
  const yL = scale(axisL);
  const yR = axisR ? scale(axisR) : yL;
  const yOf = (si: number) => (secondary[si] && twoAxes ? yR : yL);
  const label = (v: number) => (percent ? `${Math.round(v)}%` : tickText(axisL, v, locale));

  // recessive grid and axis labels (the grid follows the primary axis)
  for (const t of axisL) {
    svg(
      'line',
      {
        x1: pad.left,
        x2: pad.left + w,
        y1: yL(t),
        y2: yL(t),
        class: t === 0 ? 'gn-chart-zero' : 'gn-chart-grid',
      },
      root,
    );
    const text = svg(
      'text',
      { x: pad.left - 6, y: yL(t), class: 'gn-chart-tick gn-chart-tick-y' },
      root,
    );
    text.textContent = label(t);
  }
  if (axisR) {
    for (const t of axisR) {
      const text = svg(
        'text',
        { x: pad.left + w + 6, y: yR(t), class: 'gn-chart-tick gn-chart-tick-y2' },
        root,
      );
      text.textContent = tickText(axisR, t, locale);
    }
  }
  const n = categories.length;
  const band = w / n;
  const every = Math.ceil((n * 48) / w); // skip labels that would collide
  categories.forEach((c, i) => {
    if (i % every) return;
    const t = svg(
      'text',
      {
        x: pad.left + band * (i + 0.5),
        y: pad.top + h + 16,
        class: 'gn-chart-tick gn-chart-tick-x',
      },
      root,
    );
    t.textContent = c.length > 12 ? `${c.slice(0, 11)}…` : c;
  });
  const tip = (si: number, i: number) => {
    const raw = series[si].values[i];
    const text = raw === null ? '–' : fmt.format(raw);
    return `${categories[i]} · ${series[si].name}: ${text}${percent && shown[si][i] !== null ? ` (${Math.round(shown[si][i]!)}%)` : ''}`;
  };

  // bars: side by side, or one stacked bar per category
  const barIdx = series.map((_, si) => si).filter((si) => kinds[si] === 'bar');
  const groupW = band * 0.72;
  const slots = stacked ? 1 : barIdx.length;
  const gap = slots > 1 ? 2 : 0;
  const barW = Math.max(1, (groupW - gap * (slots - 1)) / Math.max(1, slots));
  barIdx.forEach((si, k) => {
    const y = yOf(si);
    shown[si].forEach((v, i) => {
      if (v === null) return;
      const from = stacked ? lows[si][i] : 0;
      const to = stacked ? highs[si][i] : v;
      if (from === to && stacked) return;
      const x = pad.left + band * i + (band - groupW) / 2 + (stacked ? 0 : k * (barW + gap));
      const top = Math.min(y(to), y(from));
      const bar = svg(
        'rect',
        {
          x,
          y: top,
          width: barW,
          height: Math.max(1, Math.abs(y(to) - y(from))),
          rx: stacked ? 1 : Math.min(4, barW / 2),
          class: 'gn-chart-mark',
          style: `fill:${color(si)}`,
        },
        root,
      );
      svg('title', {}, bar).textContent = tip(si, i);
    });
  });

  // areas and lines, drawn over the bars; stacked areas fill down to the series below
  series.forEach((_, si) => {
    if (kinds[si] === 'bar') return;
    const y = yOf(si);
    const xAt = (i: number) => pad.left + band * (i + 0.5);
    const top = shown[si].map((v, i) =>
      v === null && !stacked ? null : stacked ? highs[si][i] : v!,
    );
    const bottom = shown[si].map((_, i) => (stacked ? lows[si][i] : 0));
    // runs of points without gaps
    const runs: number[][] = [];
    let run: number[] = [];
    top.forEach((v, i) => {
      if (v === null) {
        if (run.length) runs.push(run);
        run = [];
      } else run.push(i);
    });
    if (run.length) runs.push(run);
    if (kinds[si] === 'area') {
      for (const r of runs) {
        const upper = r.map((i) => `${xAt(i)},${y(top[i]!)}`);
        const lower = [...r].reverse().map((i) => `${xAt(i)},${y(bottom[i])}`);
        svg(
          'path',
          {
            d: `M${upper.join('L')}L${lower.join('L')}Z`,
            class: 'gn-chart-area',
            style: `fill:${color(si)}`,
          },
          root,
        );
      }
    }
    const d = runs.map((r) => `M${r.map((i) => `${xAt(i)},${y(top[i]!)}`).join('L')}`).join('');
    const line = svg('path', { d, class: 'gn-chart-line', style: `stroke:${color(si)}` }, root);
    if (secondary[si] && twoAxes) line.classList.add('gn-chart-secondary');
    top.forEach((v, i) => {
      if (v === null || (stacked && shown[si][i] === null)) return;
      const dot = svg(
        'circle',
        {
          cx: xAt(i),
          cy: y(v),
          r: kinds[si] === 'area' ? 3 : 4,
          class: 'gn-chart-dot',
          style: `fill:${color(si)}`,
        },
        root,
      );
      svg('title', {}, dot).textContent = tip(si, i);
    });
  });

  if (series.length > 1)
    legend(
      root,
      series.map((s, i) => ({
        // the axis is named in the legend: the second axis is never told by color alone
        name: twoAxes && secondary[i] ? `${s.name} (→)` : s.name,
        color: color(i),
        line: kinds[i] !== 'bar',
      })),
      pad.left,
      12,
      false,
    );
}

/** The first series as x against the others as y (or the row number against a single one). */
function drawScatter(
  root: SVGSVGElement,
  data: RangeChartData,
  width: number,
  height: number,
  locale: string | undefined,
): void {
  const { categories, series } = data;
  const fmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const xs: Array<number | null> =
    series.length > 1 ? series[0].values : categories.map((_, i) => i + 1);
  const ys = series.length > 1 ? series.slice(1) : series;
  const xName = series.length > 1 ? series[0].name : '#';
  const xv = xs.filter((v): v is number => v !== null);
  const yv = ys.flatMap((s) => s.values).filter((v): v is number => v !== null);
  if (!xv.length || !yv.length) return;
  const ax = ticks(Math.min(...xv), Math.max(...xv));
  const ay = ticks(Math.min(0, ...yv), Math.max(0, ...yv));
  const legendH = ys.length > 1 ? 22 : 0;
  const pad = { top: 10 + legendH, right: 16, bottom: 26, left: 44 };
  const w = Math.max(10, width - pad.left - pad.right);
  const h = Math.max(10, height - pad.top - pad.bottom);
  const x = (v: number) => pad.left + ((v - ax[0]) / (ax[ax.length - 1] - ax[0])) * w;
  const y = (v: number) => pad.top + h - ((v - ay[0]) / (ay[ay.length - 1] - ay[0])) * h;
  for (const t of ay) {
    svg(
      'line',
      {
        x1: pad.left,
        x2: pad.left + w,
        y1: y(t),
        y2: y(t),
        class: t === 0 ? 'gn-chart-zero' : 'gn-chart-grid',
      },
      root,
    );
    svg(
      'text',
      { x: pad.left - 6, y: y(t), class: 'gn-chart-tick gn-chart-tick-y' },
      root,
    ).textContent = tickText(ay, t, locale);
  }
  const every = Math.ceil((ax.length * 48) / w);
  ax.forEach((t, i) => {
    if (i % every) return;
    svg('line', { x1: x(t), x2: x(t), y1: pad.top, y2: pad.top + h, class: 'gn-chart-grid' }, root);
    svg(
      'text',
      { x: x(t), y: pad.top + h + 16, class: 'gn-chart-tick gn-chart-tick-x' },
      root,
    ).textContent = tickText(ax, t, locale);
  });
  ys.forEach((s, k) => {
    const si = series.length > 1 ? k + 1 : 0;
    s.values.forEach((v, i) => {
      const xi = xs[i];
      if (v === null || xi === null) return;
      const dot = svg(
        'circle',
        {
          cx: x(xi),
          cy: y(v),
          r: 5,
          class: 'gn-chart-dot gn-chart-point',
          style: `fill:${color(si)}`,
        },
        root,
      );
      svg('title', {}, dot).textContent =
        `${categories[i]} · ${xName}: ${fmt.format(xi)}, ${s.name}: ${fmt.format(v)}`;
    });
  });
  if (ys.length > 1)
    legend(
      root,
      ys.map((s, k) => ({ name: s.name, color: color(k + 1) })),
      pad.left,
      12,
      false,
    );
}

function legend(
  root: SVGSVGElement,
  items: Array<{ name: string; color: string; line?: boolean }>,
  x: number,
  y: number,
  vertical: boolean,
): void {
  const g = svg('g', { class: 'gn-chart-legend' }, root);
  let cx = x;
  items.forEach((item, i) => {
    const top = vertical ? y + i * 18 : y;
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
    if (!vertical) cx += 26 + item.name.length * 6.5;
  });
}

interface PanelSource {
  data(): RangeChartData;
  /** Events that redraw the chart. */
  events: Array<'cellValuesChanged' | 'rowDataChanged' | 'pivotChanged'>;
}

/** The panel (or inline element) a chart lives in, with its type buttons. */
function openPanel<T>(
  g: GridCore<T>,
  options: Omit<RangeChartOptions, 'range'>,
  source: PanelSource,
  defaultTypes: RangeChartType[],
) {
  let type: RangeChartType = options.type ?? 'bar';
  let seriesOptions = options.series ?? {};
  const inline = !!options.container;
  // an inline chart sits outside the grid: it carries the grid's theme classes for its colors
  const panel = el(
    'div',
    inline ? `gn-chart gn-chart-inline ${g.opts.theme ?? ''}`.trim() : 'gn-chart',
  );
  panel.setAttribute('role', inline ? 'figure' : 'dialog');
  const head = el('div', 'gn-chart-head', panel);
  const title = el('span', 'gn-chart-title', head);
  const types = el('div', 'gn-chart-types', head);
  types.setAttribute('role', 'group');
  types.setAttribute('aria-label', g.text('chartTypes'));
  const plot = el('div', 'gn-chart-plot', panel);
  const list = options.types ?? defaultTypes;
  const buttons = list.map((t) => {
    const b = el('button', 'gn-chart-type', types) as HTMLButtonElement;
    b.type = 'button';
    b.dataset.type = t;
    b.textContent = g.text(TYPE_TEXT[t]);
    b.addEventListener('click', () => {
      type = t;
      draw();
    });
    return b;
  });
  let close = () => {};
  if (!inline) {
    const x = el('button', 'gn-chart-close', head) as HTMLButtonElement;
    x.type = 'button';
    x.textContent = '×';
    x.setAttribute('aria-label', g.text('chartClose'));
    x.addEventListener('click', () => close());
    head.addEventListener('pointerdown', (e) => drag(e, panel));
  }
  (options.container ?? g.root).appendChild(panel);

  const draw = () => {
    const data = source.data();
    title.textContent =
      options.title ?? (data.series.map((s) => s.name).join(', ') || g.text('chartTitle'));
    panel.setAttribute('aria-label', title.textContent || g.text('chartTitle'));
    for (const b of buttons) {
      const on = b.dataset.type === type;
      b.classList.toggle('gn-active', on);
      b.setAttribute('aria-pressed', String(on));
    }
    const w = plot.clientWidth || (inline ? 480 : 420);
    const h = plot.clientHeight || 240;
    plot.replaceChildren(drawChart(data, type, w, h, g.opts.locale, seriesOptions));
    return data;
  };
  let frame = 0;
  const redrawSoon = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => draw());
  };
  const offs = source.events.map((name) => g.events.on(name, redrawSoon));
  const base = {
    element: panel,
    get type() {
      return type;
    },
    setType(t: RangeChartType) {
      type = t;
      draw();
    },
    setSeries(s: Record<string, RangeChartSeriesOptions>) {
      seriesOptions = s;
      draw();
    },
    getData: () => source.data(),
    close() {
      cancelAnimationFrame(frame);
      offs.forEach((off) => off());
      panel.remove();
    },
    draw,
  };
  close = () => base.close();
  return base;
}

/** Opens a chart of a range: a panel over the grid, or drawn into `options.container`. */
export function openRangeChart<T>(
  g: GridCore<T>,
  options: RangeChartOptions = {},
): RangeChartHandle | null {
  let range = options.range ?? g.selection.range ?? null;
  if (!range) return null;
  const panel = openPanel(
    g,
    options,
    { data: () => rangeChartData(g, range!), events: ['cellValuesChanged', 'rowDataChanged'] },
    ['bar', 'line', 'pie'],
  );
  const handle: RangeChartHandle = {
    element: panel.element,
    get type() {
      return panel.type;
    },
    setType: panel.setType,
    setSeries: panel.setSeries,
    setRange(r) {
      const next = r ?? g.selection.range;
      if (next) range = next;
      panel.draw();
    },
    getData: panel.getData,
    close: panel.close,
  };
  panel.draw();
  return handle;
}

/**
 * Opens a chart of a pivot: of `options.pivot`, else of the grid's pivot mode (followed as it
 * changes). Null when neither is there.
 */
export function openPivotChart<T>(
  g: GridCore<T>,
  options: PivotChartOptions<T> = {},
): PivotChartHandle<T> | null {
  let config: PivotConfig<T> | null = options.pivot ?? null;
  const current = () => config ?? g.pivot.config;
  if (!current()) return null;
  const panel = openPanel(
    g,
    { ...options, title: options.title ?? undefined },
    {
      data: () => {
        const c = current();
        return c
          ? pivotChartData(g.pivot.compute(c), g.opts.locale)
          : { categories: [], series: [] };
      },
      events: ['cellValuesChanged', 'rowDataChanged', 'pivotChanged'],
    },
    ['bar', 'stackedBar', 'line', 'area', 'pie'],
  );
  const handle: PivotChartHandle<T> = {
    element: panel.element,
    get type() {
      return panel.type;
    },
    setType: panel.setType,
    setSeries: panel.setSeries,
    setPivot(c) {
      config = c;
      panel.draw();
    },
    getData: panel.getData,
    close: panel.close,
  };
  panel.draw();
  return handle;
}

/** Moves the floating panel by its header. */
function drag(e: PointerEvent, panel: HTMLElement): void {
  if (e.button !== 0 || (e.target as Element).closest('button')) return;
  const startX = e.clientX - panel.offsetLeft;
  const startY = e.clientY - panel.offsetTop;
  const move = (ev: PointerEvent) => {
    panel.style.left = `${ev.clientX - startX}px`;
    panel.style.top = `${ev.clientY - startY}px`;
    panel.style.right = 'auto';
  };
  const up = () => {
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerup', up);
  };
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', up);
}
