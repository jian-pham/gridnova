// What a native Excel chart of an open range chart needs. The charts (gridnova-charts) fill
// `chartSources`, the Excel export reads it.
import type { GridCore } from '../core/GridCore';
import type { Column } from '../model/ColumnModel';
import type {
  ChartFormat,
  RangeChartData,
  RangeChartSeriesOptions,
  RangeChartType,
  RowData,
  RowNode,
} from '../types';

/**
 * Categorical color slots in fixed order (`--gn-chart-1` … `--gn-chart-8`). More categories
 * fold into "Other", in the page and in the file.
 */
export const CHART_SLOTS = 8;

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
