import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ChartFormat, PivotChartOptions } from 'gridnova';
import { argsWith, controlsFor, gridArgs, mergeControls } from '../docs/controls';
import { mount, params, type Row, type Scope } from '../support';
import { salesColumns, salesRows } from './pivot-data';

// The guide is pivot-charts.mdx; these are the demos it shows.
const meta: Meta = { title: 'Pivot/Pivot charts' };
export default meta;

/** A box under the grid for the chart to draw into. */
function chartBox(s: Scope): HTMLElement {
  const box = document.createElement('div');
  box.style.height = '320px';
  s.root.appendChild(box);
  return box;
}

// the options on this page, as controls described from the core's comments
const tryControls = mergeControls(
  controlsFor('RangeChartOptions', ['type', 'tools'], {
    category: 'openPivotChart',
    args: { type: 'stackedBar' },
  }),
  controlsFor('PivotChartOptions', ['crossFilter'], { category: 'openPivotChart' }),
  controlsFor('ChartFormat', ['legend', 'dataLabels'], {
    prefix: 'format.',
    category: 'format',
  }),
);

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    "Change the chart's options in Controls. With crossFilter on, a click on a bar filters the pivot on the category's row fields (logged).",
    [{ type: 'pie', crossFilter: true, tools: false, 'format.dataLabels': true }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>(
        {
          columns: salesColumns,
          rowData: salesRows(2000),
          getRowId: (r) => r.id,
          pivot: { rows: ['region'], columns: ['product'], values: ['qty'] },
        },
        { height: 260 },
      );
      const chart = grid.openPivotChart({
        ...(gridArgs(args) as PivotChartOptions<Row>),
        format: argsWith(args, 'format.') as ChartFormat,
        container: chartBox(s),
      });
      s.onCleanup(() => chart?.close());
      grid.on('filterChanged', () => s.log(`filter ${JSON.stringify(grid.getFilterModel())}`));
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    "The chart of the grid's pivot: regions are the categories, products the series, stacked. Change the pivot with the buttons: the chart follows.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>(
        {
          columns: salesColumns,
          rowData: salesRows(2000),
          getRowId: (r) => r.id,
          pivot: { rows: ['region'], columns: ['product'], values: ['qty'] },
        },
        { height: 260 },
      );
      const chart = grid.openPivotChart({ type: 'stackedBar', container: chartBox(s) });
      s.onCleanup(() => chart?.close());
      s.button(bar, 'Region × product', () =>
        grid.setPivot({ rows: ['region'], columns: ['product'], values: ['qty'] }),
      );
      s.button(bar, 'Year, no columns', () =>
        grid.setPivot({ rows: ['date:year'], values: ['amount'] }),
      );
    }),
};

export const OwnPivot: StoryObj = {
  name: 'A pivot of its own',
  parameters: params(
    "With pivot, the chart works out its own pivot of the grid's rows, whatever the grid shows: here the grid lists the sales and the chart sums Amount by year and region.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>(
        { columns: salesColumns, rowData: salesRows(2000), getRowId: (r) => r.id },
        { height: 260 },
      );
      const chart = grid.openPivotChart({
        type: 'line',
        container: chartBox(s),
        title: 'Amount by year',
        pivot: { rows: ['date:year'], columns: ['region'], values: ['amount'] },
      });
      s.onCleanup(() => chart?.close());
    }),
};

export const CrossFilter: StoryObj = {
  name: 'Cross-filter',
  parameters: params(
    "Click a bar (or reach it with the arrow keys and press Enter): the pivot is filtered on region and city, the category's row fields. Click it again to clear.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>(
        {
          columns: salesColumns,
          rowData: salesRows(2000),
          getRowId: (r) => r.id,
          pivot: { rows: ['region', 'city'], values: ['amount'] },
        },
        { height: 260 },
      );
      const chart = grid.openPivotChart({
        type: 'bar',
        container: chartBox(s),
        crossFilter: true,
      });
      s.onCleanup(() => chart?.close());
      grid.on('filterChanged', () => s.log(`filter ${JSON.stringify(grid.getFilterModel())}`));
    }),
};
