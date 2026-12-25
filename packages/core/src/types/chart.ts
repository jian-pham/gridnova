// Charts of a range or a pivot: what `openChart`, `openPivotChart` and `getChartData` of the
// grid take and give. The charts themselves are the package `gridnova-charts` (packages/charts).
import type { CellRange } from './common';
import type { PivotConfig } from './pivot';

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

/** Options of `openChart`: a chart of a cell range. */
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
