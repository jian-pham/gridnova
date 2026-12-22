import type { Meta, StoryObj } from '@storybook/html-vite';
import { mount, params, type Row } from '../support';
import { salesColumns, salesRows } from './pivot-data';

// The guide is date-intervals.mdx; these are the demos it shows.
const meta: Meta = { title: 'Pivot/Date intervals' };
export default meta;

export const Basic: StoryObj = {
  parameters: params(
    'date:year and date:quarter group the dates without a helper column: years with their quarters down, regions across.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: salesColumns,
        rowData: salesRows(2000),
        getRowId: (r) => r.id,
        pivot: {
          rows: ['date:year', 'date:quarter'],
          columns: ['region'],
          values: ['amount'],
        },
      });
    }),
};

export const RepeatingParts: StoryObj = {
  name: 'Repeating parts',
  parameters: params(
    'date:monthOfYear puts every March in one row, so the years (date:year, across) compare side by side.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: salesColumns,
        rowData: salesRows(2000),
        getRowId: (r) => r.id,
        pivot: { rows: ['date:monthOfYear'], columns: ['date:year'], values: ['qty'] },
      });
    }),
};

export const PickInterval: StoryObj = {
  name: 'Pick an interval',
  parameters: params('The same sales by each interval. Buttons call setPivot.'),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: salesColumns,
        rowData: salesRows(2000),
        getRowId: (r) => r.id,
        pivot: { rows: ['date:month'], values: ['amount'] },
      });
      for (const interval of [
        'year',
        'quarter',
        'month',
        'week',
        'day',
        'quarterOfYear',
        'monthOfYear',
        'dayOfWeek',
      ])
        s.button(bar, interval, () =>
          grid.setPivot({ rows: [`date:${interval}`], values: ['amount'] }),
        );
    }),
};

export const GroupBy: StoryObj = {
  name: 'Grouping rows by interval',
  parameters: params(
    'Intervals work in groupBy too, outside pivot mode: rows grouped by year, then by month.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: salesColumns.map((c) =>
          'field' in c && (c.field === 'qty' || c.field === 'amount')
            ? { ...c, aggregate: 'sum' as const }
            : c,
        ),
        rowData: salesRows(500),
        getRowId: (r) => r.id,
        groupBy: ['date:year', 'date:month'],
      });
    }),
};
