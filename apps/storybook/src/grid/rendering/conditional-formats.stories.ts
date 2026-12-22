import type { Meta, StoryObj } from '@storybook/html-vite';
import { makeOrders, money, mount, params, type Row } from '../../support';

// The guide is conditional-formats.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Rendering/Conditional formats' };
export default meta;

const rows = makeOrders(150).map((r) => ({ ...r, margin: ((r.id * 37) % 140) - 40 }));

export const Basic: StoryObj = {
  parameters: params(
    'Qty over 15 is green and under 3 red, with the built-in gn-cf-good and gn-cf-bad classes. Edit a Qty: the format follows the value.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          { field: 'customer', header: 'Customer', width: 160 },
          {
            field: 'qty',
            header: 'Qty',
            width: 90,
            type: 'number',
            editable: true,
            conditionalFormats: [
              { condition: { op: 'gt', value: 15 }, className: 'gn-cf-good' },
              { condition: { op: 'lt', value: 3 }, className: 'gn-cf-bad' },
            ],
          },
          { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
        ],
        rowData: rows,
        getRowId: (r) => r.id,
      });
    }),
};

export const ColorScale: StoryObj = {
  name: 'Color scale',
  parameters: params(
    'colorScale colors the background from the lowest to the highest value: two colors for Price, three (low, middle, high) for Margin.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          {
            field: 'price',
            header: 'Price',
            width: 120,
            type: 'number',
            numberFormat: money,
            conditionalFormats: [{ colorScale: { colors: ['#ffffff', '#f97316'] } }],
          },
          {
            field: 'margin',
            header: 'Margin',
            width: 110,
            type: 'number',
            conditionalFormats: [
              { colorScale: { colors: ['#fca5a5', '#ffffff', '#86efac'], min: -40, max: 100 } },
            ],
          },
        ],
        rowData: rows,
        getRowId: (r) => r.id,
      });
    }),
};

export const FormulaAndCode: StoryObj = {
  name: 'Formula and code',
  parameters: params(
    'A rule can test the whole row: a formula (qty > 10 AND region = "North") or a when function (VIP rows). The last rule sets an inline style.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          { field: 'region', header: 'Region', width: 100 },
          {
            field: 'qty',
            header: 'Qty',
            width: 90,
            type: 'number',
            conditionalFormats: [
              { formula: 'qty > 10 AND region = "North"', className: 'gn-cf-strong' },
              { when: ({ row }) => Boolean(row.vip), style: { fontStyle: 'italic' } },
            ],
          },
          { field: 'vip', header: 'VIP', width: 70, type: 'boolean' },
        ],
        rowData: rows,
        getRowId: (r) => r.id,
      });
    }),
};

export const StopRule: StoryObj = {
  name: 'Stop',
  parameters: params(
    'Every rule that applies is used, in order. stop: true ends the list: a negative Margin is red and skips the color scale after it.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          {
            field: 'margin',
            header: 'Margin',
            width: 120,
            type: 'number',
            conditionalFormats: [
              { condition: { op: 'lt', value: 0 }, className: 'gn-cf-bad', stop: true },
              { colorScale: { colors: ['#ffffff', '#86efac'] } },
            ],
          },
        ],
        rowData: rows,
        getRowId: (r) => r.id,
      });
    }),
};
