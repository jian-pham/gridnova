/**
 * A chart on its own, without a grid (`createChart`): the grid's chart panel (RangeChart.ts)
 * drawn into an element of the page from rows of data, with hover tips, a legend that hides and
 * shows series, mark events, redraws on resize and an entrance animation.
 */
import { DEFAULT_LOCALE_TEXT, fillText, type LocaleText } from '../core/locale';
import type { GridComponents } from '../types/controls';
import { createCheckbox } from './checkboxControl';
import { createInput } from './inputControl';
import { createNumber } from './numberControl';
import { downloadBlob } from './elements';
import { toNumber } from '../utils/value';
import type {
  ChartFormat,
  RangeChartData,
  RangeChartSeriesOptions,
  RangeChartType,
} from './chartKinds';
import { openPanel, type ChartHost } from './RangeChart';

/** One series of a standalone chart: a field of the rows, drawn as the chart's type says. */
export interface ChartSeries<R = Record<string, unknown>> {
  /** The field of each row holding the number; also the series' key (`format.colors`, `hidden`). */
  field: string;
  /** The name in the legend and tips. Default the field. */
  name?: string;
  /** Reads the number from a row instead of `row[field]`. */
  value?: (row: R, index: number) => number | null | undefined;
  /** Bars, a line or an area in `bar`, `line`, `area` and `combo` charts. */
  type?: 'bar' | 'line' | 'area';
  /** `'secondary'`: on a second value axis at the right. */
  axis?: 'primary' | 'secondary';
  /** Any CSS color. Default the theme's next slot (`--gn-chart-1` … `--gn-chart-8`). */
  color?: string;
}

/** A point of a standalone chart: what a mark stands for (`onMarkClick`, `tooltip`). */
export interface ChartPoint {
  /** The category's index in the rows (-1 for a mark of no single category: a histogram bin). */
  index: number;
  /** The category's text. */
  category: string;
  /** The row the category comes from (undefined with `-1`). */
  row: unknown;
  /** The series' field, when the mark is one series' value. */
  field?: string;
  /** The series' name. */
  series?: string;
  /** The value of that series at that category. */
  value?: number | null;
  /** The text of the mark's tip, as the chart writes it. */
  text: string;
}

/** Options of `createChart`. Every one but `data` can change later with `setOptions`. */
export interface ChartOptions<R = Record<string, unknown>> {
  /** The rows: one category each. */
  data: R[];
  /**
   * The field naming each row's category, or a function giving it. Default the first field of
   * the first row holding text; with none the rows are numbered 1, 2, 3.
   */
  category?: string | ((row: R, index: number) => string);
  /** The series. Default every field of the first row holding a number (but the category). */
  series?: ChartSeries<R>[];
  /**
   * The kind of chart: any of the 16 kinds of the grid's charts.
   * @defaultValue 'bar'
   */
  type?: RangeChartType;
  /** A title in the chart's head. */
  title?: string;
  /** Type buttons in the head, to switch between these kinds. Default none. */
  types?: RangeChartType[];
  /** The format panel and download buttons in the head. Default false. */
  tools?: boolean;
  /** How the chart looks (legend, colors, labels, axes). */
  format?: ChartFormat;
  /** Classes for the chart's colors, as the grid's `theme` (`gn-theme-dark`, …). */
  theme?: string;
  /** Formats the numbers; default the browser's. */
  locale?: string;
  /** Texts, as the grid's `localeText` (any of the locale packs). */
  localeText?: Partial<LocaleText>;
  /** The check box, text box and number box of the format panel, as the grid's. */
  components?: GridComponents;
  /**
   * The chart's height when the element has none of its own (default 320px). The width is the
   * element's; the chart draws again when either changes.
   */
  height?: number | string;
  /**
   * Hover tips: `true` draws the chart's own tip by the pointer, `false` leaves the browser's,
   * a function writes the tip (null: none).
   * @defaultValue true
   */
  tooltip?: boolean | ((point: ChartPoint) => string | null);
  /** A press on a series in the legend hides or shows it. Default true. */
  legendToggle?: boolean;
  /** Marks grow in when drawn first and when the data is set again. Default true. */
  animate?: boolean;
  /** A press on a mark, or Enter / Space on the mark the arrow keys are on. */
  onMarkClick?: (point: ChartPoint, event: Event) => void;
  /** The user picked another type with the head's buttons (`types`). */
  onTypeChange?: (type: RangeChartType) => void;
}

/** A standalone chart. */
export interface ChartHandle<R = Record<string, unknown>> {
  /** The chart's root element, inside the element it was created in. */
  readonly element: HTMLElement;
  /** The kind drawn now (`setType` or the head's type buttons change it). */
  readonly type: RangeChartType;
  /** Draws the same data as another kind. */
  setType(type: RangeChartType): void;
  /** New rows; the series and category stay (unless `options` change them). */
  setData(data: R[]): void;
  /** Changes any options but `data`; the rest stay. */
  setOptions(options: Partial<Omit<ChartOptions<R>, 'data'>>): void;
  /** Changes how the chart looks; merged into the current format. */
  setFormat(format: ChartFormat): void;
  /** The format now, with what the user changed in the format panel; pass it back as `format`. */
  getFormat(): ChartFormat;
  /** The numbers as charted: categories and series (hidden ones included). */
  getData(): RangeChartData;
  /** The chart as a standalone SVG document, with its colors and fonts written in. */
  toSvg(): string;
  /** The chart as a PNG, at `scale` times its size on screen (default 2). */
  toPng(scale?: number): Promise<Blob>;
  /** The chart drawn on a canvas, at `scale` times its size (default 2). */
  toCanvas(scale?: number): Promise<HTMLCanvasElement>;
  /** Saves the chart as a file: PNG (default) or SVG. */
  download(format?: 'png' | 'svg', fileName?: string): Promise<void>;
  /** Draws again at the element's size now (it does on its own where ResizeObserver is). */
  resize(): void;
  /** Takes the chart out of the element. */
  destroy(): void;
}

/** The first field of `row` whose value passes `test`. */
const fieldOf = (row: unknown, test: (v: unknown) => boolean, not?: string) =>
  row && typeof row === 'object'
    ? Object.keys(row).find((k) => k !== not && test((row as Record<string, unknown>)[k]))
    : undefined;

const isNumber = (v: unknown) => typeof v === 'number' && Number.isFinite(v);

/**
 * Draws a chart of `options.data` into `container`, without a grid: any of the 16 kinds of the
 * grid's charts, the same themes and texts. The chart follows the element's size.
 *
 * ```ts
 * const chart = createChart(el, {
 *   data: [{ month: 'Jan', sales: 120, cost: 80 }, { month: 'Feb', sales: 150, cost: 95 }],
 *   category: 'month',
 *   series: [{ field: 'sales', name: 'Sales' }, { field: 'cost', name: 'Cost', type: 'line' }],
 *   type: 'combo',
 * });
 * ```
 */
export function createChart<R = Record<string, unknown>>(
  container: HTMLElement,
  options: ChartOptions<R>,
): ChartHandle<R> {
  let opts: ChartOptions<R> = { ...options };
  let rows: R[] = options.data ?? [];

  /** The category field (or function) and series as the options say, else as the rows suggest. */
  const shape = () => {
    const first = rows[0];
    const category =
      opts.category ?? fieldOf(first, (v) => typeof v === 'string' && v !== '') ?? null;
    const series: ChartSeries<R>[] =
      opts.series ??
      (first && typeof first === 'object'
        ? Object.keys(first)
            .filter((k) => k !== category && isNumber((first as Record<string, unknown>)[k]))
            .map((field) => ({ field }))
        : []);
    return { category, series };
  };

  const data = (): RangeChartData => {
    const { category, series } = shape();
    return {
      categories: rows.map((row, i) =>
        typeof category === 'function'
          ? String(category(row, i) ?? '')
          : category
            ? String((row as Record<string, unknown>)?.[category] ?? '')
            : String(i + 1),
      ),
      series: series.map((s) => ({
        colId: s.field,
        name: s.name ?? s.field,
        values: rows.map((row, i) => {
          const v = s.value ? s.value(row, i) : (row as Record<string, unknown>)?.[s.field];
          return v == null ? null : toNumber(v);
        }),
      })),
    };
  };

  const seriesOptions = (): Record<string, RangeChartSeriesOptions> =>
    Object.fromEntries(
      shape()
        .series.filter((s) => s.type || s.axis)
        .map((s) => [s.field, { type: s.type, axis: s.axis }]),
    );
  /** The format with each series' own color under any the format sets. */
  const formatOf = (format: ChartFormat = {}): ChartFormat => {
    const colors = Object.fromEntries(
      shape()
        .series.filter((s) => s.color)
        .map((s) => [s.field, s.color!]),
    );
    return Object.keys(colors).length
      ? { ...format, colors: { ...colors, ...format.colors } }
      : format;
  };

  const host: ChartHost = {
    root: container,
    get opts() {
      return { theme: opts.theme, locale: opts.locale };
    },
    text: (key, vars) => fillText(opts.localeText?.[key] ?? DEFAULT_LOCALE_TEXT[key], vars),
    checkboxControl: (p) => createCheckbox({ components: opts.components }, p),
    inputControl: (p) => createInput({ components: opts.components }, p),
    numberControl: (p) => createNumber({ components: opts.components }, p),
  };

  /** What a mark stands for: its category (data-i) and series (data-s, among those shown). */
  const pointOf = (mark: Element, text: string): ChartPoint => {
    const d = data();
    const i = mark.hasAttribute('data-i') ? Number(mark.getAttribute('data-i')) : -1;
    const hidden = new Set(panel.getFormat().hidden ?? []);
    const shown = d.series.filter((s) => !hidden.has(s.colId));
    const s = mark.hasAttribute('data-s')
      ? shown[Number(mark.getAttribute('data-s'))]
      : // a mark of one category but no series index: the first series (a slice, a tile)
        i >= 0
        ? shown[0]
        : undefined;
    return {
      index: i,
      category: i >= 0 ? (d.categories[i] ?? '') : '',
      row: i >= 0 ? rows[i] : undefined,
      field: s?.colId,
      series: s?.name,
      value: s && i >= 0 ? s.values[i] : undefined,
      text,
    };
  };

  // the element's own height, or the option's, or 320px; the height it had comes back on destroy
  const ownHeight = container.style.height;
  let setHeight = false;
  const fit = () => {
    const h = opts.height;
    if (h !== undefined) {
      container.style.height = typeof h === 'number' ? `${h}px` : h;
      setHeight = true;
    } else if (setHeight) {
      container.style.height = ownHeight;
      setHeight = false;
      if (!container.clientHeight && !ownHeight) fit320();
    } else if (!container.clientHeight && !container.style.height) fit320();
  };
  function fit320() {
    container.style.height = '320px';
    setHeight = true;
  }
  fit();

  const panelOptions = () => ({
    container,
    type: opts.type ?? 'bar',
    title: opts.title,
    types: opts.types ?? [],
    tools: opts.tools ?? false,
    format: formatOf(opts.format),
    series: seriesOptions(),
  });
  // getters: every option here is read when used, so setOptions changes it on a drawn chart
  const panel = openPanel(host, panelOptions(), { data }, [], {
    className: 'gn-chart-standalone',
    bareHead: true,
    get tooltip() {
      const t = opts.tooltip ?? true;
      return t === false
        ? false
        : (mark: Element, text: string) =>
            typeof t === 'function' ? t(pointOf(mark, text)) : text;
    },
    get legendToggle() {
      return opts.legendToggle ?? true;
    },
    get animate() {
      return opts.animate ?? true;
    },
    observeSize: true,
    onMark: (mark, e) => {
      const text =
        mark.querySelector(':scope > title')?.textContent ?? mark.getAttribute('data-tip') ?? '';
      opts.onMarkClick?.(pointOf(mark, text), e);
    },
    onTypeChange: (t) => opts.onTypeChange?.(t),
  });
  panel.element.setAttribute('role', 'figure');
  panel.draw();

  const handle: ChartHandle<R> = {
    element: panel.element,
    get type() {
      return panel.type;
    },
    setType: (t) => panel.setType(t),
    setData(next) {
      rows = next ?? [];
      panel.animateNext();
      panel.draw();
    },
    setOptions(patch) {
      const before = opts;
      opts = { ...opts, ...patch };
      if ('height' in patch) fit();
      if ('title' in patch) panel.setTitle(opts.title);
      if ('types' in patch) panel.setTypes(opts.types ?? []);
      if ('theme' in patch && patch.theme !== before.theme) {
        for (const c of (before.theme ?? '').split(/\s+/).filter(Boolean))
          panel.element.classList.remove(c);
        for (const c of (opts.theme ?? '').split(/\s+/).filter(Boolean))
          panel.element.classList.add(c);
      }
      if ('series' in patch || 'category' in patch) panel.setSeries(seriesOptions());
      if ('format' in patch || 'series' in patch) panel.setFormat(formatOf(opts.format));
      // a type taken away goes back to the default
      if ('type' in patch) panel.setType(opts.type ?? 'bar');
      else panel.draw();
    },
    setFormat: (f) => panel.setFormat(f),
    getFormat: () => panel.getFormat(),
    getData: () => data(),
    toSvg: () => panel.toSvg(),
    toPng: (scale) => panel.toPng(scale),
    toCanvas: (scale) => panel.toCanvas(scale),
    async download(kind = 'png', fileName) {
      const name = (fileName ?? (opts.title || 'chart')).replace(/[\\/:*?"<>|]+/g, '-');
      if (kind === 'svg')
        downloadBlob(new Blob([panel.toSvg()], { type: 'image/svg+xml' }), `${name}.svg`);
      else downloadBlob(await panel.toPng(), `${name}.png`);
    },
    resize: () => panel.redrawPlot(),
    destroy() {
      panel.close();
      if (setHeight) container.style.height = ownHeight;
    },
  };
  return handle;
}
