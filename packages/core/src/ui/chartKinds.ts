/**
 * The chart kinds: each says what its legend holds and draws its marks into an area of the
 * SVG. The panel, the layout of title, legend and plot, and export live in RangeChart.ts.
 *
 * Every mark of a category carries `data-i` (the category's index), so the panel can find it
 * for cross-filtering; a mark without it (a histogram bin, "Other") is not a category. Marks of
 * one of several series also carry `data-s` (the series' index), for the arrow keys. A mark
 * is anything with a `<title>`: the keyboard visits those and reads the title out.
 */
import {
  type Area,
  type LegendItem,
  type Paint,
  SLOTS,
  axisTicks,
  dataLabel,
  drawAxisTitles,
  axisTitleRoom,
  svg,
  textWidth,
  tickText,
  ticks,
  tip,
} from './chartParts';

/** Numbers of a cell range, ready to chart: one category per row, one series per column. */
export interface RangeChartData {
  /**
   * The category names, one per data row of the range (group rows left out): the range's
   * first column when it holds text or dates, else the row numbers.
   */
  categories: string[];
  /**
   * One series per number column: its column id, its name (the header) and a value per
   * category (null where the cell is empty or not a number).
   */
  series: Array<{ colId: string; name: string; values: Array<number | null> }>;
}

/**
 * Chart kinds. `bar`, `line`, `area` draw each series side by side or over each other;
 * `stackedBar` / `percentBar` / `stackedArea` stack the series (the percent kind scales every
 * category to 100%); `combo` draws the first series as bars and the others as lines (or as
 * `series` says); `scatter` plots the first series as x against the others; `pie` and
 * `doughnut` the first series; `histogram` counts the first series' values in bins;
 * `waterfall` adds up the first series step by step to a total; `treemap` sizes a box per
 * category by the first series; `heatmap` colors every value (categories down, series
 * across); `radar` draws each series round the categories; `boxPlot` the spread of each
 * series (quartiles, whiskers at 1.5 IQR, outliers).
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
  | 'combo'
  | 'doughnut'
  | 'histogram'
  | 'waterfall'
  | 'treemap'
  | 'heatmap'
  | 'radar'
  | 'boxPlot';

/** How one series is drawn in `bar`, `line`, `area` and `combo` charts. */
export interface RangeChartSeriesOptions {
  /** Draw this series as bars, a line or an area, whatever the chart type. */
  type?: 'bar' | 'line' | 'area';
  /** `'secondary'` puts the series on a second value axis at the right. */
  axis?: 'primary' | 'secondary';
}

/** How a chart looks: what the format panel edits, and `setFormat` sets. */
export interface ChartFormat {
  /** Series (by column id) left out of the chart. */
  hidden?: string[];
  /**
   * Colors by series column id; in a pie, doughnut or treemap by category name; in a waterfall
   * by `increase`, `decrease` and `total`; in a heatmap by `heat`. Any CSS color.
   */
  colors?: Record<string, string>;
  /** Where the legend goes. Default `top` (`right` for pies), and none with one series. */
  legend?: 'top' | 'right' | 'bottom' | 'none';
  /** Writes the values on the marks. */
  dataLabels?: boolean;
  /** The category (x) axis title, in charts with axes. */
  xTitle?: string;
  /** The value (y) axis title, in charts with axes. */
  yTitle?: string;
  /** Fixes the bottom of the value axis (charts with a value axis, not the 100% one). */
  yMin?: number;
  /** Fixes the top of the value axis (charts with a value axis, not the 100% one). */
  yMax?: number;
}

/** Texts the kinds write, from the grid's locale. */
export interface ChartTexts {
  other: string;
  total: string;
  increase: string;
  decrease: string;
  /** `{from}`, `{to}`, `{count}` */
  bin: string;
  /** `{min}`, `{q1}`, `{median}`, `{q3}`, `{max}` */
  box: string;
}

export const DEFAULT_TEXTS: ChartTexts = {
  other: 'Other',
  total: 'Total',
  increase: 'Increase',
  decrease: 'Decrease',
  bin: '{from} to {to}: {count}',
  box: 'min {min}, Q1 {q1}, median {median}, Q3 {q3}, max {max}',
};

/** What a kind draws with. */
export interface KindContext {
  root: SVGSVGElement;
  /** The data without the hidden series. */
  data: RangeChartData;
  type: RangeChartType;
  area: Area;
  paint: Paint;
  locale?: string;
  fmt: Intl.NumberFormat;
  format: ChartFormat;
  series: Record<string, RangeChartSeriesOptions>;
  texts: ChartTexts;
}

export interface ChartKind {
  legend(ctx: Omit<KindContext, 'root' | 'area'>): LegendItem[];
  /** Where the legend goes unless the format says. */
  legendAt?: 'top' | 'right';
  draw(ctx: KindContext): void;
}

const fill = (color: string) => `fill:${color}`;
const fillText = (s: string, vars: Record<string, string>) =>
  s.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);
const short = (s: string, n = 12) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function markOf<E extends Element>(e: E, i: number, series?: number): E {
  e.setAttribute('data-i', String(i));
  if (series !== undefined) e.setAttribute('data-s', String(series));
  return e;
}

// ------------------------------------------------------------------ axes

interface Plot {
  /** The box inside the axes. */
  box: Area;
  /** Value to y (clamped to the box). */
  y: (v: number) => number;
  /** A second value axis at the right, when asked. */
  y2?: (v: number) => number;
}

/**
 * Draws the value axis (grid lines, labels on the left, an optional second one on the right)
 * and the axis titles, and returns the plot box inside them.
 */
function valueAxes(
  ctx: KindContext,
  axis: number[],
  label: (v: number) => string,
  right?: { axis: number[]; label: (v: number) => string },
): Plot {
  const { root, area, format } = ctx;
  const room = axisTitleRoom(format.xTitle, format.yTitle);
  const left = Math.max(30, Math.min(80, Math.max(...axis.map((t) => textWidth(label(t)))) + 12));
  const pad = {
    top: 10,
    right: right ? 48 : 12,
    bottom: 26 + room.bottom,
    left: left + room.left,
  };
  const box: Area = {
    x: area.x + pad.left,
    y: area.y + pad.top,
    width: Math.max(10, area.width - pad.left - pad.right),
    height: Math.max(10, area.height - pad.top - pad.bottom),
  };
  const scale = (a: number[]) => {
    const lo = a[0];
    const hi = a[a.length - 1];
    const span = hi - lo || 1;
    return (v: number) => {
      const y = box.y + box.height - ((v - lo) / span) * box.height;
      return Math.max(box.y, Math.min(box.y + box.height, y));
    };
  };
  const y = scale(axis);
  for (const t of axis) {
    svg(
      'line',
      {
        x1: box.x,
        x2: box.x + box.width,
        y1: y(t),
        y2: y(t),
        class: t === 0 ? 'gn-chart-zero' : 'gn-chart-grid',
      },
      root,
    );
    svg(
      'text',
      { x: box.x - 6, y: y(t), class: 'gn-chart-tick gn-chart-tick-y' },
      root,
    ).textContent = label(t);
  }
  let y2: Plot['y2'];
  if (right) {
    y2 = scale(right.axis);
    for (const t of right.axis)
      svg(
        'text',
        { x: box.x + box.width + 6, y: y2(t), class: 'gn-chart-tick gn-chart-tick-y2' },
        root,
      ).textContent = right.label(t);
  }
  drawAxisTitles(root, area, format.xTitle, format.yTitle);
  return { box, y, y2 };
}

/** Labels under the plot, one per band; skips labels that would collide. */
function bandLabels(root: Element, box: Area, labels: string[]): void {
  const n = labels.length;
  if (!n) return;
  const band = box.width / n;
  const every = Math.ceil((n * 48) / box.width);
  labels.forEach((c, i) => {
    if (i % every) return;
    svg(
      'text',
      {
        x: box.x + band * (i + 0.5),
        y: box.y + box.height + 16,
        class: 'gn-chart-tick gn-chart-tick-x',
      },
      root,
    ).textContent = short(c);
  });
}

/** The value range of a value axis: the data's (with 0), unless the format fixes it. */
function valueAxis(values: number[], format: ChartFormat): number[] {
  const lo = Math.min(0, ...values);
  const hi = Math.max(0, ...values);
  return axisTicks(lo, hi, format.yMin, format.yMax);
}

// ------------------------------------------------------------------ pie, doughnut

interface Part {
  name: string;
  value: number;
  /** The category, or -1 for "Other". */
  i: number;
}

function pieParts(ctx: Omit<KindContext, 'root' | 'area'>): Part[] {
  const s = ctx.data.series[0];
  if (!s) return [];
  let parts: Part[] = ctx.data.categories
    .map((name, i) => ({ name, value: Math.max(0, s.values[i] ?? 0), i }))
    .filter((p) => p.value > 0);
  // slices past the last slot fold into "Other"
  if (parts.length > SLOTS) {
    const rest = parts.slice(SLOTS - 1).reduce((t, p) => t + p.value, 0);
    parts = [...parts.slice(0, SLOTS - 1), { name: ctx.texts.other, value: rest, i: -1 }];
  }
  return parts;
}

const pieColor = (ctx: Omit<KindContext, 'root' | 'area'>, p: Part, k: number) =>
  ctx.paint(k, p.name);

const pie: ChartKind = {
  legendAt: 'right',
  legend: (ctx) => pieParts(ctx).map((p, k) => ({ name: p.name, color: pieColor(ctx, p, k) })),
  draw(ctx) {
    const { root, area, fmt } = ctx;
    const parts = pieParts(ctx);
    const total = parts.reduce((t, p) => t + p.value, 0) || 1;
    const r = Math.max(10, Math.min(area.width, area.height) / 2 - 12);
    const inner = ctx.type === 'doughnut' ? r * 0.58 : 0;
    const cx = area.x + area.width / 2;
    const cy = area.y + area.height / 2;
    const pt = (a: number, rad: number) => `${cx + rad * Math.cos(a)},${cy + rad * Math.sin(a)}`;
    let a0 = -Math.PI / 2;
    parts.forEach((p, k) => {
      const a1 = a0 + (p.value / total) * Math.PI * 2;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      let d: string;
      if (parts.length === 1) {
        // a full circle (a ring for a doughnut)
        d = `M${cx - r},${cy}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0`;
        if (inner)
          d += `M${cx - inner},${cy}a${inner},${inner} 0 1,1 ${2 * inner},0a${inner},${inner} 0 1,1 ${-2 * inner},0`;
      } else if (inner) {
        d = `M${pt(a0, r)}A${r},${r} 0 ${large} 1 ${pt(a1, r)}L${pt(a1, inner)}A${inner},${inner} 0 ${large} 0 ${pt(a0, inner)}Z`;
      } else d = `M${cx},${cy}L${pt(a0, r)}A${r},${r} 0 ${large} 1 ${pt(a1, r)}Z`;
      const slice = svg(
        'path',
        { d, class: 'gn-chart-mark', style: fill(pieColor(ctx, p, k)) },
        root,
      );
      if (inner && parts.length === 1) slice.setAttribute('fill-rule', 'evenodd');
      if (p.i >= 0) markOf(slice, p.i);
      const pct = Math.round((p.value / total) * 100);
      tip(slice, `${p.name}: ${fmt.format(p.value)} (${pct}%)`);
      if (ctx.format.dataLabels && a1 - a0 > 0.3) {
        const mid = (a0 + a1) / 2;
        const at = inner ? (r + inner) / 2 : r * 0.65;
        dataLabel(
          root,
          cx + at * Math.cos(mid),
          cy + at * Math.sin(mid),
          `${pct}%`,
          'gn-chart-label-in',
        );
      }
      a0 = a1;
    });
    if (inner) {
      // the total in the hole
      svg('text', { x: cx, y: cy - 8, class: 'gn-chart-center-label' }, root).textContent =
        ctx.texts.total;
      svg('text', { x: cx, y: cy + 10, class: 'gn-chart-center-value' }, root).textContent =
        fmt.format(parts.reduce((t, p) => t + p.value, 0));
    }
  },
};

// ------------------------------------------------------------------ bars, lines, areas

type Kind = 'bar' | 'line' | 'area';

function cartesianShape(ctx: Omit<KindContext, 'root' | 'area'>) {
  const { type, data } = ctx;
  const stacked = type === 'stackedBar' || type === 'percentBar' || type === 'stackedArea';
  const base: Kind =
    type === 'stackedArea' || type === 'area' ? 'area' : type === 'line' ? 'line' : 'bar';
  const kinds: Kind[] = data.series.map((s, i) => {
    if (stacked) return base;
    const own = ctx.series[s.colId]?.type;
    if (own) return own;
    return type === 'combo' ? (i === 0 ? 'bar' : 'line') : base;
  });
  // stacked charts share one axis; otherwise a series may ask for the secondary one
  const secondary = data.series.map((s) => !stacked && ctx.series[s.colId]?.axis === 'secondary');
  const twoAxes = secondary.some(Boolean) && secondary.some((x) => !x);
  return { stacked, kinds, secondary, twoAxes };
}

const cartesian: ChartKind = {
  legend(ctx) {
    const { kinds, secondary, twoAxes } = cartesianShape(ctx);
    if (ctx.data.series.length < 2) return [];
    return ctx.data.series.map((s, i) => ({
      // the axis is named in the legend: the second axis is never told by color alone
      name: twoAxes && secondary[i] ? `${s.name} (→)` : s.name,
      color: ctx.paint(i, s.colId),
      line: kinds[i] !== 'bar',
      key: s.colId,
    }));
  },
  draw(ctx) {
    const { root, data, type, fmt, locale, format } = ctx;
    const { categories, series } = data;
    const { stacked, kinds, secondary, twoAxes } = cartesianShape(ctx);
    const percent = type === 'percentBar';
    const color = (si: number) => ctx.paint(si, series[si].colId);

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
    const values = (pick: (si: number) => boolean): number[] => {
      const all: number[] = [];
      shown.forEach((vals, si) => {
        if (!pick(si)) return;
        if (stacked) all.push(...highs[si], ...lows[si]);
        else for (const v of vals) if (v !== null) all.push(v);
      });
      return all;
    };
    const axisL = percent
      ? [0, 25, 50, 75, 100]
      : valueAxis(
          values((si) => !secondary[si] || !twoAxes),
          format,
        );
    const axisR = twoAxes
      ? ticks(
          Math.min(0, ...values((si) => secondary[si])),
          Math.max(0, ...values((si) => secondary[si])),
        )
      : null;
    const label = (v: number) => (percent ? `${Math.round(v)}%` : tickText(axisL, v, locale));
    const plot = valueAxes(
      ctx,
      axisL,
      label,
      axisR ? { axis: axisR, label: (v) => tickText(axisR, v, locale) } : undefined,
    );
    const { box } = plot;
    const yOf = (si: number) => (secondary[si] && twoAxes ? plot.y2! : plot.y);
    bandLabels(root, box, categories);
    const n = categories.length;
    const band = box.width / n;
    const tipText = (si: number, i: number) => {
      const raw = series[si].values[i];
      const text = raw === null ? '–' : fmt.format(raw);
      return `${categories[i]} · ${series[si].name}: ${text}${percent && shown[si][i] !== null ? ` (${Math.round(shown[si][i]!)}%)` : ''}`;
    };
    const labelText = (si: number, i: number) =>
      percent ? `${Math.round(shown[si][i] ?? 0)}%` : fmt.format(series[si].values[i] ?? 0);

    // bars: side by side, or one stacked bar per category
    const barIdx = series.map((_, si) => si).filter((si) => kinds[si] === 'bar');
    const groupW = band * 0.72;
    const slots = stacked ? 1 : barIdx.length;
    const gap = slots > 1 ? 2 : 0;
    const barW = Math.max(1, (groupW - gap * (slots - 1)) / Math.max(1, slots));
    const zero = Math.max(axisL[0], Math.min(axisL[axisL.length - 1], 0));
    barIdx.forEach((si, k) => {
      const y = yOf(si);
      shown[si].forEach((v, i) => {
        if (v === null) return;
        const from = stacked ? lows[si][i] : secondary[si] && twoAxes ? 0 : zero;
        const to = stacked ? highs[si][i] : v;
        if (from === to && stacked) return;
        const x = box.x + band * i + (band - groupW) / 2 + (stacked ? 0 : k * (barW + gap));
        const top = Math.min(y(to), y(from));
        const height = Math.max(1, Math.abs(y(to) - y(from)));
        const bar = svg(
          'rect',
          {
            x,
            y: top,
            width: barW,
            height,
            rx: stacked ? 1 : Math.min(4, barW / 2),
            class: 'gn-chart-mark',
            style: fill(color(si)),
          },
          root,
        );
        markOf(bar, i, si);
        tip(bar, tipText(si, i));
        if (format.dataLabels) {
          if (stacked) {
            if (height > 14)
              dataLabel(
                root,
                x + barW / 2,
                top + height / 2,
                labelText(si, i),
                'gn-chart-label-in',
              );
          } else {
            const above = v >= 0;
            dataLabel(root, x + barW / 2, above ? top - 7 : top + height + 7, labelText(si, i));
          }
        }
      });
    });

    // areas and lines, drawn over the bars; stacked areas fill down to the series below
    series.forEach((_, si) => {
      if (kinds[si] === 'bar') return;
      const y = yOf(si);
      const xAt = (i: number) => box.x + band * (i + 0.5);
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
              style: fill(color(si)),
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
            style: fill(color(si)),
          },
          root,
        );
        markOf(dot, i, si);
        tip(dot, tipText(si, i));
        if (format.dataLabels) dataLabel(root, xAt(i), y(v) - 10, labelText(si, i));
      });
    });
  },
};

// ------------------------------------------------------------------ scatter

const scatter: ChartKind = {
  legend(ctx) {
    const { series } = ctx.data;
    const ys = series.length > 1 ? series.slice(1) : series;
    if (ys.length < 2) return [];
    return ys.map((s, k) => ({ name: s.name, color: ctx.paint(k + 1, s.colId), key: s.colId }));
  },
  draw(ctx) {
    const { root, data, fmt, locale, format } = ctx;
    const { categories, series } = data;
    const xs: Array<number | null> =
      series.length > 1 ? series[0].values : categories.map((_, i) => i + 1);
    const ys = series.length > 1 ? series.slice(1) : series;
    const xName = series.length > 1 ? series[0].name : '#';
    const xv = xs.filter((v): v is number => v !== null);
    const yv = ys.flatMap((s) => s.values).filter((v): v is number => v !== null);
    if (!xv.length || !yv.length) return;
    const ax = ticks(Math.min(...xv), Math.max(...xv));
    const ay = valueAxis(yv, format);
    const plot = valueAxes(ctx, ay, (t) => tickText(ay, t, locale));
    const { box, y } = plot;
    const x = (v: number) => box.x + ((v - ax[0]) / (ax[ax.length - 1] - ax[0])) * box.width;
    const every = Math.ceil((ax.length * 48) / box.width);
    ax.forEach((t, i) => {
      if (i % every) return;
      svg(
        'line',
        { x1: x(t), x2: x(t), y1: box.y, y2: box.y + box.height, class: 'gn-chart-grid' },
        root,
      );
      svg(
        'text',
        { x: x(t), y: box.y + box.height + 16, class: 'gn-chart-tick gn-chart-tick-x' },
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
            style: fill(ctx.paint(si, s.colId)),
          },
          root,
        );
        markOf(dot, i, si);
        tip(dot, `${categories[i]} · ${xName}: ${fmt.format(xi)}, ${s.name}: ${fmt.format(v)}`);
        if (format.dataLabels) dataLabel(root, x(xi), y(v) - 11, fmt.format(v));
      });
    });
  },
};

// ------------------------------------------------------------------ histogram

const histogram: ChartKind = {
  legend: () => [],
  draw(ctx) {
    const { root, data, fmt, locale, format, texts } = ctx;
    const s = data.series[0];
    const values = (s?.values ?? []).filter((v): v is number => v !== null);
    if (!values.length) return;
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    // Sturges' rule for the number of bins, on round edges
    const want = Math.max(1, Math.ceil(Math.log2(values.length) + 1));
    const edges = lo === hi ? [lo, lo + 1] : ticks(lo, hi, want);
    const counts = edges.slice(0, -1).map(() => 0);
    for (const v of values) {
      let b = edges.findIndex((e, i) => i < edges.length - 1 && v >= e && v < edges[i + 1]);
      if (b < 0) b = counts.length - 1; // the top edge belongs to the last bin
      counts[b]++;
    }
    // counts are whole numbers: whole steps on the axis
    const most = Math.max(1, ...counts);
    const axis =
      most <= 5 && format.yMax === undefined
        ? Array.from({ length: most + 1 }, (_, i) => i)
        : axisTicks(0, most, format.yMin, format.yMax);
    const plot = valueAxes(ctx, axis, (t) => tickText(axis, t, locale));
    const { box, y } = plot;
    const bw = box.width / counts.length;
    const edgeText = (v: number) => tickText(edges, v, locale);
    counts.forEach((c, b) => {
      const top = y(c);
      const bar = svg(
        'rect',
        {
          x: box.x + b * bw + 0.5,
          y: top,
          width: Math.max(1, bw - 1),
          height: Math.max(c ? 1 : 0, box.y + box.height - top),
          class: 'gn-chart-mark gn-chart-bin',
          style: fill(ctx.paint(0, s.colId)),
        },
        root,
      );
      tip(
        bar,
        `${s.name} · ${fillText(texts.bin, { from: edgeText(edges[b]), to: edgeText(edges[b + 1]), count: fmt.format(c) })}`,
      );
      if (format.dataLabels && c) dataLabel(root, box.x + (b + 0.5) * bw, top - 7, fmt.format(c));
    });
    const every = Math.ceil((edges.length * 40) / box.width);
    edges.forEach((e, i) => {
      if (i % every) return;
      svg(
        'text',
        { x: box.x + i * bw, y: box.y + box.height + 16, class: 'gn-chart-tick gn-chart-tick-x' },
        root,
      ).textContent = edgeText(e);
    });
  },
};

// ------------------------------------------------------------------ waterfall

const waterfallColors = (ctx: Omit<KindContext, 'root' | 'area'>) => ({
  increase: ctx.paint(2, 'increase'),
  decrease: ctx.paint(7, 'decrease'),
  total: ctx.paint(0, 'total'),
});

const waterfall: ChartKind = {
  legend(ctx) {
    const c = waterfallColors(ctx);
    const { texts } = ctx;
    return [
      { name: texts.increase, color: c.increase },
      { name: texts.decrease, color: c.decrease },
      { name: texts.total, color: c.total },
    ];
  },
  draw(ctx) {
    const { root, data, fmt, locale, format, texts } = ctx;
    const s = data.series[0];
    if (!s) return;
    const colors = waterfallColors(ctx);
    const steps: Array<{
      name: string;
      from: number;
      to: number;
      kind: keyof typeof colors;
      i: number;
    }> = [];
    let run = 0;
    s.values.forEach((v, i) => {
      const d = v ?? 0;
      steps.push({
        name: data.categories[i],
        from: run,
        to: run + d,
        kind: d < 0 ? 'decrease' : 'increase',
        i,
      });
      run += d;
    });
    steps.push({ name: texts.total, from: 0, to: run, kind: 'total', i: -1 });
    const axis = valueAxis(
      steps.flatMap((st) => [st.from, st.to]),
      format,
    );
    const plot = valueAxes(ctx, axis, (t) => tickText(axis, t, locale));
    const { box, y } = plot;
    bandLabels(
      root,
      box,
      steps.map((st) => st.name),
    );
    const band = box.width / steps.length;
    const bw = band * 0.66;
    steps.forEach((st, k) => {
      const x = box.x + band * k + (band - bw) / 2;
      const top = Math.min(y(st.from), y(st.to));
      const height = Math.max(1, Math.abs(y(st.to) - y(st.from)));
      const bar = svg(
        'rect',
        {
          x,
          y: top,
          width: bw,
          height,
          rx: 2,
          class: `gn-chart-mark gn-chart-${st.kind}`,
          style: fill(colors[st.kind]),
        },
        root,
      );
      if (st.i >= 0) markOf(bar, st.i);
      const delta = st.to - st.from;
      tip(
        bar,
        st.kind === 'total'
          ? `${st.name}: ${fmt.format(st.to)}`
          : `${st.name}: ${delta >= 0 ? '+' : ''}${fmt.format(delta)} → ${fmt.format(st.to)}`,
      );
      if (format.dataLabels)
        dataLabel(
          root,
          x + bw / 2,
          top - 7,
          st.kind === 'total' ? fmt.format(st.to) : `${delta >= 0 ? '+' : ''}${fmt.format(delta)}`,
        );
      // a thin line from this bar's end to the next bar
      if (k < steps.length - 1)
        svg(
          'line',
          { x1: x + bw, x2: x + band, y1: y(st.to), y2: y(st.to), class: 'gn-chart-connector' },
          root,
        );
    });
  },
};

// ------------------------------------------------------------------ treemap

interface Tile {
  i: number;
  name: string;
  value: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Squarified treemap layout (Bruls, Huizing, van Wijk): boxes close to squares. */
export function squarify(
  items: Array<{ i: number; name: string; value: number }>,
  rect: Area,
): Tile[] {
  const total = items.reduce((t, p) => t + p.value, 0);
  if (!total || rect.width <= 0 || rect.height <= 0) return [];
  const scale = (rect.width * rect.height) / total;
  const queue = [...items]
    .sort((a, b) => b.value - a.value)
    .map((p) => ({ ...p, area: p.value * scale }));
  const out: Tile[] = [];
  let { x, y, width: w, height: h } = rect;
  const worst = (row: typeof queue, side: number) => {
    const s = row.reduce((t, p) => t + p.area, 0);
    const max = Math.max(...row.map((p) => p.area));
    const min = Math.min(...row.map((p) => p.area));
    return Math.max((side * side * max) / (s * s), (s * s) / (side * side * min));
  };
  const lay = (row: typeof queue) => {
    const s = row.reduce((t, p) => t + p.area, 0);
    if (w >= h) {
      const cw = s / h;
      let cy = y;
      for (const p of row) {
        const ph = p.area / cw;
        out.push({ i: p.i, name: p.name, value: p.value, x, y: cy, w: cw, h: ph });
        cy += ph;
      }
      x += cw;
      w -= cw;
    } else {
      const rh = s / w;
      let cx = x;
      for (const p of row) {
        const pw = p.area / rh;
        out.push({ i: p.i, name: p.name, value: p.value, x: cx, y, w: pw, h: rh });
        cx += pw;
      }
      y += rh;
      h -= rh;
    }
  };
  let row: typeof queue = [];
  while (queue.length) {
    const side = Math.min(w, h);
    const next = queue[0];
    if (!row.length || worst([...row, next], side) <= worst(row, side)) {
      row.push(next);
      queue.shift();
    } else {
      lay(row);
      row = [];
    }
  }
  if (row.length) lay(row);
  return out;
}

const treemap: ChartKind = {
  legend: () => [],
  draw(ctx) {
    const { root, data, area, fmt, format } = ctx;
    const s = data.series[0];
    if (!s) return;
    const items = data.categories
      .map((name, i) => ({ i, name, value: Math.max(0, s.values[i] ?? 0) }))
      .filter((p) => p.value > 0);
    const total = items.reduce((t, p) => t + p.value, 0);
    const inset = { x: area.x + 4, y: area.y + 4, width: area.width - 8, height: area.height - 8 };
    for (const t of squarify(items, inset)) {
      const box = svg(
        'rect',
        {
          x: t.x + 1,
          y: t.y + 1,
          width: Math.max(0, t.w - 2),
          height: Math.max(0, t.h - 2),
          rx: 3,
          class: 'gn-chart-mark gn-chart-tile',
          style: fill(ctx.paint(t.i, t.name)),
        },
        root,
      );
      markOf(box, t.i);
      const pct = Math.round((t.value / total) * 100);
      tip(box, `${t.name}: ${fmt.format(t.value)} (${pct}%)`);
      // the name, and the value under it, where they fit
      if (t.w > 44 && t.h > 20) {
        const room = Math.floor((t.w - 12) / 6.5);
        svg('text', { x: t.x + 7, y: t.y + 14, class: 'gn-chart-tile-label' }, root).textContent =
          short(t.name, room);
        if (t.h > 36 && (format.dataLabels ?? true))
          svg(
            'text',
            { x: t.x + 7, y: t.y + 30, class: 'gn-chart-tile-label gn-chart-tile-value' },
            root,
          ).textContent = short(fmt.format(t.value), room);
      }
    }
  },
};

// ------------------------------------------------------------------ heatmap

const heatmap: ChartKind = {
  legend: () => [],
  draw(ctx) {
    const { root, data, area, fmt, format } = ctx;
    const { categories, series } = data;
    const all = series.flatMap((s) => s.values).filter((v): v is number => v !== null);
    if (!all.length) return;
    const lo = format.yMin ?? Math.min(...all);
    const hi = format.yMax ?? Math.max(...all);
    const span = hi - lo || 1;
    const left = Math.min(120, Math.max(...categories.map((c) => textWidth(short(c)))) + 12);
    const bottom = 24;
    const box: Area = {
      x: area.x + left,
      y: area.y + 6,
      width: Math.max(10, area.width - left - 8),
      height: Math.max(10, area.height - 6 - bottom),
    };
    const cw = box.width / series.length;
    const ch = box.height / categories.length;
    const base = ctx.paint(0, 'heat');
    categories.forEach((c, i) => {
      if (ch >= 11 || i % Math.ceil(11 / ch) === 0)
        svg(
          'text',
          { x: box.x - 6, y: box.y + ch * (i + 0.5), class: 'gn-chart-tick gn-chart-tick-y' },
          root,
        ).textContent = short(c);
      series.forEach((s, k) => {
        const v = s.values[i];
        const x = box.x + k * cw;
        const y = box.y + i * ch;
        const share = v === null ? 0 : Math.max(0, Math.min(1, (v - lo) / span));
        const pct = Math.round(8 + share * 92);
        const cell = svg(
          'rect',
          {
            x: x + 0.5,
            y: y + 0.5,
            width: Math.max(0, cw - 1),
            height: Math.max(0, ch - 1),
            class: v === null ? 'gn-chart-heat-empty' : 'gn-chart-mark gn-chart-heat',
            style:
              v === null ? '' : fill(`color-mix(in srgb, ${base} ${pct}%, var(--gn-bg, #fff))`),
          },
          root,
        );
        markOf(cell, i, k);
        tip(cell, `${c} · ${s.name}: ${v === null ? '–' : fmt.format(v)}`);
        if (v !== null && (format.dataLabels ?? true) && cw > 30 && ch > 14)
          dataLabel(
            root,
            x + cw / 2,
            y + ch / 2,
            fmt.format(v),
            pct > 55 ? 'gn-chart-label-in' : '',
          );
      });
    });
    series.forEach((s, k) => {
      svg(
        'text',
        {
          x: box.x + cw * (k + 0.5),
          y: box.y + box.height + 14,
          class: 'gn-chart-tick gn-chart-tick-x',
        },
        root,
      ).textContent = short(s.name, Math.max(3, Math.floor(cw / 6.5)));
    });
  },
};

// ------------------------------------------------------------------ radar

const radar: ChartKind = {
  legend(ctx) {
    if (ctx.data.series.length < 2) return [];
    return ctx.data.series.map((s, i) => ({
      name: s.name,
      color: ctx.paint(i, s.colId),
      key: s.colId,
    }));
  },
  draw(ctx) {
    const { root, data, area, fmt, locale, format } = ctx;
    const { categories, series } = data;
    const n = categories.length;
    if (!n) return;
    const all = series.flatMap((s) => s.values).filter((v): v is number => v !== null);
    const axis = axisTicks(0, Math.max(0, ...all), format.yMin ?? 0, format.yMax);
    const lo = axis[0];
    const hi = axis[axis.length - 1];
    const cx = area.x + area.width / 2;
    const cy = area.y + area.height / 2;
    const r = Math.max(10, Math.min(area.width, area.height) / 2 - 30);
    const angle = (i: number) => -Math.PI / 2 + (i / n) * Math.PI * 2;
    const at = (i: number, v: number) => {
      const k = Math.max(0, Math.min(1, (v - lo) / (hi - lo || 1)));
      return [cx + r * k * Math.cos(angle(i)), cy + r * k * Math.sin(angle(i))];
    };
    // rings at the axis steps, spokes, labels
    for (const t of axis) {
      if (t === lo) continue;
      const ring = categories.map((_, i) => at(i, t).join(',')).join('L');
      svg('path', { d: `M${ring}Z`, class: 'gn-chart-grid gn-chart-ring' }, root);
      const [, ty] = at(0, t);
      svg('text', { x: cx + 4, y: ty, class: 'gn-chart-tick gn-chart-tick-r' }, root).textContent =
        tickText(axis, t, locale);
    }
    categories.forEach((c, i) => {
      const [ex, ey] = at(i, hi);
      svg('line', { x1: cx, y1: cy, x2: ex, y2: ey, class: 'gn-chart-grid' }, root);
      const cos = Math.cos(angle(i));
      const t = svg(
        'text',
        {
          x: cx + (r + 12) * cos,
          y: cy + (r + 12) * Math.sin(angle(i)),
          class: 'gn-chart-tick gn-chart-tick-spoke',
          'text-anchor': Math.abs(cos) < 0.2 ? 'middle' : cos > 0 ? 'start' : 'end',
        },
        root,
      );
      t.textContent = short(c);
    });
    series.forEach((s, si) => {
      const color = ctx.paint(si, s.colId);
      const pts = categories.map((_, i) => at(i, s.values[i] ?? lo));
      const d = `M${pts.map((p) => p.join(',')).join('L')}Z`;
      svg('path', { d, class: 'gn-chart-area gn-chart-radar-area', style: fill(color) }, root);
      svg('path', { d, class: 'gn-chart-line', style: `stroke:${color}` }, root);
      s.values.forEach((v, i) => {
        if (v === null) return;
        const [x, y] = pts[i];
        const dot = svg(
          'circle',
          { cx: x, cy: y, r: 3.5, class: 'gn-chart-dot', style: fill(color) },
          root,
        );
        markOf(dot, i, si);
        tip(dot, `${categories[i]} · ${s.name}: ${fmt.format(v)}`);
        if (format.dataLabels) dataLabel(root, x, y - 10, fmt.format(v));
      });
    });
  },
};

// ------------------------------------------------------------------ box plot

/** Quantile with linear interpolation between the closest ranks (sorted input). */
function quantile(sorted: number[], q: number): number {
  const at = (sorted.length - 1) * q;
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (at - lo);
}

/** The five numbers of a box plot, the whiskers at 1.5 IQR and the outliers beyond them. */
export function boxStats(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const q1 = quantile(sorted, 0.25);
  const median = quantile(sorted, 0.5);
  const q3 = quantile(sorted, 0.75);
  const iqr = q3 - q1;
  const inside = sorted.filter((v) => v >= q1 - 1.5 * iqr && v <= q3 + 1.5 * iqr);
  return {
    min: sorted[0],
    max: sorted[sorted.length - 1],
    q1,
    median,
    q3,
    low: inside[0] ?? q1,
    high: inside[inside.length - 1] ?? q3,
    outliers: sorted.filter((v) => v < q1 - 1.5 * iqr || v > q3 + 1.5 * iqr),
  };
}

const boxPlot: ChartKind = {
  legend: () => [],
  draw(ctx) {
    const { root, data, fmt, locale, format, texts } = ctx;
    const sets = data.series
      .map((s, si) => ({ s, si, v: s.values.filter((x): x is number => x !== null) }))
      .filter((x) => x.v.length);
    if (!sets.length) return;
    const all = sets.flatMap((x) => x.v);
    const axis = axisTicks(Math.min(...all), Math.max(...all), format.yMin, format.yMax);
    const plot = valueAxes(ctx, axis, (t) => tickText(axis, t, locale));
    const { box, y } = plot;
    bandLabels(
      root,
      box,
      sets.map((x) => x.s.name),
    );
    const band = box.width / sets.length;
    const bw = Math.min(60, band * 0.5);
    sets.forEach(({ s, si, v }, k) => {
      const st = boxStats(v);
      const color = ctx.paint(si, s.colId);
      const cx = box.x + band * (k + 0.5);
      const g = svg('g', { class: 'gn-chart-box' }, root);
      svg('line', { x1: cx, x2: cx, y1: y(st.high), y2: y(st.q3), class: 'gn-chart-whisker' }, g);
      svg('line', { x1: cx, x2: cx, y1: y(st.q1), y2: y(st.low), class: 'gn-chart-whisker' }, g);
      for (const w of [st.low, st.high])
        svg(
          'line',
          { x1: cx - bw / 4, x2: cx + bw / 4, y1: y(w), y2: y(w), class: 'gn-chart-whisker' },
          g,
        );
      const rect = svg(
        'rect',
        {
          x: cx - bw / 2,
          y: y(st.q3),
          width: bw,
          height: Math.max(1, y(st.q1) - y(st.q3)),
          rx: 2,
          class: 'gn-chart-mark gn-chart-box-body',
          style: fill(color),
        },
        g,
      );
      tip(
        rect,
        `${s.name}: ${fillText(texts.box, {
          min: fmt.format(st.min),
          q1: fmt.format(st.q1),
          median: fmt.format(st.median),
          q3: fmt.format(st.q3),
          max: fmt.format(st.max),
        })}`,
      );
      svg(
        'line',
        {
          x1: cx - bw / 2,
          x2: cx + bw / 2,
          y1: y(st.median),
          y2: y(st.median),
          class: 'gn-chart-median',
        },
        g,
      );
      for (const o of st.outliers) {
        const dot = svg(
          'circle',
          { cx, cy: y(o), r: 3, class: 'gn-chart-dot gn-chart-outlier', style: `stroke:${color}` },
          g,
        );
        tip(dot, `${s.name}: ${fmt.format(o)}`);
      }
      if (format.dataLabels)
        dataLabel(
          root,
          cx + bw / 2 + 4,
          y(st.median),
          fmt.format(st.median),
          'gn-chart-label-start',
        );
    });
  },
};

/** The drawer of each chart type. */
export const KINDS: Record<RangeChartType, ChartKind> = {
  bar: cartesian,
  line: cartesian,
  area: cartesian,
  stackedBar: cartesian,
  percentBar: cartesian,
  stackedArea: cartesian,
  combo: cartesian,
  scatter,
  pie,
  doughnut: pie,
  histogram,
  waterfall,
  treemap,
  heatmap,
  radar,
  boxPlot,
};
