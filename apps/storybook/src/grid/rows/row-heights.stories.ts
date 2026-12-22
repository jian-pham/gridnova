import type { Meta, StoryObj } from '@storybook/html-vite';
import { argsWith, controlsFor, gridArgs, mergeControls } from '../../docs/controls';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is row-heights.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Rows/Row heights' };
export default meta;

const NOTES = [
  'Call before delivery.',
  'Deliver to the back entrance; the front door is closed on weekends. Ask for the warehouse manager and get a signature on the second copy of the invoice.',
  '',
  'Fragile: monitors packed separately.',
];

const withNotes = (n: number): Row[] =>
  makeOrders(n).map((r, i) => ({ ...r, note: NOTES[i % NOTES.length] }));

// the options on this page, as controls described from the core's comments
const tryControls = mergeControls(
  controlsFor('GridOptions', ['rowHeight'], { args: { rowHeight: 34 } }),
  controlsFor('ColumnDef', ['width', 'wrapText', 'autoHeight'], {
    prefix: 'note.',
    category: 'Note column',
    args: { 'note.width': 320 },
  }),
);

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Change the options in Controls. wrapText wraps the notes inside rowHeight; autoHeight grows each row to fit them. Make Note narrower to see more lines.',
    [{ rowHeight: 48, 'note.wrapText': true, 'note.autoHeight': true, 'note.width': 200 }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        ...gridArgs(args),
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          { field: 'customer', header: 'Customer', width: 150 },
          { field: 'note', header: 'Note', ...argsWith(args, 'note.') },
        ],
        rowData: withNotes(200),
        getRowId: (r) => r.id,
        fitColumns: false,
      });
    }),
};

export const Basic: StoryObj = {
  parameters: params('rowHeight sets every row to 48 px (default 34).'),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(200),
        getRowId: (r) => r.id,
        rowHeight: 48,
      });
    }),
};

export const PerRow: StoryObj = {
  name: 'Height per row',
  parameters: params(
    "getRowHeight makes VIP rows 56 px; the others return nothing and keep rowHeight. The buttons set and clear one row's height with setRowHeight.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(200),
        getRowId: (r) => r.id,
        getRowHeight: ({ data }) => (data.vip ? 56 : undefined),
      });
      s.button(bar, 'Row 3 → 90 px', () => grid.setRowHeight(3, 90));
      s.button(bar, 'Row 3 back', () => grid.setRowHeight(3, null));
    }),
};

export const AutoHeight: StoryObj = {
  name: 'Fit the content',
  parameters: params(
    'Note has autoHeight: its text wraps and each row grows to fit it. Rows are measured as they come into view.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          { field: 'customer', header: 'Customer', width: 150 },
          { field: 'note', header: 'Note (autoHeight)', width: 320, autoHeight: true },
        ],
        rowData: withNotes(300),
        getRowId: (r) => r.id,
      });
    }),
};

export const WrapText: StoryObj = {
  name: 'Wrapping without growing',
  parameters: params(
    'Note has wrapText but not autoHeight: the text wraps inside the 60 px rows and what does not fit is cut off.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          { field: 'note', header: 'Note (wrapText)', width: 320, wrapText: true },
        ],
        rowData: withNotes(100),
        getRowId: (r) => r.id,
        rowHeight: 60,
      });
    }),
};

export const Density: StoryObj = {
  name: 'Density',
  parameters: params(
    'density scales the row and header height: compact is 0.75 times, comfortable 1.3 times. The log shows densityChanged.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(200),
        getRowId: (r) => r.id,
        density: 'compact',
      });
      for (const d of ['compact', 'standard', 'comfortable'] as const)
        s.button(bar, d, () => grid.setDensity(d));
      grid.on('densityChanged', (e) => s.log(`densityChanged ${e.density}`));
    }),
};
