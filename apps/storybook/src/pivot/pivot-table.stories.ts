import type { Meta, StoryObj } from '@storybook/html-vite';
import type { PivotConfig } from 'gridnova';
import { argsWith, controlsFor, gridArgs, mergeControls } from '../docs/controls';
import { mount, params, type Row } from '../support';
import { salesColumns, salesRows } from './pivot-data';

// The guide is pivot-table.mdx; these are the demos it shows.
const meta: Meta = { title: 'Pivot/Pivot table' };
export default meta;

// the options on this page, as controls described from the core's comments
const tryControls = mergeControls(
  controlsFor('PivotConfig', ['rowTotals', 'grandTotals'], {
    prefix: 'pivot.',
    category: 'pivot',
  }),
  controlsFor('GridOptions', ['pivotDrillDown']),
);

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Change the options in Controls: the totals of the pivot, and drill-down (double-click a number to see the rows behind it).',
    [{ 'pivot.rowTotals': false, 'pivot.grandTotals': false, pivotDrillDown: true }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        ...gridArgs(args),
        columns: salesColumns,
        rowData: salesRows(2000),
        getRowId: (r) => r.id,
        pivot: {
          rows: ['region', 'city'],
          columns: ['product'],
          values: ['qty'],
          ...argsWith(args, 'pivot.'),
        },
      });
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'One row per region, one column per product, the sum of Qty in each cell, a Total column at the right and a total row in the footer.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: salesColumns,
        rowData: salesRows(2000),
        getRowId: (r) => r.id,
        pivot: { rows: ['region'], columns: ['product'], values: ['qty'] },
      });
    }),
};

export const SeveralValues: StoryObj = {
  name: 'Several values and row groups',
  parameters: params(
    'Two row fields: cities grouped by region, with subtotals. Two values: the sum of Amount and the average of Qty, under each year.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: salesColumns,
        rowData: salesRows(2000),
        getRowId: (r) => r.id,
        pivot: {
          rows: ['region', 'city'],
          columns: ['date:year'],
          values: ['amount', { field: 'qty', aggregate: 'avg', header: 'Avg qty' }],
        },
      });
    }),
};

export const Totals: StoryObj = {
  name: 'Totals',
  parameters: params(
    'rowTotals adds the Total column per value; grandTotals the footer row and the subtotals of row groups. Both default to true.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const base: PivotConfig<Row> = {
        rows: ['region', 'city'],
        columns: ['product'],
        values: ['qty'],
      };
      const grid = s.grid<Row>({
        columns: salesColumns,
        rowData: salesRows(2000),
        getRowId: (r) => r.id,
        pivot: base,
      });
      s.button(bar, 'Both totals', () => grid.setPivot(base));
      s.button(bar, 'No Total column', () => grid.setPivot({ ...base, rowTotals: false }));
      s.button(bar, 'No footer or subtotals', () => grid.setPivot({ ...base, grandTotals: false }));
    }),
};

export const FromCode: StoryObj = {
  name: 'From code',
  parameters: params(
    'setPivot turns pivot mode on or changes it; setPivot(null) shows the rows again. The pivot tab of the side panel edits the same settings. The log shows pivotChanged.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: salesColumns,
        rowData: salesRows(2000),
        getRowId: (r) => r.id,
        sidePanel: { panels: ['columns', 'pivot'], open: 'pivot' },
      });
      s.button(bar, 'Region × product', () =>
        grid.setPivot({ rows: ['region'], columns: ['product'], values: ['qty'] }),
      );
      s.button(bar, 'Product × year', () =>
        grid.setPivot({ rows: ['product'], columns: ['date:year'], values: ['amount'] }),
      );
      s.button(bar, 'Rows again', () => grid.setPivot(null));
      grid.on('pivotChanged', (e) => s.log(`pivotChanged ${JSON.stringify(e.pivot)}`));
    }),
};

export const ComputePivot: StoryObj = {
  name: 'Pivot into another grid',
  parameters: params(
    'computePivot works the pivot out without showing it: columns, rows, totals and groupBy, ready for another grid. The upper grid keeps its rows; the lower one shows their pivot.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const source = s.grid<Row>(
        { columns: salesColumns, rowData: salesRows(500), getRowId: (r) => r.id },
        { height: 220 },
      );
      const p = source.computePivot({
        rows: ['region'],
        columns: ['date:year'],
        values: ['amount'],
      });
      s.grid({ columns: p.columns, rowData: p.rows, groupBy: p.groupBy }, { height: 220 });
      s.log(`computePivot: ${p.columns.length} columns, ${p.rows.length} rows`);
    }),
};
