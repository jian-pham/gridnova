import type { CellRange, PivotConfig, PivotResult, RowData, RowNode } from '../types';
import type { ColumnDef } from '../types';
import type { LocaleText } from '../core/locale';
import type { GridCore } from '../core/GridCore';
import type {
  CheckboxControl,
  CheckboxParams,
  InputControl,
  InputParams,
  NumberControl,
  NumberParams,
} from '../types/controls';
import { Column } from '../model/ColumnModel';
import { downloadBlob, el } from './elements';
import { toNumber } from '../utils/value';
import { valueKey } from '../model/filter';
import { PIVOT_META, type PivotMeta } from '../model/pivot';
import {
  type ChartFormat,
  type ChartTexts,
  type KindContext,
  type RangeChartData,
  type RangeChartSeriesOptions,
  type RangeChartType,
  DEFAULT_TEXTS,
  KINDS,
} from './chartKinds';
import {
  type Area,
  LEGEND_ROW,
  SLOTS,
  drawLegend,
  legendRows,
  mirrorChart,
  slotColor,
  svg,
  textWidth,
} from './chartParts';

export type { ChartFormat, RangeChartData, RangeChartSeriesOptions, RangeChartType };

export interface RangeChartOptions {
  /**
   * The chart kind shown first; the type buttons switch it.
   * @defaultValue 'bar'
   */
  type?: RangeChartType;
  /** Cells to chart. Default the selected range. */
  range?: CellRange;
  /** Draw into this element instead of a panel over the grid. */
  container?: HTMLElement;
  /** The chart's title. Default: the series names joined by commas. */
  title?: string;
  /** Per series (by column id): bars, line or area, and which value axis. */
  series?: Record<string, RangeChartSeriesOptions>;
  /**
   * The type buttons in the chart's head. Default bar, line and pie (a pivot chart adds
   * stacked bar and area).
   */
  types?: RangeChartType[];
  /** How the chart looks (legend, colors, labels, axes); the format panel edits it. */
  format?: ChartFormat;
  /**
   * A click on a bar, slice, point or box of a category filters the grid to that category's
   * value (in the range's first, text column); a second click, or a click on another
   * category, changes or clears it. Enter or Space on the mark focused with the arrow keys
   * does the same. The chart keeps the rows it was opened on, so it still shows every
   * category while the grid is filtered.
   */
  crossFilter?: boolean;
  /**
   * The format panel and download buttons in the head.
   * @defaultValue true
   */
  tools?: boolean;
}

/** Options of `openPivotChart`: a chart of a pivot's rows (categories) and columns (series). */
export interface PivotChartOptions<T = unknown> extends Omit<
  RangeChartOptions,
  'range' | 'crossFilter'
> {
  /** The pivot to chart. Default the grid's own pivot (pivot mode), followed as it changes. */
  pivot?: PivotConfig<T>;
  /**
   * A click (or Enter) on a category's mark filters the grid on every row field the category
   * is made of (region and city: an `in` filter on each); a second click clears them. In
   * pivot mode the pivot's rows are filtered; with `pivot` the grid's own rows are, on the
   * row fields that are columns of the grid (a date interval is not one, and is left out).
   */
  crossFilter?: boolean;
}

/** An open chart: it follows edits of its cells until closed. */
export interface RangeChartHandle {
  /** The chart's panel, or the element it draws into (`container`). */
  readonly element: HTMLElement;
  /** The chart kind shown now. */
  readonly type: RangeChartType;
  /** Changes the chart kind and draws it again. */
  setType(type: RangeChartType): void;
  /** Charts another range (default the selected one). */
  setRange(range?: CellRange): void;
  /** Changes how series are drawn (see `RangeChartOptions.series`). */
  setSeries(series: Record<string, RangeChartSeriesOptions>): void;
  /** Changes how the chart looks; merged into the current format. */
  setFormat(format: ChartFormat): void;
  /** A copy of the format now. */
  getFormat(): ChartFormat;
  /** The chart's categories and series, as charted now. */
  getData(): RangeChartData;
  /** The chart as a standalone SVG document, with its colors and fonts written in. */
  toSvg(): string;
  /** The chart as a PNG, at `scale` times its size on screen (default 2). */
  toPng(scale?: number): Promise<Blob>;
  /** The chart drawn on a canvas, at `scale` times its size on screen (default 2). */
  toCanvas(scale?: number): Promise<HTMLCanvasElement>;
  /** Removes the chart and stops it following the grid. */
  close(): void;
}

/** An open pivot chart: it follows the rows and the pivot until closed. */
export interface PivotChartHandle<T = unknown> extends Omit<RangeChartHandle, 'setRange'> {
  /** Charts another pivot; null goes back to the grid's own. */
  setPivot(config: PivotConfig<T> | null): void;
}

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
  doughnut: 'chartDoughnut',
  histogram: 'chartHistogram',
  waterfall: 'chartWaterfall',
  treemap: 'chartTreemap',
  heatmap: 'chartHeatmap',
  radar: 'chartRadar',
  boxPlot: 'chartBoxPlot',
};

/** Kinds without a value axis: no axis titles or range in the format panel. */
const NO_AXES = new Set<RangeChartType>(['pie', 'doughnut', 'treemap', 'heatmap']);
/** Kinds colored by category, not by series. */
const BY_CATEGORY = new Set<RangeChartType>(['pie', 'doughnut', 'treemap']);

interface RangeRow<T> {
  node: RowNode<T>;
  r: number;
}

function rangeRows<T>(g: GridCore<T>, range: CellRange): RangeRow<T>[] {
  const rows: RangeRow<T>[] = [];
  for (let r = range.startRow; r <= range.endRow; r++) {
    const node = g.display.rows[r];
    if (node && !node.group && !node.loading) rows.push({ node, r });
  }
  return rows;
}

function rangeColumns<T>(g: GridCore<T>, range: CellRange, rows: RangeRow<T>[]) {
  const cols = g.columns.displayed
    .slice(range.startCol, range.endCol + 1)
    .filter((c) => c.isData && !c.special);
  const numeric = (c: Column<T>) =>
    c.type === 'number' || rows.some(({ node }) => typeof c.valueOf(node) === 'number');
  const label = cols[0] && !numeric(cols[0]) ? cols[0] : null;
  return { label, values: cols.filter((c) => c !== label && numeric(c)) };
}

function chartDataOf<T>(
  g: GridCore<T>,
  rows: RangeRow<T>[],
  label: Column<T> | null,
  values: Column<T>[],
): RangeChartData {
  const categories = rows.map(({ node, r }) => {
    if (!label) return String(g.display.rowNumbers[r] || r + 1);
    const v = label.valueOf(node);
    return v == null ? '' : label.format(v, g.cellParams(node, label, r), g.opts.locale);
  });
  const series = values.map((c) => ({
    colId: c.colId,
    name: c.header,
    values: rows.map(({ node }) => toNumber(c.valueOf(node))),
  }));
  return { categories, series };
}

/**
 * Reads a range: a first column of text (or dates) names the rows; columns with numbers become
 * series. Without a text column the rows are numbered.
 */
export function rangeChartData<T>(g: GridCore<T>, range: CellRange): RangeChartData {
  const rows = rangeRows(g, range);
  const { label, values } = rangeColumns(g, range, rows);
  return chartDataOf(g, rows, label, values);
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

/** Draws the chart as SVG at the given size: the legend where the format says, the kind in the rest. */
export function drawChart(
  data: RangeChartData,
  type: RangeChartType,
  width: number,
  height: number,
  locale?: string,
  seriesOptions: Record<string, RangeChartSeriesOptions> = {},
  format: ChartFormat = {},
  texts: ChartTexts = DEFAULT_TEXTS,
  legendToggle = false,
): SVGSVGElement {
  const root = svg('svg', {
    class: `gn-chart-svg gn-chart-${type}`,
    width,
    height,
    viewBox: `0 0 ${width} ${height}`,
    // a legend that toggles series holds buttons, which an image cannot
    role: legendToggle ? 'group' : 'img',
  });
  const fmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  // a series keeps its color when others are hidden
  const slot = new Map(data.series.map((s, i) => [s.colId, i]));
  const hidden = new Set(format.hidden ?? []);
  const shown: RangeChartData = {
    categories: data.categories,
    series: data.series.filter((s) => !hidden.has(s.colId)),
  };
  const { categories, series } = shown;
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
  const kind = KINDS[type] ?? KINDS.bar;
  const base = {
    data: shown,
    type,
    paint: (i: number, key: string) => format.colors?.[key] ?? slotColor(slot.get(key) ?? i),
    locale,
    fmt,
    format,
    series: seriesOptions,
    texts,
  };
  // a legend that toggles series lists the hidden ones too, faded, so they can come back
  const items =
    legendToggle && hidden.size
      ? kind
          .legend({ ...base, data })
          .map((it) => (it.key !== undefined && hidden.has(it.key) ? { ...it, off: true } : it))
      : kind.legend(base);
  const at = format.legend ?? (items.length ? (kind.legendAt ?? 'top') : 'none');
  let area: Area = { x: 0, y: 0, width, height };
  if (items.length && at !== 'none') {
    if (at === 'right') {
      const lw = Math.min(
        Math.max(...items.map((i) => 26 + textWidth(i.name))),
        Math.max(80, width * 0.4),
      );
      const top = Math.max(12, height / 2 - (items.length * LEGEND_ROW) / 2);
      drawLegend(root, items, width - lw, top, lw, true);
      area = { x: 0, y: 0, width: width - lw - 8, height };
    } else {
      const rows = legendRows(items, width - 16).length;
      const h = rows * LEGEND_ROW + 6;
      drawLegend(root, items, 8, at === 'top' ? 12 : height - h + 9, width - 16, false);
      area = { x: 0, y: at === 'top' ? h : 0, width, height: height - h };
    }
  }
  const ctx: KindContext = { ...base, root, area };
  kind.draw(ctx);
  return root;
}

// ------------------------------------------------------------------ export

/** Presentation properties copied from the page's CSS into an exported SVG. */
const EXPORTED = [
  'fill',
  'fill-opacity',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-dasharray',
  'opacity',
  'font-family',
  'font-size',
  'font-weight',
  'text-anchor',
  'dominant-baseline',
  'paint-order',
];

/**
 * A chart's SVG as a standalone document: the colors, fonts and lines the theme's CSS gives
 * each element are written on it as attributes, so it looks the same outside the page.
 */
export function svgDocument(chart: SVGSVGElement, background?: string): string {
  const copy = chart.cloneNode(true) as SVGSVGElement;
  const from = [chart, ...chart.querySelectorAll('*')];
  const to = [copy, ...copy.querySelectorAll('*')];
  const view = chart.ownerDocument.defaultView;
  from.forEach((src, i) => {
    const dst = to[i];
    dst.removeAttribute('style');
    if (src.tagName === 'title') return;
    const cs = view?.getComputedStyle(src);
    if (!cs) return;
    for (const p of EXPORTED) {
      const v = cs.getPropertyValue(p);
      if (v && !v.includes('var(')) dst.setAttribute(p, v);
    }
  });
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  copy.removeAttribute('class');
  if (background) {
    const bg = svg('rect', { width: '100%', height: '100%', fill: background });
    copy.insertBefore(bg, copy.firstChild);
  }
  return new XMLSerializer().serializeToString(copy);
}

/** Draws an SVG document on a canvas `scale` times its size. */
export function svgToCanvas(
  doc: string,
  width: number,
  height: number,
  scale = 2,
): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([doc], { type: 'image/svg+xml' }));
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      const c = canvas.getContext('2d');
      if (!c) return reject(new Error('gridnova: no 2D canvas to draw the chart on'));
      c.scale(scale, scale);
      c.drawImage(img, 0, 0, width, height);
      resolve(canvas);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('gridnova: the chart SVG did not load as an image'));
    };
    img.src = url;
  });
}

/** A canvas as a PNG. */
export function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('gridnova: PNG export failed')))),
  );
}

/** `#rrggbb` of a CSS color (for `<input type="color">`), or null. */
function toHex(color: string): string | null {
  const c = color.trim();
  if (/^#[0-9a-f]{6}$/i.test(c)) return c.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(c))
    return `#${[...c.slice(1)].map((x) => x + x).join('')}`.toLowerCase();
  const m = /^rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)/i.exec(c);
  if (m)
    return `#${m
      .slice(1, 4)
      .map((x) => Number(x).toString(16).padStart(2, '0'))
      .join('')}`;
  return null;
}

// ------------------------------------------------------------------ panel

interface PanelSource {
  data(): RangeChartData;
  /**
   * Starts following what the chart shows: `redraw` when the data changed, `repaint` when
   * only the picked category may have. Returns what stops it.
   */
  listen?(redraw: () => void, repaint: () => void): Array<() => void>;
  /** Cross-filtering: filters the grid to category `i`, or clears it (null). */
  pick?(i: number | null): void;
  /** The category the grid is filtered to, if any. */
  picked?(): number | null;
}

/** Keys that move between a chart's marks. */
const MOVES = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']);
/** Left and Right in a mirrored (right-to-left) chart: the key that goes the same way on screen. */
const FLIPPED: Record<string, string> = { ArrowLeft: 'ArrowRight', ArrowRight: 'ArrowLeft' };

/**
 * The mark a key moves to from `at` in `list` (marks in drawing order). Left / Right go
 * along a series (the marks with the same `data-s`), Up / Down across the series of one
 * category (the same `data-i`); marks without them go in drawing order. `rowsDown`: the
 * categories are rows and the series columns (a heatmap), so Up / Down go along a series
 * (down its rows) and Left / Right across the series.
 */
export function nextMark(list: Element[], at: number, key: string, rowsDown = false): number {
  if (!list.length) return -1;
  if (at < 0 || at >= list.length) return key === 'End' ? list.length - 1 : 0;
  if (key === 'Home') return 0;
  if (key === 'End') return list.length - 1;
  const cur = list[at];
  const horizontal = key === 'ArrowLeft' || key === 'ArrowRight';
  const along = rowsDown ? !horizontal : horizontal;
  const dir = key === 'ArrowRight' || key === 'ArrowDown' ? 1 : -1;
  const attr = along ? 'data-s' : 'data-i';
  const own = cur.getAttribute(attr);
  // across needs both: a series to leave and a category to stay in
  const grouped = own !== null && (along || cur.hasAttribute('data-s'));
  const same = grouped ? list.filter((m) => m.getAttribute(attr) === own) : list;
  const next = same[same.indexOf(cur) + dir];
  return next ? list.indexOf(next) : at;
}

/**
 * What a chart panel needs from what holds it: the grid, or a standalone chart (`createChart`)
 * giving the same from its own options.
 */
export interface ChartHost {
  readonly root: HTMLElement;
  readonly opts: { theme?: string; locale?: string };
  text(key: keyof LocaleText, vars?: Record<string, string | number>): string;
  checkboxControl(p: CheckboxParams): CheckboxControl;
  inputControl(p: InputParams): InputControl;
  numberControl(p: NumberParams): NumberControl;
}

/**
 * What a standalone chart adds to the panel (the grid's charts leave them out). Read when used,
 * not once: an extras object with getters changes them later. A key present (even false) sets up
 * the feature's listeners, so it can be turned on later.
 */
export interface PanelExtras {
  /** More classes on the panel. */
  className?: string;
  /** No head when there is no title, no type buttons and no tools. */
  bareHead?: boolean;
  /**
   * Hover tips drawn by the chart instead of the browser's: the mark's text, or what this
   * returns for it (null: none).
   */
  tooltip?: boolean | ((mark: Element, text: string) => string | null);
  /** A press (or Enter / Space) on a series' legend entry hides or shows it. */
  legendToggle?: boolean;
  /** A press, or Enter / Space with the keyboard, on a mark. */
  onMark?(mark: Element, e: Event): void;
  /** Redraws when the plot's size changes. */
  observeSize?: boolean;
  /** Marks grow in on the first draw (and after `animateNext`). */
  animate?: boolean;
  /** The user picked another type with the head's buttons. */
  onTypeChange?(type: RangeChartType): void;
}

function chartTexts(g: ChartHost): ChartTexts {
  return {
    other: g.text('chartOther'),
    total: g.text('chartTotal'),
    increase: g.text('chartIncrease'),
    decrease: g.text('chartDecrease'),
    bin: g.text('chartBin'),
    box: g.text('chartBox'),
  };
}

/** The panel (or inline element) a chart lives in, with its type buttons and tools. */
export function openPanel(
  g: ChartHost,
  options: Omit<RangeChartOptions, 'range' | 'crossFilter'>,
  source: PanelSource,
  defaultTypes: RangeChartType[],
  extras: PanelExtras = {},
) {
  let type: RangeChartType = options.type ?? 'bar';
  let seriesOptions = options.series ?? {};
  let format: ChartFormat = { ...options.format };
  const inline = !!options.container;
  // an inline chart sits outside the grid: it carries the grid's theme classes for its colors
  const panel = el(
    'div',
    [inline ? `gn-chart gn-chart-inline ${g.opts.theme ?? ''}` : 'gn-chart', extras.className ?? '']
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim(),
  );
  panel.setAttribute('role', inline ? 'figure' : 'dialog');
  const head = el('div', 'gn-chart-head', panel);
  const title = el('span', 'gn-chart-title', head);
  const types = el('div', 'gn-chart-types', head);
  types.setAttribute('role', 'group');
  types.setAttribute('aria-label', g.text('chartTypes'));
  const body = el('div', 'gn-chart-body', panel);
  const plot = el('div', 'gn-chart-plot', body);
  if (source.pick) plot.classList.add('gn-chart-cross-filter');
  // the plot is one Tab stop; the arrow keys move between its marks, read out here
  plot.tabIndex = 0;
  plot.setAttribute('role', 'group');
  plot.setAttribute('aria-label', g.text(source.pick ? 'chartMarksFilter' : 'chartMarks'));
  const tipBox = 'tooltip' in extras ? el('div', 'gn-chart-tooltip', panel) : null;
  if (tipBox) {
    tipBox.hidden = true;
    tipBox.setAttribute('aria-hidden', 'true');
  }
  const live = el('div', 'gn-chart-live', panel);
  live.setAttribute('aria-live', 'polite');
  live.setAttribute('aria-atomic', 'true');
  const typeButton = (t: RangeChartType) => {
    const b = el('button', 'gn-chart-type', types) as HTMLButtonElement;
    b.type = 'button';
    b.dataset.type = t;
    b.textContent = g.text(TYPE_TEXT[t]);
    b.addEventListener('click', () => {
      if (type === t) return;
      type = t;
      draw();
      extras.onTypeChange?.(t);
    });
    return b;
  };
  const buttons = (options.types ?? defaultTypes).map(typeButton);

  // ---- tools: the format panel and downloads
  let side: HTMLElement | null = null;
  let sideKey = '';
  const toolButton = (cls: string, label: string, text: string) => {
    const b = el('button', `gn-chart-tool ${cls}`, head) as HTMLButtonElement;
    b.type = 'button';
    b.textContent = text;
    b.title = label;
    b.setAttribute('aria-label', label);
    return b;
  };
  let menu: HTMLElement | null = null;
  const closeMenu = () => {
    menu?.remove();
    menu = null;
    downloadBtn?.setAttribute('aria-expanded', 'false');
  };
  let formatBtn: HTMLButtonElement | null = null;
  let downloadBtn: HTMLButtonElement | null = null;
  if (options.tools !== false) {
    formatBtn = toolButton('gn-chart-format-btn', g.text('chartFormat'), g.text('chartFormat'));
    formatBtn.setAttribute('aria-expanded', 'false');
    formatBtn.addEventListener('click', () => toggleFormat());
    downloadBtn = toolButton('gn-chart-download-btn', g.text('chartDownload'), '⤓');
    downloadBtn.setAttribute('aria-haspopup', 'menu');
    downloadBtn.setAttribute('aria-expanded', 'false');
    downloadBtn.addEventListener('click', () => {
      if (menu) return closeMenu();
      menu = el('div', 'gn-chart-download-menu', head);
      menu.setAttribute('role', 'menu');
      const item = (label: string, run: () => void) => {
        const b = el('button', 'gn-chart-download-item', menu!) as HTMLButtonElement;
        b.type = 'button';
        b.setAttribute('role', 'menuitem');
        b.textContent = label;
        b.addEventListener('click', () => {
          closeMenu();
          run();
        });
        return b;
      };
      const name = (title.textContent || 'chart').replace(/[\\/:*?"<>|]+/g, '-');
      item(g.text('chartDownloadPng'), () => {
        void base.toPng().then((b) => downloadBlob(b, `${name}.png`));
      }).focus();
      item(g.text('chartDownloadSvg'), () =>
        downloadBlob(new Blob([base.toSvg()], { type: 'image/svg+xml' }), `${name}.svg`),
      );
      menu.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          closeMenu();
          downloadBtn!.focus();
        }
      });
      downloadBtn!.setAttribute('aria-expanded', 'true');
    });
  }

  const toggleFormat = (open = !side) => {
    if (!open) {
      side?.remove();
      side = null;
      formatBtn?.setAttribute('aria-expanded', 'false');
      draw();
      return;
    }
    formatBtn?.setAttribute('aria-expanded', 'true');
    renderFormat(source.data());
    draw();
  };

  /** Applies a change from the format panel and redraws the plot (not the panel). */
  const update = (patch: Partial<ChartFormat>) => {
    format = { ...format, ...patch };
    for (const k of Object.keys(patch) as Array<keyof ChartFormat>)
      if (patch[k] === undefined) delete format[k];
    drawPlot(source.data());
  };

  const renderFormat = (data: RangeChartData) => {
    const at = side ?? el('div', 'gn-chart-side', body);
    side = at;
    at.replaceChildren();
    at.setAttribute('role', 'group');
    at.setAttribute('aria-label', g.text('chartFormat'));
    sideKey = `${type}|${data.series.map((s) => s.colId).join(',')}|${data.categories.length}`;
    const section = (label: string) => {
      const box = el('fieldset', 'gn-chart-side-section', at);
      el('legend', 'gn-chart-side-title', box).textContent = label;
      return box;
    };
    const field = (parent: HTMLElement, label: string, input: HTMLElement) => {
      const row = el('label', 'gn-chart-side-field', parent);
      el('span', 'gn-chart-side-label', row).textContent = label;
      row.appendChild(input);
      return row;
    };
    const resolve = (color: string) => {
      const v = /^var\((--[\w-]+)\)$/.exec(color);
      const raw = v ? getComputedStyle(panel).getPropertyValue(v[1]) : color;
      return toHex(raw) ?? '#888888';
    };
    const colorInput = (key: string, i: number, name: string) => {
      const input = el('input', 'gn-chart-side-color') as HTMLInputElement;
      input.type = 'color';
      input.value = resolve(format.colors?.[key] ?? slotColor(i));
      input.setAttribute('aria-label', g.text('chartColorOf', { name }));
      input.addEventListener('input', () =>
        update({ colors: { ...format.colors, [key]: input.value } }),
      );
      return input;
    };

    // series: shown or not, and their colors
    const series = section(g.text('chartSeriesShown'));
    data.series.forEach((s, i) => {
      const row = el('div', 'gn-chart-side-series', series);
      const check = el('label', 'gn-chart-side-check', row);
      const box = g.checkboxControl({
        checked: !format.hidden?.includes(s.colId),
        onChange: (on) => {
          const hidden = new Set(format.hidden);
          if (on) hidden.delete(s.colId);
          else hidden.add(s.colId);
          update({ hidden: hidden.size ? [...hidden] : undefined });
        },
      });
      check.appendChild(box.el);
      el('span', '', check).textContent = s.name;
      if (!BY_CATEGORY.has(type) && type !== 'waterfall' && type !== 'heatmap')
        row.appendChild(colorInput(s.colId, i, s.name));
    });
    // colors that are not per series
    const keys: Array<{ key: string; i: number; name: string }> = BY_CATEGORY.has(type)
      ? data.categories.slice(0, SLOTS).map((c, i) => ({ key: c, i, name: c }))
      : type === 'waterfall'
        ? [
            { key: 'increase', i: 2, name: g.text('chartIncrease') },
            { key: 'decrease', i: 7, name: g.text('chartDecrease') },
            { key: 'total', i: 0, name: g.text('chartTotal') },
          ]
        : type === 'heatmap'
          ? [{ key: 'heat', i: 0, name: g.text('chartHeatmap') }]
          : [];
    if (keys.length) {
      const colors = section(g.text('chartColors'));
      for (const k of keys) field(colors, k.name, colorInput(k.key, k.i, k.name));
    }

    // legend and labels
    const look = section(g.text('chartLegend'));
    const legend = el('select', 'gn-chart-side-legend') as HTMLSelectElement;
    for (const [value, key] of [
      ['', 'chartLegendAuto'],
      ['top', 'chartLegendTop'],
      ['right', 'chartLegendRight'],
      ['bottom', 'chartLegendBottom'],
      ['none', 'chartLegendNone'],
    ] as const) {
      const o = el('option', '', legend) as HTMLOptionElement;
      o.value = value;
      o.textContent = g.text(key);
    }
    legend.value = format.legend ?? '';
    legend.addEventListener('change', () =>
      update({ legend: (legend.value || undefined) as ChartFormat['legend'] }),
    );
    field(look, g.text('chartLegend'), legend);
    const labels = g.checkboxControl({
      checked: !!format.dataLabels,
      className: 'gn-chart-side-labels',
      onChange: (on) => update({ dataLabels: on || undefined }),
    });
    field(look, g.text('chartDataLabels'), labels.el).classList.add('gn-chart-side-inline');

    // axes
    if (!NO_AXES.has(type)) {
      const axes = section(g.text('chartAxes'));
      const text = (key: 'xTitle' | 'yTitle', label: keyof LocaleText) => {
        const input = g.inputControl({
          value: format[key] ?? '',
          className: `gn-chart-side-${key}`,
          onInput: (v) => update({ [key]: v || undefined }),
        });
        field(axes, g.text(label), input.el);
      };
      text('xTitle', 'chartXTitle');
      text('yTitle', 'chartYTitle');
      const num = (key: 'yMin' | 'yMax', label: keyof LocaleText) => {
        const input = g.numberControl({
          value: format[key] ?? null,
          className: `gn-chart-side-${key}`,
          onChange: (n) => update({ [key]: n ?? undefined }),
        });
        field(axes, g.text(label), input.el);
      };
      num('yMin', 'chartYMin');
      num('yMax', 'chartYMax');
    }
  };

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

  // cross-filter: a click on a category's mark filters the grid to it
  const pickMark = (mark: Element): boolean => {
    if (!source.pick || !mark.hasAttribute('data-i')) return false;
    const i = Number(mark.getAttribute('data-i'));
    source.pick(source.picked!() === i ? null : i);
    paintPicked();
    return true;
  };
  if (source.pick) {
    plot.addEventListener('click', (e) => {
      const mark = (e.target as Element).closest?.('[data-i]');
      if (mark) pickMark(mark);
    });
  }

  // keyboard: the focused mark is outlined and its tooltip read out
  let focused = -1;
  /** Where the focused mark was, to find it again after a redraw. */
  let focusedAt: { s: string | null; i: string | null; n: number } | null = null;
  // a mark under the pointer lends its <title> to the chart's own tip (data-tip) meanwhile
  const marks = (): Element[] =>
    [...plot.querySelectorAll('svg.gn-chart-svg title, svg.gn-chart-svg [data-tip]')].map((t) =>
      t.tagName === 'title' ? t.parentElement! : t,
    );
  const markText = (m: Element) =>
    m.querySelector(':scope > title')?.textContent ?? m.getAttribute('data-tip') ?? '';
  const focusMark = (at: number, announce = true) => {
    const list = marks();
    for (const m of plot.querySelectorAll('.gn-chart-focus')) m.classList.remove('gn-chart-focus');
    focused = at >= 0 && at < list.length ? at : -1;
    const m = list[focused];
    if (!m) {
      focusedAt = null;
      return;
    }
    m.classList.add('gn-chart-focus');
    focusedAt = { s: m.getAttribute('data-s'), i: m.getAttribute('data-i'), n: focused };
    if (announce) live.textContent = markText(m);
  };
  /** After a redraw: the same series and category, else the same place in the list. */
  const refocus = () => {
    if (!focusedAt || document.activeElement !== plot) return;
    const list = marks();
    const { s, i, n } = focusedAt;
    const same =
      i === null
        ? -1
        : list.findIndex((m) => m.getAttribute('data-i') === i && m.getAttribute('data-s') === s);
    focusMark(same >= 0 ? same : Math.min(n, list.length - 1), false);
  };
  plot.addEventListener('focus', () => {
    if (focused < 0 || !marks()[focused]) focusMark(0);
    else focusMark(focused);
  });
  plot.addEventListener('blur', () => {
    for (const m of plot.querySelectorAll('.gn-chart-focus')) m.classList.remove('gn-chart-focus');
  });
  plot.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (MOVES.has(e.key)) {
      e.preventDefault();
      e.stopPropagation();
      const key = rightToLeft() ? (FLIPPED[e.key] ?? e.key) : e.key;
      focusMark(nextMark(marks(), focused, key, type === 'heatmap'));
    } else if (e.key === 'Enter' || e.key === ' ') {
      const m = marks()[focused];
      if (m && extras.onMark) {
        e.preventDefault();
        extras.onMark(m, e);
      }
      if (!m || !source.pick) return;
      e.preventDefault();
      e.stopPropagation();
      if (!pickMark(m)) return;
      const at = source.picked!();
      live.textContent =
        at === null
          ? g.text('chartUnfiltered')
          : g.text('chartFiltered', { name: source.data().categories[at] ?? '' });
    }
  });
  const paintPicked = () => {
    if (!source.picked) return;
    const at = source.picked();
    for (const m of plot.querySelectorAll('[data-i]'))
      m.classList.toggle('gn-chart-dim', at !== null && Number(m.getAttribute('data-i')) !== at);
    plot.classList.toggle('gn-chart-picked', at !== null);
  };

  // a right-to-left page reads the plot from the right: mirrored, and the arrow keys with it
  const rightToLeft = () =>
    plot.ownerDocument.defaultView?.getComputedStyle(plot).direction === 'rtl' ||
    plot.closest<HTMLElement>('[dir]')?.dir.toLowerCase() === 'rtl';
  let drawnSize = '';
  let enter = !!extras.animate;
  const drawPlot = (data: RangeChartData) => {
    const w = plot.clientWidth || (inline ? 480 : 420);
    const h = plot.clientHeight || 240;
    drawnSize = `${w}x${h}`;
    hideTip();
    plot.replaceChildren(
      drawChart(
        data,
        type,
        w,
        h,
        g.opts.locale,
        seriesOptions,
        format,
        chartTexts(g),
        !!extras.legendToggle,
      ),
    );
    if (rightToLeft()) mirrorChart(plot.firstElementChild as SVGSVGElement, w);
    // marks grow in once: on the first draw, not on every redraw after a resize or an edit
    panel.classList.toggle('gn-chart-enter', enter);
    enter = false;
    if (extras.legendToggle) {
      for (const item of plot.querySelectorAll('.gn-chart-legend-item[data-key]')) {
        const name = item.querySelector('.gn-chart-legend-text')?.textContent ?? '';
        item.setAttribute('role', 'button');
        item.setAttribute('tabindex', '0');
        item.setAttribute('aria-label', name);
        item.setAttribute('aria-pressed', String(!item.classList.contains('gn-chart-legend-off')));
      }
    }
    paintPicked();
    refocus();
  };

  // ---- the chart's own tip, and the legend that toggles series
  let held: { mark: Element; title: Element } | null = null;
  const release = () => {
    if (!held) return;
    held.mark.appendChild(held.title);
    held.mark.removeAttribute('data-tip');
    held = null;
  };
  function hideTip() {
    release();
    if (tipBox) tipBox.hidden = true;
  }
  if (tipBox) {
    plot.addEventListener('pointermove', (e) => {
      if (!extras.tooltip) return hideTip();
      const target = e.target as Element;
      // the mark: the nearest element with a title (or lending it, data-tip)
      const own = target.closest?.('svg.gn-chart-svg')
        ? [target, ...ancestorsIn(target, plot)].find(
            (m) => m.hasAttribute('data-tip') || m.querySelector(':scope > title'),
          )
        : undefined;
      if (!own) return hideTip();
      if (held?.mark !== own) {
        release();
        const title = own.querySelector(':scope > title');
        if (title) {
          // the browser's own tip would show too: the title steps out while the pointer is on
          own.setAttribute('data-tip', title.textContent ?? '');
          title.remove();
          held = { mark: own, title };
        }
      }
      const text = own.getAttribute('data-tip') ?? '';
      const shown = typeof extras.tooltip === 'function' ? extras.tooltip(own, text) : text;
      if (!shown) {
        tipBox.hidden = true;
        return;
      }
      tipBox.textContent = shown;
      tipBox.hidden = false;
      const box = panel.getBoundingClientRect();
      const x = e.clientX - box.left;
      const y = e.clientY - box.top;
      // beside the pointer, on the side with room
      const w = tipBox.offsetWidth;
      const left = x + 14 + w > box.width ? Math.max(4, x - 14 - w) : x + 14;
      tipBox.style.left = `${left}px`;
      tipBox.style.top = `${Math.max(4, y - tipBox.offsetHeight - 10)}px`;
    });
    plot.addEventListener('pointerleave', hideTip);
  }
  const toggleSeries = (key: string): boolean => {
    const data = source.data();
    if (!data.series.some((s) => s.colId === key)) return false;
    const hidden = new Set(format.hidden);
    if (hidden.has(key)) hidden.delete(key);
    else {
      // the last series shown stays: with none the legend would go too
      if (data.series.filter((s) => !hidden.has(s.colId)).length <= 1) return false;
      hidden.add(key);
    }
    update({ hidden: hidden.size ? [...hidden] : undefined });
    if (side) renderFormat(data);
    // the entry pressed keeps the keyboard after the redraw
    const again = [...plot.querySelectorAll<SVGElement>('.gn-chart-legend-item[data-key]')].find(
      (item) => item.getAttribute('data-key') === key,
    );
    again?.focus();
    return true;
  };
  if ('legendToggle' in extras) {
    plot.addEventListener('click', (e) => {
      if (!extras.legendToggle) return;
      const item = (e.target as Element).closest?.('.gn-chart-legend-item[data-key]');
      if (item) toggleSeries(item.getAttribute('data-key')!);
    });
    plot.addEventListener('keydown', (e) => {
      if (!extras.legendToggle) return;
      const item = (e.target as Element).closest?.('.gn-chart-legend-item[data-key]');
      if (!item || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      e.stopPropagation();
      toggleSeries(item.getAttribute('data-key')!);
    });
  }
  if (extras.onMark) {
    plot.addEventListener('click', (e) => {
      const mark = (e.target as Element).closest?.('svg.gn-chart-svg [data-i]');
      if (mark) extras.onMark!(mark, e);
    });
  }

  const draw = () => {
    const data = source.data();
    title.textContent =
      options.title ?? (data.series.map((s) => s.name).join(', ') || g.text('chartTitle'));
    panel.setAttribute('aria-label', title.textContent || g.text('chartTitle'));
    if (extras.bareHead)
      head.hidden = !options.title && buttons.length < 2 && options.tools === false;
    for (const b of buttons) {
      const on = b.dataset.type === type;
      b.classList.toggle('gn-active', on);
      b.setAttribute('aria-pressed', String(on));
    }
    // the series or type changed under an open format panel: draw it again
    if (
      side &&
      sideKey !== `${type}|${data.series.map((s) => s.colId).join(',')}|${data.categories.length}`
    )
      renderFormat(data);
    drawPlot(data);
    return data;
  };
  let frame = 0;
  const redrawSoon = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => draw());
  };
  const offs = source.listen?.(redrawSoon, () => paintPicked()) ?? [];
  // a plot that changes size draws again at the new size (not when only redrawn)
  let observer: ResizeObserver | null = null;
  if (extras.observeSize && typeof ResizeObserver === 'function') {
    observer = new ResizeObserver(() => {
      if (`${plot.clientWidth}x${plot.clientHeight}` === drawnSize) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => drawPlot(source.data()));
    });
    observer.observe(plot);
  }
  const chartSvg = () => plot.querySelector<SVGSVGElement>('svg.gn-chart-svg');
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
    setFormat(f: ChartFormat) {
      format = { ...format, ...f };
      for (const k of Object.keys(f) as Array<keyof ChartFormat>)
        if (f[k] === undefined) delete format[k];
      if (side) renderFormat(source.data());
      draw();
    },
    getFormat: (): ChartFormat => structuredClone(format),
    getSeries: () => seriesOptions,
    getTitle: () => title.textContent ?? '',
    /** The plot's size in pixels, as the picture exports draw it. */
    getSize() {
      const s = chartSvg();
      return {
        width: Number(s?.getAttribute('width')) || 480,
        height: Number(s?.getAttribute('height')) || 240,
      };
    },
    /** The theme's color of a series slot (`--gn-chart-N`), or undefined. */
    slotColor(i: number): string | undefined {
      const v = getComputedStyle(panel)
        .getPropertyValue(`--gn-chart-${(i % SLOTS) + 1}`)
        .trim();
      return v || undefined;
    },
    getData: () => source.data(),
    toSvg() {
      const s = chartSvg();
      if (!s) return '';
      const bg = getComputedStyle(panel).backgroundColor;
      // the keyboard's outline is not part of the picture, the hovered mark's title is
      release();
      const ring = s.querySelector('.gn-chart-focus');
      ring?.classList.remove('gn-chart-focus');
      const doc = svgDocument(s, bg && bg !== 'rgba(0, 0, 0, 0)' ? bg : '#ffffff');
      ring?.classList.add('gn-chart-focus');
      return doc;
    },
    toCanvas(scale = 2) {
      const s = chartSvg();
      if (!s) return Promise.reject(new Error('gridnova: the chart is not drawn'));
      return svgToCanvas(
        base.toSvg(),
        Number(s.getAttribute('width')),
        Number(s.getAttribute('height')),
        scale,
      );
    },
    toPng(scale = 2) {
      return base.toCanvas(scale).then(canvasToPng);
    },
    close() {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      offs.forEach((off) => off());
      closeMenu();
      panel.remove();
    },
    draw,
    /** Draws only the plot again (not the head or the format panel). */
    redrawPlot: () => drawPlot(source.data()),
    /** The next draw grows the marks in again (new data). */
    animateNext() {
      enter = !!extras.animate;
    },
    /** Changes the title in the head; undefined goes back to the series' names. */
    setTitle(t: string | undefined) {
      options = { ...options, title: t };
    },
    setTypes(list: RangeChartType[]) {
      buttons.forEach((b) => b.remove());
      buttons.length = 0;
      for (const t of list) buttons.push(typeButton(t));
    },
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
  // a cross-filtering chart keeps its rows: filtering the grid must not change what it shows
  let kept: { rows: RangeRow<T>[]; label: Column<T> | null; values: Column<T>[] } | null = null;
  const keep = () => {
    const rows = rangeRows(g, range!);
    kept = { rows, ...rangeColumns(g, range!, rows) };
  };
  if (options.crossFilter) keep();
  let picked: { i: number; colId: string } | null = null;
  const source: PanelSource = {
    data: () =>
      kept ? chartDataOf(g, kept.rows, kept.label, kept.values) : rangeChartData(g, range!),
    listen: (redraw, repaint) => [
      g.events.on('cellValuesChanged', redraw),
      g.events.on('rowDataChanged', redraw),
      ...(options.crossFilter ? [g.events.on('filterChanged', repaint)] : []),
    ],
  };
  if (options.crossFilter) {
    source.pick = (i) => {
      const label = kept?.label;
      if (!label) return; // rows numbered, not named: nothing to filter on
      if (i === null) {
        if (picked) g.view.setColumnFilter(picked.colId, null);
        picked = null;
        return;
      }
      const node = kept!.rows[i]?.node;
      if (!node) return;
      picked = { i, colId: label.colId };
      g.view.setColumnFilter(label.colId, { op: 'in', values: [label.valueOf(node)] });
    };
    source.picked = () => {
      // the filter was changed or cleared elsewhere: the chart lets go of it
      if (picked && g.state.filter[picked.colId]?.op !== 'in') picked = null;
      return picked?.i ?? null;
    };
  }
  const panel = openPanel(g, options, source, ['bar', 'line', 'pie']);
  const handle: RangeChartHandle = {
    element: panel.element,
    get type() {
      return panel.type;
    },
    setType: panel.setType,
    setSeries: panel.setSeries,
    setFormat: panel.setFormat,
    getFormat: panel.getFormat,
    setRange(r) {
      const next = r ?? g.selection.range;
      if (next) range = next;
      if (kept) keep();
      panel.draw();
    },
    getData: panel.getData,
    toSvg: panel.toSvg,
    toPng: panel.toPng,
    toCanvas: panel.toCanvas,
    close: panel.close,
  };
  // what a native Excel chart of this one needs: its rows and columns, as drawn now
  chartSources.set(handle, () => {
    const rows = kept?.rows ?? rangeRows(g, range!);
    const { label, values } = kept ?? rangeColumns(g, range!, rows);
    const data = chartDataOf(g, rows, label, values);
    const src: ChartSource<T> = {
      grid: g,
      type: panel.type,
      title: panel.getTitle(),
      rows: rows.map((r) => r.node),
      label,
      values,
      categories: data.categories,
      data,
      series: panel.getSeries(),
      format: panel.getFormat(),
      size: panel.getSize(),
      slotColor: panel.slotColor,
    };
    // the export takes it as rows of its own grid's type, once it checked `grid` is its grid
    return src as ChartSource;
  });
  panel.draw();
  return handle;
}

/** A range chart as an Excel chart needs it (see `chartSources`). */
export interface ChartSource<T = RowData> {
  grid: GridCore<T>;
  type: RangeChartType;
  title: string;
  /** The data rows charted, in order. */
  rows: RowNode<T>[];
  /** The column naming the categories, or null when they are numbered. */
  label: Column<T> | null;
  /** The series columns, hidden ones included (they keep their color slots). */
  values: Column<T>[];
  /** The category texts as the chart shows them. */
  categories: string[];
  /** The numbers charted, every series (hidden ones too). */
  data: RangeChartData;
  series: Record<string, RangeChartSeriesOptions>;
  format: ChartFormat;
  size: { width: number; height: number };
  slotColor(i: number): string | undefined;
}

/**
 * The cells behind each open range chart, by its handle: the Excel export turns a chart into
 * a native chart over the exported cells with it. Pivot charts have none (their values are
 * not cells of the grid).
 */
export const chartSources = new WeakMap<object, () => ChartSource>();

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
  /** The pivot last charted: its rows are the categories. */
  let last: PivotResult | null = null;
  const source: PanelSource = {
    data: () => {
      const c = current();
      last = c ? g.pivot.compute(c) : null;
      return last ? pivotChartData(last, g.opts.locale) : { categories: [], series: [] };
    },
    listen: (redraw, repaint) => [
      g.events.on('cellValuesChanged', redraw),
      g.events.on('rowDataChanged', redraw),
      g.events.on('pivotChanged', redraw),
      ...(options.crossFilter ? [g.events.on('filterChanged', repaint)] : []),
    ],
  };
  if (options.crossFilter) {
    /** The filters the chart set: column id → the category's value. */
    let picked: Array<{ colId: string; value: unknown }> | null = null;
    /** Column ids of the row fields the grid can filter on (all of them in pivot mode). */
    const fields = (): string[] => {
      const meta = last
        ? (last as unknown as Record<symbol, PivotMeta | undefined>)[PIVOT_META]
        : undefined;
      return (meta?.rowFields ?? []).filter((id) => !!g.columns.get(id));
    };
    const release = () => {
      if (!picked) return;
      const next = { ...g.state.filter };
      for (const p of picked) delete next[p.colId];
      picked = null;
      g.view.setFilter(next);
    };
    source.pick = (i) => {
      if (i === null) return release();
      const row = last?.rows[i];
      const ids = fields();
      if (!row || !ids.length) return;
      const next = { ...g.state.filter };
      if (picked) for (const p of picked) delete next[p.colId];
      picked = ids.map((colId) => ({ colId, value: row[colId] }));
      for (const p of picked) next[p.colId] = { op: 'in', values: [p.value] };
      g.view.setFilter(next);
    };
    source.picked = () => {
      if (!picked || !last) return null;
      // the filters were changed or cleared elsewhere (or the pivot set again): let go
      const mine = picked.every((p) => {
        const f = g.state.filter[p.colId];
        return (
          f?.op === 'in' && f.values?.length === 1 && valueKey(f.values[0]) === valueKey(p.value)
        );
      });
      if (!mine) {
        picked = null;
        return null;
      }
      const at = last.rows.findIndex((r) =>
        picked!.every((p) => valueKey(r[p.colId]) === valueKey(p.value)),
      );
      return at >= 0 ? at : null;
    };
  }
  const panel = openPanel(g, { ...options, title: options.title ?? undefined }, source, [
    'bar',
    'stackedBar',
    'line',
    'area',
    'pie',
  ]);
  const handle: PivotChartHandle<T> = {
    element: panel.element,
    get type() {
      return panel.type;
    },
    setType: panel.setType,
    setSeries: panel.setSeries,
    setFormat: panel.setFormat,
    getFormat: panel.getFormat,
    setPivot(c) {
      config = c;
      panel.draw();
    },
    getData: panel.getData,
    toSvg: panel.toSvg,
    toPng: panel.toPng,
    toCanvas: panel.toCanvas,
    close: panel.close,
  };
  panel.draw();
  return handle;
}

/** `el`'s ancestors up to (not including) `stop`. */
function ancestorsIn(el: Element, stop: Element): Element[] {
  const out: Element[] = [];
  for (let p = el.parentElement; p && p !== stop; p = p.parentElement) out.push(p);
  return out;
}

/** Moves the floating panel by its header. */
function drag(e: PointerEvent, panel: HTMLElement): void {
  if (e.button !== 0 || (e.target as Element).closest('button, .gn-chart-download-menu')) return;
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
