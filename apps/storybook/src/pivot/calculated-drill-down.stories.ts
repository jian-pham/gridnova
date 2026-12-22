import type { Meta, StoryObj } from '@storybook/html-vite';
import { mount, params, type Row } from '../support';
import { salesColumns, salesRows } from './pivot-data';

// The guide is calculated-drill-down.mdx; these are the demos it shows.
const meta: Meta = { title: 'Pivot/Calculated values & drill-down' };
export default meta;

export const Basic: StoryObj = {
  name: 'Calculated value',
  parameters: params(
    'Margin is Amount minus Cost, worked out in each cell from the other values; Cost is used but hidden. Subtotals calculate again from the totals.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: salesColumns,
        rowData: salesRows(2000),
        getRowId: (r) => r.id,
        pivot: {
          rows: ['region', 'city'],
          values: [
            'amount',
            { field: 'cost', hidden: true },
            {
              id: 'margin',
              header: 'Margin',
              calculate: (v) => (v.amount ?? 0) - (v.cost ?? 0),
              numberFormat: { maximumFractionDigits: 0 },
            },
          ],
        },
      });
    }),
};

export const Expression: StoryObj = {
  name: 'Calculated value as an expression',
  parameters: params(
    'The same margin and a margin rate, written as formula expressions over the value ids. Unlike functions, expressions are kept by getState and can be sent to a server.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: salesColumns,
        rowData: salesRows(2000),
        getRowId: (r) => r.id,
        pivot: {
          rows: ['product'],
          columns: ['date:year'],
          values: [
            'amount',
            { field: 'cost', hidden: true },
            { id: 'margin', header: 'Margin', calculate: 'amount - cost', hidden: true },
            {
              id: 'rate',
              header: 'Margin rate',
              calculate: 'IF(amount = 0, 0, margin / amount)',
              numberFormat: { style: 'percent', maximumFractionDigits: 1 },
            },
          ],
        },
      });
    }),
};

export const DrillDown: StoryObj = {
  name: 'Drill-down',
  parameters: params(
    'Double-click a number (or press Enter on it) to see the sales lines behind it, in a dialog. Subtotals and footer totals open too. The button opens the footer total of the Total column.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: salesColumns,
        rowData: salesRows(2000),
        getRowId: (r) => r.id,
        pivotDrillDown: true,
        pivot: { rows: ['region', 'city'], columns: ['product'], values: ['qty'] },
      });
      s.button(bar, 'Open the grand total', () =>
        s.log(`openPivotDrillDown → ${grid.openPivotDrillDown(null, 'pivot:0:*')}`),
      );
      s.button(bar, 'Rows of the grand total → log', () =>
        s.log(`getPivotCellRows: ${grid.getPivotCellRows(null, 'pivot:0:*')?.length} rows`),
      );
    }),
};

export const CustomDrillDown: StoryObj = {
  name: 'Drill-down of your own',
  parameters: params(
    'pivotDrillDown as a function gets the rows instead of opening the dialog: here it logs how many rows the cell covers and their keys.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: salesColumns,
        rowData: salesRows(2000),
        getRowId: (r) => r.id,
        pivotDrillDown: ({ rows, rowKeys, columnKeys, cellValue }) =>
          s.log(
            `${rows.length} rows, rowKeys ${JSON.stringify(rowKeys)}, columnKeys ${JSON.stringify(columnKeys)}, value ${String(cellValue)}`,
          ),
        pivot: { rows: ['region'], columns: ['product'], values: ['qty'] },
      });
    }),
};
