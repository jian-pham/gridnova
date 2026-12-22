import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef } from 'gridnova';
import { makeOrders, money, mount, params, STATUSES, type Row } from '../../support';

// The guide is value-formatting.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Rendering/Value formatting' };
export default meta;

const rows = makeOrders(120).map((r) => ({ ...r, discount: (r.id % 7) / 20 }));

export const Basic: StoryObj = {
  parameters: params(
    'numberFormat and dateFormat take Intl options: Price as money, Discount as a percent, Date as a long date. The value in the row stays a number or an ISO date.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          { field: 'customer', header: 'Customer', width: 150 },
          {
            field: 'price',
            header: 'Price',
            width: 120,
            type: 'number',
            numberFormat: { style: 'currency', currency: 'USD' },
          },
          {
            field: 'discount',
            header: 'Discount',
            width: 100,
            type: 'number',
            numberFormat: { style: 'percent', maximumFractionDigits: 0 },
          },
          {
            field: 'date',
            header: 'Date',
            width: 170,
            type: 'date',
            dateFormat: { day: 'numeric', month: 'long', year: 'numeric' },
          },
        ],
        rowData: rows,
        getRowId: (r) => r.id,
      });
    }),
};

export const Formatter: StoryObj = {
  name: 'Formatter function',
  parameters: params(
    'formatter(value, params) returns the text of the cell. Qty reads "12 pcs"; Status shows its label; Customer is upper case. Sorting still uses the value.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          {
            field: 'customer',
            header: 'Customer',
            width: 160,
            formatter: (v) => String(v ?? '').toUpperCase(),
          },
          {
            field: 'qty',
            header: 'Qty',
            width: 100,
            type: 'number',
            formatter: (v) => `${String(v)} pcs`,
          },
          {
            field: 'status',
            header: 'Status',
            width: 120,
            formatter: (v) => STATUSES.find((x) => x.value === v)?.label ?? String(v),
          },
        ],
        rowData: rows,
        getRowId: (r) => r.id,
      });
    }),
};

const localeColumns: ColumnDef<Row>[] = [
  { field: 'code', header: 'Order', width: 120 },
  { field: 'price', header: 'Price', width: 120, type: 'number', numberFormat: money },
  { field: 'date', header: 'Date', width: 130, type: 'date' },
];

export const Locale: StoryObj = {
  parameters: params(
    'The grid option locale picks the separators and the date order of the default formatting: en-US on the left, de-DE on the right.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const cols = s.columns();
      s.grid<Row>(
        { columns: localeColumns, rowData: rows, getRowId: (r) => r.id, locale: 'en-US' },
        { parent: cols, height: 320 },
      );
      s.grid<Row>(
        { columns: localeColumns, rowData: rows, getRowId: (r) => r.id, locale: 'de-DE' },
        { parent: cols, height: 320 },
      );
    }),
};

export const ComputedValues: StoryObj = {
  name: 'Computed values',
  parameters: params(
    'Total has no field: valueGetter computes qty × price for each row, and numberFormat formats it. It sorts and filters like any number column.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          { field: 'qty', header: 'Qty', width: 80, type: 'number' },
          { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
          {
            colId: 'total',
            header: 'Total',
            width: 130,
            type: 'number',
            valueGetter: (r) => r.qty * r.price,
            numberFormat: money,
          },
        ],
        rowData: rows,
        getRowId: (r) => r.id,
      });
    }),
};
