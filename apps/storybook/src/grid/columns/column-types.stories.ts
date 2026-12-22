import type { Meta, StoryObj } from '@storybook/html-vite';
import { argsWith, controlsFor, gridArgs, mergeControls } from '../../docs/controls';
import { makeOrders, mount, params, STATUSES, type Row } from '../../support';

// The guide is column-types.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Columns/Column types' };
export default meta;

// the options on this page, as controls described from the core's comments
const tryControls = mergeControls(
  controlsFor('GridOptions', ['inferTypes', 'locale'], {
    args: { inferTypes: true, locale: 'en-US' },
  }),
  controlsFor('ColumnDef', ['align'], { prefix: 'qty.', category: 'Qty column' }),
);

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'No column has a type. With inferTypes on, Qty and Price become numbers (right-aligned, formatted with the locale), Shipped a boolean and ETA a date; Code stays text. Try locale de-DE or vi-VN.',
    [{ inferTypes: false, locale: 'de-DE', 'qty.align': 'center' }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        ...gridArgs(args),
        columns: [
          { field: 'code', header: 'Code', width: 110 },
          { field: 'customer', header: 'Customer', width: 160 },
          { field: 'qty', header: 'Qty', width: 90, ...argsWith(args, 'qty.') },
          { field: 'price', header: 'Price', width: 110 },
          { field: 'shipped', header: 'Shipped', width: 100 },
          { field: 'eta', header: 'ETA', width: 130 },
        ],
        rowData: makeOrders(100).map((r) => ({
          id: r.id,
          code: String(1000 + r.id),
          customer: r.customer,
          qty: r.qty * 1000,
          price: r.price,
          shipped: r.vip,
          eta: r.date,
        })),
        getRowId: (r) => r.id,
        filterRow: true,
      });
    }),
};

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
