// gridnova-charts: range and pivot charts of a grid, and charts without a grid (createChart).
import type { GridModule } from 'gridnova/internal';
import { openPivotChart, openRangeChart, rangeChartData } from './RangeChart';

/**
 * The grid's charts (`openChart`, `openPivotChart`, `getChartData`). Pass it in `modules`, or
 * once to `registerModules`.
 */
export const chartsModule: GridModule<'charts'> = {
  name: 'charts',
  parts: { openRangeChart, openPivotChart, rangeChartData },
};

export { pivotChartData } from './RangeChart';
// a chart without a grid
export { createChart } from './Chart';
export type { ChartOptions, ChartHandle, ChartSeries, ChartPoint } from './Chart';
// the types of the grid's charts that createChart uses too
export type {
  ChartFormat,
  RangeChartData,
  RangeChartSeriesOptions,
  RangeChartType,
} from 'gridnova/internal';
