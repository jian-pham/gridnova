import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ChartFormat, RangeChartOptions, RangeChartType } from 'gridnova';
import { argsWith, controlsFor, gridArgs, mergeControls } from '../docs/controls';
import { mount, params } from '../support';
import { chartBox, REGIONS_RANGE, salesGrid } from './chart-data';

// The guide is range-charts.mdx; these are the demos it shows.
const meta: Meta = { title: 'Charts/Range charts' };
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

// the options on this page, as controls described from the core's comments
const tryControls = mergeControls(
  controlsFor('RangeChartOptions', ['type', 'title', 'crossFilter', 'tools'], {
    category: 'openChart',
    args: { type: 'bar', title: 'Sales by region' },
  }),
  controlsFor('ChartFormat', ['legend', 'dataLabels', 'yTitle'], {
    prefix: 'format.',
    category: 'format',
  }),
);

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    "Change the chart's options in Controls. With crossFilter on, a click on a bar filters the grid to its month.",
    [{ type: 'pie', crossFilter: true, tools: false, 'format.dataLabels': true }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const grid = salesGrid(s);
      const chart = grid.openChart({
        ...(gridArgs(args) as RangeChartOptions),
        format: argsWith(args, 'format.') as ChartFormat,
        range: REGIONS_RANGE,
        container: chartBox(s),
      });
      s.onCleanup(() => chart?.close());
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'A bar chart of Month to East, drawn under the grid. Edit a number: the chart follows.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = salesGrid(s);
      const chart = grid.openChart({
        type: 'bar',
        title: 'Sales by region',
        range: REGIONS_RANGE,
        container: chartBox(s),
      });
      s.onCleanup(() => chart?.close());
    }),
};

export const ChartSelection: StoryObj = {
  name: 'Chart the selection',
  parameters: params(
    'Select Month and some number columns, then press the button: the chart opens in a panel over the grid that can be moved and resized, with type buttons in its head.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = salesGrid(s, 420);
      s.button(bar, 'Chart selection', () => {
        const c = grid.openChart({ type: 'line', types: ['bar', 'line', 'area', 'pie'] });
        if (c) s.onCleanup(() => c.close());
        else s.log('select some cells first');
      });
    }),
};

export const Types: StoryObj<{ type: RangeChartType }> = {
  name: 'Chart types',
  args: { type: 'stackedBar' },
  argTypes: { type: { control: 'select', options: TYPES } },
  parameters: params(
    "Every type, picked in Controls or with the buttons in the chart's head.",
    TYPES.filter((t) => t !== 'stackedBar').map((type) => ({ type })),
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const grid = salesGrid(s);
      const chart = grid.openChart({
        type: args.type,
        types: TYPES,
        range: REGIONS_RANGE,
        container: chartBox(s, 360),
      });
      s.onCleanup(() => chart?.close());
    }),
};

export const SecondAxis: StoryObj = {
  name: 'Combo and second axis',
  parameters: params(
    'A combo of bars and a line: Margin (a percent) is drawn as a line on a second value axis at the right, marked (→) in the legend and dashed.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = salesGrid(s);
      const chart = grid.openChart({
        type: 'combo',
        types: ['combo', 'bar', 'line'],
        range: { startRow: 0, endRow: 11, startCol: 0, endCol: 4 },
        series: { margin: { type: 'line', axis: 'secondary' } },
        container: chartBox(s),
      });
      s.onCleanup(() => chart?.close());
    }),
};

export const Format: StoryObj = {
  name: 'Format',
  parameters: params(
    "The Format button in the chart's head opens the format panel. The buttons call setFormat; the log shows getFormat.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = salesGrid(s);
      const chart = grid.openChart({
        type: 'bar',
        range: REGIONS_RANGE,
        container: chartBox(s),
        format: { legend: 'bottom', xTitle: 'Month', yTitle: 'Units' },
      });
      s.onCleanup(() => chart?.close());
      if (!chart) return;
      s.button(bar, 'Data labels', () => chart.setFormat({ dataLabels: true }));
      s.button(bar, 'Hide South', () => chart.setFormat({ hidden: ['south'] }));
      s.button(bar, 'North in teal', () => chart.setFormat({ colors: { north: '#0f766e' } }));
      s.button(bar, 'Axis 0–300', () => chart.setFormat({ yMin: 0, yMax: 300 }));
      s.button(bar, 'Legend right', () => chart.setFormat({ legend: 'right' }));
      s.button(bar, 'getFormat → log', () => s.log(JSON.stringify(chart.getFormat())));
    }),
};

export const CrossFilter: StoryObj = {
  name: 'Cross-filter',
  parameters: params(
    "Click a month's bar: the grid is filtered to that month and the other months are dimmed. Click it again to clear. The chart keeps showing every month.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = salesGrid(s);
      const chart = grid.openChart({
        type: 'bar',
        range: REGIONS_RANGE,
        container: chartBox(s),
        crossFilter: true,
      });
      s.onCleanup(() => chart?.close());
      grid.on('filterChanged', () => s.log(`filter ${JSON.stringify(grid.getFilterModel())}`));
    }),
};

export const ChartData: StoryObj = {
  name: 'Data for your own chart library',
  parameters: params(
    'getChartData gives the categories and series a chart of the range would show, to draw with a library of your own.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = salesGrid(s);
      s.button(bar, 'getChartData → log', () =>
        s.log(JSON.stringify(grid.getChartData(REGIONS_RANGE))),
      );
    }),
};
