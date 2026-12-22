import type { Meta, StoryObj } from '@storybook/html-vite';
import type { Density } from 'gridnova';
import { argsWith, controlsFor, gridArgs, mergeControls } from '../../docs/controls';
import { makeOrders, money, mount, orderColumns, params, type Row } from '../../support';

// The guide is density-sizing.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Appearance/Density & sizing' };
export default meta;

// the options on this page, as controls described from the core's comments
const tryControls = mergeControls(
  controlsFor('GridOptions', ['density', 'rowHeight', 'headerHeight']),
  controlsFor('ColumnDef', ['wrapText', 'autoHeight', 'wrapHeaderText', 'autoHeaderHeight'], {
    prefix: 'customer.',
    category: 'Customer column',
  }),
);

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Change the options in Controls: the grid options set the heights, the column options let the long names and the long header of the Customer column wrap and grow.',
    [
      { density: 'compact', 'customer.autoHeight': true, 'customer.autoHeaderHeight': true },
      { density: 'comfortable', rowHeight: 40, 'customer.wrapText': true },
    ],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        ...gridArgs(args),
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          {
            field: 'customer',
            header: 'Customer name as it appears on the invoice',
            width: 150,
            ...argsWith(args, 'customer.'),
          },
          { field: 'qty', header: 'Qty', width: 80, type: 'number' },
          { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
        ],
        rowData: makeOrders(100).map((r, i) => ({
          ...r,
          customer: i % 3 ? r.customer : `${r.customer} International Trading and Shipping`,
        })),
        getRowId: (r) => r.id,
      });
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    "setDensity switches between compact (0.75 times the heights), standard and comfortable (1.3 times). The toolbar's Density menu does the same; densityChanged is logged.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        toolbar: ['density'],
      });
      for (const d of ['compact', 'standard', 'comfortable'] as Density[])
        s.button(bar, d, () => grid.setDensity(d));
      grid.on('densityChanged', (e) => s.log(`densityChanged ${e.density}`));
    }),
};

export const Heights: StoryObj = {
  name: 'Row and header heights',
  parameters: params('rowHeight: 40 and headerHeight: 48, in pixels. Density scales them.'),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        rowHeight: 40,
        headerHeight: 48,
      });
    }),
};

export const PerRow: StoryObj = {
  name: 'Height per row',
  parameters: params(
    'getRowHeight returns a height for some rows (VIP orders are 48 px) and nothing for the others, which keep rowHeight.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        getRowHeight: ({ data }) => (data.vip ? 48 : undefined),
      });
    }),
};

export const AutoHeight: StoryObj = {
  name: 'Wrapping text',
  parameters: params(
    'The Note column has wrapText and autoHeight: long text wraps and the row grows to fit it.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const notes = [
        'Deliver to the back door, ring twice.',
        'Customer asked to split the order into two shipments, the second one after the holidays.',
        '',
        'Fragile.',
      ];
      s.grid<Row>({
        columns: [
          ...orderColumns.slice(0, 3),
          { field: 'note', header: 'Note', width: 260, wrapText: true, autoHeight: true },
        ],
        rowData: makeOrders(60).map((r, i) => ({ ...r, note: notes[i % notes.length] })),
        getRowId: (r) => r.id,
      });
    }),
};
