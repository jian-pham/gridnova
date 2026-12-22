// gridnova/modules/charts: range and pivot charts, and charts without a grid (createChart).
import type { GridModule } from '../core/modules';
import { openPivotChart, openRangeChart, rangeChartData } from '../ui/RangeChart';

/** Charts (`openChart`, `openPivotChart`, `getChartData`). Needed with `gridnova/lite` only. */
export const chartsModule: GridModule<'charts'> = {
  name: 'charts',
  parts: { openRangeChart, openPivotChart, rangeChartData },
};

export { pivotChartData } from '../ui/RangeChart';
// a chart without a grid
export { createChart } from '../ui/Chart';
export type { ChartOptions, ChartHandle, ChartSeries, ChartPoint } from '../ui/Chart';
