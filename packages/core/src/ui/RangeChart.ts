import type { CellRange, RowNode } from '../types';
import type { GridCore } from '../core/GridCore';
import type { Column } from '../model/ColumnModel';
import { el } from './elements';
import { toNumber } from '../utils/value';

export type RangeChartType = 'bar' | 'line' | 'pie';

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
}

/** An open chart: it follows edits of its cells until closed. */
export interface RangeChartHandle {
  readonly element: HTMLElement;
  readonly type: RangeChartType;
  setType(type: RangeChartType): void;
  /** Charts another range (default the selected one). */
  setRange(range?: CellRange): void;
  getData(): RangeChartData;
  close(): void;
}

const SVG = 'http://www.w3.org/2000/svg';
/** Categorical slots in fixed order (see --gn-chart-1…8). More series fold into "Other" (pie). */
const SLOTS = 8;

function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
  parent?: Element,
): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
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

/** "Nice" round steps for an axis from 0 (or below) to `max`. */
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

/** Draws the chart as SVG at the given size. */
export function drawChart(
  data: RangeChartData,
  type: RangeChartType,
  width: number,
  height: number,
  locale?: string,
): SVGSVGElement {
  const root = svg('svg', {
    class: `gn-chart-svg gn-chart-${type}`,
    width,
    height,
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
  });
  const fmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const short = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 });
  const color = (i: number) => `var(--gn-chart-${(i % SLOTS) + 1})`;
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

  if (type === 'pie') {
    // one series; slices past the last slot fold into "Other"
    const s = series[0];
    let parts = categories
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
    return root;
  }

  // ---- bar and line: one value axis from 0
  const all = series.flatMap((s) => s.values).filter((v): v is number => v !== null);
  const axis = ticks(Math.min(0, ...all), Math.max(0, ...all));
  const lo = axis[0];
  const hi = axis[axis.length - 1];
  const legendH = series.length > 1 ? 22 : 0;
  const pad = { top: 10 + legendH, right: 12, bottom: 26, left: 44 };
  const w = Math.max(10, width - pad.left - pad.right);
  const h = Math.max(10, height - pad.top - pad.bottom);
  const y = (v: number) => pad.top + h - ((v - lo) / (hi - lo)) * h;
  // recessive grid and axis labels
  for (const t of axis) {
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
    const label = svg(
      'text',
      { x: pad.left - 6, y: y(t), class: 'gn-chart-tick gn-chart-tick-y' },
      root,
    );
    label.textContent = short.format(t);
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

  if (type === 'bar') {
    const groupW = band * 0.72;
    const gap = series.length > 1 ? 2 : 0;
    const barW = Math.max(1, (groupW - gap * (series.length - 1)) / series.length);
    series.forEach((s, si) => {
      s.values.forEach((v, i) => {
        if (v === null) return;
        const x = pad.left + band * i + (band - groupW) / 2 + si * (barW + gap);
        const top = Math.min(y(v), y(0));
        const bar = svg(
          'rect',
          {
            x,
            y: top,
            width: barW,
            height: Math.max(1, Math.abs(y(v) - y(0))),
            rx: Math.min(4, barW / 2),
            class: 'gn-chart-mark',
            style: `fill:${color(si)}`,
          },
          root,
        );
        svg('title', {}, bar).textContent = `${categories[i]} · ${s.name}: ${fmt.format(v)}`;
      });
    });
  } else {
    series.forEach((s, si) => {
      const pts = s.values.map((v, i) => (v === null ? null : [pad.left + band * (i + 0.5), y(v)]));
      let d = '';
      let pen = false;
      for (const p of pts) {
        if (!p) {
          pen = false;
          continue;
        }
        d += `${pen ? 'L' : 'M'}${p[0]},${p[1]}`;
        pen = true;
      }
      svg('path', { d, class: 'gn-chart-line', style: `stroke:${color(si)}` }, root);
      pts.forEach((p, i) => {
        if (!p) return;
        const dot = svg(
          'circle',
          { cx: p[0], cy: p[1], r: 4, class: 'gn-chart-dot', style: `fill:${color(si)}` },
          root,
        );
        svg('title', {}, dot).textContent =
          `${categories[i]} · ${s.name}: ${fmt.format(s.values[i]!)}`;
      });
    });
  }
  if (series.length > 1)
    legend(
      root,
      series.map((s, i) => ({ name: s.name, color: color(i) })),
      pad.left,
      12,
      false,
    );
  return root;
}

function legend(
  root: SVGSVGElement,
  items: Array<{ name: string; color: string }>,
  x: number,
  y: number,
  vertical: boolean,
): void {
  const g = svg('g', { class: 'gn-chart-legend' }, root);
  let cx = x;
  items.forEach((item, i) => {
    const top = vertical ? y + i * 18 : y;
    svg(
      'rect',
      { x: cx, y: top - 5, width: 10, height: 10, rx: 2, style: `fill:${item.color}` },
      g,
    );
    const t = svg('text', { x: cx + 14, y: top, class: 'gn-chart-legend-text' }, g);
    t.textContent = item.name;
    if (!vertical) cx += 24 + item.name.length * 6.5;
  });
}

/** Opens a chart of a range: a panel over the grid, or drawn into `options.container`. */
export function openRangeChart<T>(
  g: GridCore<T>,
  options: RangeChartOptions = {},
): RangeChartHandle | null {
  let range = options.range ?? g.selection.range ?? null;
  if (!range) return null;
  let type: RangeChartType = options.type ?? 'bar';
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
  const plot = el('div', 'gn-chart-plot', panel);
  const buttons = (['bar', 'line', 'pie'] as const).map((t) => {
    const b = el('button', 'gn-chart-type', types) as HTMLButtonElement;
    b.type = 'button';
    b.dataset.type = t;
    b.textContent = g.text(t === 'bar' ? 'chartBar' : t === 'line' ? 'chartLine' : 'chartPie');
    b.addEventListener('click', () => handle.setType(t));
    return b;
  });
  if (!inline) {
    const x = el('button', 'gn-chart-close', head) as HTMLButtonElement;
    x.type = 'button';
    x.textContent = '×';
    x.setAttribute('aria-label', g.text('chartClose'));
    x.addEventListener('click', () => handle.close());
    head.addEventListener('pointerdown', (e) => drag(e, panel));
  }
  (options.container ?? g.root).appendChild(panel);

  const draw = () => {
    const data = rangeChartData(g, range!);
    title.textContent =
      options.title ?? (data.series.map((s) => s.name).join(', ') || g.text('chartTitle'));
    panel.setAttribute('aria-label', title.textContent || g.text('chartTitle'));
    for (const b of buttons) b.classList.toggle('gn-active', b.dataset.type === type);
    const w = plot.clientWidth || (inline ? 480 : 420);
    const h = plot.clientHeight || 240;
    plot.replaceChildren(drawChart(data, type, w, h, g.opts.locale));
    return data;
  };
  let frame = 0;
  const redrawSoon = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => draw());
  };
  const offs = [
    g.events.on('cellValuesChanged', redrawSoon),
    g.events.on('rowDataChanged', redrawSoon),
  ];
  const handle: RangeChartHandle = {
    element: panel,
    get type() {
      return type;
    },
    setType(t) {
      type = t;
      draw();
    },
    setRange(r) {
      const next = r ?? g.selection.range;
      if (next) range = next;
      draw();
    },
    getData: () => rangeChartData(g, range!),
    close() {
      cancelAnimationFrame(frame);
      offs.forEach((off) => off());
      panel.remove();
    },
  };
  draw();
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
