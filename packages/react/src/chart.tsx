// gridnova-react/chart: the chart component. An entry of its own, so that an app without charts
// does not need gridnova-charts.
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  type CSSProperties,
  type ForwardedRef,
  type ReactElement,
  type RefAttributes,
} from 'react';
import type { RowData } from 'gridnova';
import { createChart, type ChartHandle, type ChartOptions } from 'gridnova-charts';

export * from 'gridnova-charts';

export type GridNovaChartProps<R = RowData> = ChartOptions<R> & {
  className?: string;
  style?: CSSProperties;
};

function GridNovaChartInner<R = RowData>(
  props: GridNovaChartProps<R>,
  ref: ForwardedRef<ChartHandle<R> | null>,
) {
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<ChartHandle<R> | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const applied = useRef<Record<string, unknown>>({});

  useImperativeHandle(ref, () => api.current as ChartHandle<R>, []);

  // create once, in an effect: on the server the host stays an empty div
  useEffect(() => {
    const options = pickChartOptions(latest.current);
    const chart = createChart<R>(host.current!, {
      ...options,
      // always the latest handler prop, so it can change without touching the chart
      onMarkClick: (point, event) => latest.current.onMarkClick?.(point, event),
      onTypeChange: (type) => latest.current.onTypeChange?.(type),
    });
    api.current = chart;
    applied.current = { ...options };
    if (typeof ref === 'function') ref(chart);
    else if (ref) ref.current = chart;
    return () => {
      chart.destroy();
      api.current = null;
    };
  }, []);

  // push changed props into the chart: only those whose identity changed
  useEffect(() => {
    const chart = api.current;
    if (!chart) return;
    const next = pickChartOptions(props) as unknown as Record<string, unknown>;
    const prev = applied.current;
    const changed: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(next)) {
      if (prev[k] === v) continue;
      if (k === 'data') chart.setData((v as R[]) ?? []);
      else if (k === 'type') chart.setType((v as ChartHandle<R>['type']) ?? 'bar');
      else changed[k] = v;
    }
    // a prop taken away goes back to the chart's default
    for (const k of Object.keys(prev)) {
      if (k in next) continue;
      if (k === 'type') chart.setType('bar');
      else if (k !== 'data') changed[k] = undefined;
    }
    if (Object.keys(changed).length) chart.setOptions(changed);
    applied.current = next;
  });

  return <div ref={host} className={props.className} style={props.style} />;
}

function pickChartOptions<R>(props: GridNovaChartProps<R>): ChartOptions<R> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(props)) {
    // the handlers are called through `latest`: a new function each render redraws nothing
    if (k === 'className' || k === 'style' || k === 'onMarkClick' || k === 'onTypeChange') continue;
    out[k] = v;
  }
  return out as unknown as ChartOptions<R>;
}

/**
 * A chart without a grid (`createChart`). Options are props, `onMarkClick` is called on a
 * press on a mark and `onTypeChange` when the user picks another type in the head, and `ref` gives the chart (`setFormat`, `toPng`, `download`, …). The chart
 * takes the div's width, and its height (or the `height` prop, default 320px).
 *
 * Keep `data`, `series` and `format` stable (useMemo / state): a new one draws the chart again.
 */
export const GridNovaChart = forwardRef(GridNovaChartInner) as <R = RowData>(
  props: GridNovaChartProps<R> & RefAttributes<ChartHandle<R> | null>,
) => ReactElement;
