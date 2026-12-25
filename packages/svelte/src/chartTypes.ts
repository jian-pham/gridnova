import type { ChartHandle, ChartOptions } from 'gridnova-charts';

export type GridNovaChartProps<R = Record<string, unknown>> = ChartOptions<R> & {
  /** The chart's handle, once mounted: `<GridNovaChart bind:chart />`. */
  chart?: ChartHandle<R> | null;
  class?: string;
  style?: string;
};
