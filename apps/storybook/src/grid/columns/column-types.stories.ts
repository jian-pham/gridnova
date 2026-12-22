import type { Meta, StoryObj } from '@storybook/html-vite';
import { makeOrders, mount, params, STATUSES, type Row } from '../../support';

// The guide is column-types.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Columns/Column types' };
export default meta;

export const Basic: StoryObj = {
  parameters: params(
    'One column of each type. Sort, filter (the filter row) and double-click to edit: each type has its own comparison, filter input, editor and alignment.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'customer', header: 'text', width: 170 },
          { field: 'qty', header: 'number', width: 110, type: 'number' },
          { field: 'date', header: 'date', width: 140, type: 'date' },
          { field: 'vip', header: 'boolean', width: 110, type: 'boolean' },
          { field: 'status', header: 'select', width: 140, type: 'select', options: STATUSES },
        ],
        rowData: makeOrders(200),
        getRowId: (r) => r.id,
        editable: true,
        filterRow: true,
      });
    }),
};

export const Formats: StoryObj = {
  name: 'Number and date formats',
  parameters: params(
    'numberFormat and dateFormat take Intl options. The value stays a number or a date; only the text changes. The grid locale (Language in the toolbar) picks separators and month names.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          {
            field: 'price',
            header: 'Price (USD)',
            width: 140,
            type: 'number',
            numberFormat: { style: 'currency', currency: 'USD' },
          },
          {
            field: 'share',
            header: 'Share',
            width: 110,
            type: 'number',
            numberFormat: { style: 'percent', maximumFractionDigits: 1 },
          },
          {
            field: 'date',
            header: 'Date (long)',
            width: 180,
            type: 'date',
            dateFormat: { year: 'numeric', month: 'long', day: 'numeric' },
          },
        ],
        rowData: makeOrders(100).map((r) => ({ ...r, share: r.qty / 20 })),
        getRowId: (r) => r.id,
      });
    }),
};

export const Inferred: StoryObj = {
  name: 'Inferred types',
  parameters: params(
    'No column has a type: inferTypes looks at the first rows and picks number, boolean or date where every value agrees. The log shows getColumnType for each column. Code stays text: strings of digits are never converted.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: ['code', 'customer', 'qty', 'price', 'shipped', 'eta'].map((field) => ({
          field,
          header: field,
          width: 130,
        })),
        rowData: makeOrders(80).map((r) => ({
          id: r.id,
          code: String(1000 + r.id),
          customer: r.customer,
          qty: r.qty,
          price: r.price,
          shipped: r.vip,
          eta: r.date,
        })),
        getRowId: (r) => r.id,
        inferTypes: true,
        filterRow: true,
      });
      s.log(
        grid
          .getColumns()
          .map((c) => `${c.colId}=${grid.getColumnType(c.colId)}`)
          .join(', '),
      );
    }),
};
