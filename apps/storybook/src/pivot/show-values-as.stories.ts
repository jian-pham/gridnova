import type { Meta, StoryObj } from '@storybook/html-vite';
import type { PivotShowAs } from 'gridnova';
import { mount, params, type Row } from '../support';
import { salesColumns, salesRows } from './pivot-data';

// The guide is show-values-as.mdx; these are the demos it shows.
const meta: Meta = { title: 'Pivot/Show values as' };
export default meta;

export const Basic: StoryObj = {
  parameters: params(
    'Amount twice: as it is, and as a share of the grand total. Subtotals and the footer are shares too.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: salesColumns,
        rowData: salesRows(2000),
        getRowId: (r) => r.id,
        pivot: {
          rows: ['region', 'city'],
          values: ['amount', { field: 'amount', showAs: 'percentOfTotal', header: 'Share' }],
        },
      });
    }),
};

const SHARES: PivotShowAs[] = [
  'percentOfTotal',
  'percentOfRow',
  'percentOfColumn',
  'percentOfParentRow',
  'percentOfParentColumn',
];

export const Shares: StoryObj = {
  name: 'Shares',
  parameters: params(
    'Each button shows Amount as another share: of the grand total, of the row, of the column, of the parent row group, of the parent column.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const pivot = (showAs: PivotShowAs) => ({
        rows: ['region', 'city'],
        columns: ['date:year'],
        values: [{ field: 'amount', showAs }],
      });
      const grid = s.grid<Row>({
        columns: salesColumns,
        rowData: salesRows(2000),
        getRowId: (r) => r.id,
        pivot: pivot('percentOfRow'),
      });
      for (const showAs of SHARES)
        s.button(bar, String(showAs), () => grid.setPivot(pivot(showAs)));
    }),
};

export const RunningTotal: StoryObj = {
  name: 'Running total',
  parameters: params(
    'Months down within each year: the running total adds each month to the ones above it and starts again in each year.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: salesColumns,
        rowData: salesRows(2000),
        getRowId: (r) => r.id,
        pivot: {
          rows: ['date:year', 'date:month'],
          values: ['amount', { field: 'amount', showAs: 'runningTotal', header: 'Year to date' }],
        },
      });
    }),
};

export const Difference: StoryObj = {
  name: 'Difference from another item',
  parameters: params(
    'Years across: Change is the difference from the previous year, Growth the same in percent, vs North compares each region with North. The first year has nothing to compare with and is blank.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: salesColumns,
        rowData: salesRows(2000),
        getRowId: (r) => r.id,
        pivot: {
          rows: ['region'],
          columns: ['date:year'],
          rowTotals: false,
          values: [
            { field: 'amount', showAs: { differenceFrom: 'date:year' }, header: 'Change' },
            {
              field: 'amount',
              showAs: { differenceFrom: 'date:year', percent: true },
              header: 'Growth',
            },
            {
              field: 'amount',
              showAs: { differenceFrom: 'region', item: 'North' },
              header: 'vs North',
            },
          ],
        },
      });
    }),
};

export const Rank: StoryObj = {
  name: 'Rank',
  parameters: params(
    'Each city is ranked among the cities of its region, the largest amount first. Equal values share a rank.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: salesColumns,
        rowData: salesRows(2000),
        getRowId: (r) => r.id,
        pivot: {
          rows: ['region', 'city'],
          values: ['amount', { field: 'amount', showAs: 'rank', header: 'Rank in region' }],
        },
      });
    }),
};
