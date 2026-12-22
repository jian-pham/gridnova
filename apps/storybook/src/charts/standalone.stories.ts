import type { Meta, StoryObj } from '@storybook/html-vite';
import { createChart, type ChartHandle, type RangeChartType } from 'gridnova';
import { controlsFor } from '../docs/controls';
import { mount, params, type Row, type Scope } from '../support';
import { chartBox, SALES } from './chart-data';

// The guide is standalone.mdx; these are the demos it shows.
const meta: Meta = { title: 'Charts/Charts without a grid' };
export default meta;

const TYPES: RangeChartType[] = [
  'bar',
  'line',
  'area',
  'stackedBar',
  'percentBar',
  'stackedArea',
  'combo',
  'scatter',
  'pie',
  'doughnut',
  'histogram',
  'waterfall',
  'treemap',
  'heatmap',
  'radar',
  'boxPlot',
];

const REGIONS = [
  { field: 'north', name: 'North' },
  { field: 'south', name: 'South' },
  { field: 'east', name: 'East' },
];

/** A chart in a box under the story's controls, destroyed with the story. */
function chartIn(s: Scope, options: Parameters<typeof createChart<Row>>[1], height = 320) {
  const chart: ChartHandle<Row> = createChart<Row>(chartBox(s, height), options);
  s.onCleanup(() => chart.destroy());
  return chart;
}

export const TryIt: StoryObj = {
  name: 'Try it',
  ...controlsFor('ChartOptions', ['type', 'title', 'tools', 'tooltip', 'legendToggle', 'animate'], {
    args: { title: 'Sales by region' },
  }),
  parameters: params(
    "Change the options in Controls: the kind of chart, the title, the head's tools, the tips, the legend toggle and the grow-in motion.",
    [{ type: 'pie', tools: true, tooltip: false, legendToggle: false, animate: false }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      chartIn(s, { ...args, data: SALES, category: 'month', series: REGIONS });
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'Rows of your own, no grid: Month names the categories, North, South and East are the series. Hover a bar for its tip; press a region in the legend to hide it.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      chartIn(s, { data: SALES, category: 'month', series: REGIONS, title: 'Sales by region' });
    }),
};

export const Types: StoryObj<{ type: RangeChartType }> = {
  name: 'Chart types',
  args: { type: 'line' },
  argTypes: { type: { control: 'select', options: TYPES } },
  parameters: params(
    "Every type, picked in Controls or with the buttons in the chart's head.",
    TYPES.filter((t) => t !== 'line').map((type) => ({ type })),
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      chartIn(
        s,
        {
          data: SALES,
          category: 'month',
          series: REGIONS,
          type: args.type,
          types: TYPES,
          title: 'Sales',
        },
        380,
      );
    }),
};

export const Combo: StoryObj = {
  name: 'Combo, second axis and tips',
  parameters: params(
    'North as bars, the margin as a line on a second axis at the right. The tip is written by a function of the point.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      chartIn(s, {
        data: SALES,
        category: 'month',
        type: 'combo',
        title: 'North and margin',
        series: [
          { field: 'north', name: 'North' },
          { field: 'margin', name: 'Margin', type: 'line', axis: 'secondary' },
        ],
        tooltip: (p) =>
          p.field === 'margin'
            ? `${p.category}: ${Math.round((p.value ?? 0) * 100)}% margin`
            : `${p.category}: ${p.value} sold in the north`,
      });
    }),
};

export const Events: StoryObj = {
  name: 'Mark clicks and the legend',
  parameters: params(
    'A press on a bar (or Enter on the one the arrow keys are on) calls onMarkClick: the log shows the point. Tab reaches the legend entries; Enter or Space hides and shows a series.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      chartIn(s, {
        data: SALES,
        category: 'month',
        series: REGIONS,
        type: 'stackedBar',
        onMarkClick: (p) => s.log(`${p.category} · ${p.series}: ${p.value}`),
      });
    }),
};

export const LiveData: StoryObj = {
  name: 'New data and resizing',
  parameters: params(
    'setData every two seconds: the marks grow in again. The two charts share the width; make the window narrower and they draw again at their new size.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const cols = s.columns();
      const box = (h: number) => {
        const el = document.createElement('div');
        el.style.height = `${h}px`;
        cols.appendChild(el);
        return el;
      };
      let tick = 0;
      const rows = () =>
        SALES.slice(0, 6).map((r, i) => ({
          ...r,
          north: r.north + ((tick * 17 + i * 31) % 60),
          south: r.south + ((tick * 23 + i * 13) % 50),
        }));
      const line = createChart<Row>(box(280), {
        data: rows(),
        category: 'month',
        series: REGIONS.slice(0, 2),
        type: 'line',
      });
      const pie = createChart<Row>(box(280), {
        data: rows(),
        category: 'month',
        series: [REGIONS[0]],
        type: 'doughnut',
      });
      s.onCleanup(() => {
        line.destroy();
        pie.destroy();
      });
      s.every(2000, () => {
        tick++;
        line.setData(rows());
        pie.setData(rows());
      });
    }),
};

export const ThemeAndTools: StoryObj = {
  name: 'Dark theme, format and download',
  parameters: params(
    "theme: 'gn-theme-dark', and tools: the Format button opens the format panel, ⤓ downloads a PNG or SVG. The buttons call setFormat and download.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const chart = chartIn(
        s,
        {
          data: SALES,
          category: 'month',
          series: REGIONS,
          type: 'area',
          theme: 'gn-theme-dark',
          title: 'Sales',
          types: ['area', 'stackedArea', 'line'],
          tools: true,
        },
        360,
      );
      s.button(bar, 'Data labels', () =>
        chart.setFormat({ dataLabels: !chart.getFormat().dataLabels }),
      );
      s.button(bar, 'Legend at the bottom', () => chart.setFormat({ legend: 'bottom' }));
      s.button(bar, 'Download SVG', () => void chart.download('svg', 'sales'));
    }),
};
