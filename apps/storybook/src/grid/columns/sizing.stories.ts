import type { Meta, StoryObj } from '@storybook/html-vite';
import { argsWith, controlsFor, gridArgs, mergeControls } from '../../docs/controls';
import { makeOrders, money, mount, orderColumns, params, type Row } from '../../support';

// The guide is sizing.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Columns/Sizing' };
export default meta;

// the options on this page, as controls described from the core's comments
const tryControls = mergeControls(
  controlsFor('GridOptions', ['fitColumns', 'autoSizeFill', 'scrollbarGutter']),
  controlsFor('ColumnDef', ['width', 'minWidth', 'maxWidth', 'flex', 'resizable'], {
    prefix: 'customer.',
    category: 'Customer column',
    args: { 'customer.width': 160 },
  }),
);

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Change the options in Controls: the grid options, and the column options of Customer. Drag a header edge to resize; the log shows columnResized.',
    [{ fitColumns: false, 'customer.flex': 1 }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        ...gridArgs(args),
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          { field: 'customer', header: 'Customer', ...argsWith(args, 'customer.') },
          { field: 'qty', header: 'Qty', width: 80, type: 'number' },
          { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
        ],
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
      });
      grid.on('columnResized', (e) => s.log(`columnResized ${e.colId} → ${e.width}px`));
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'Drag the right edge of a header to resize. The columns are narrower than the grid, so they grow to fill it (fitColumns, on by default). Qty stays between 60 and 120 px; Order cannot be resized.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120, resizable: false },
          { field: 'customer', header: 'Customer', width: 160 },
          { field: 'qty', header: 'Qty', width: 80, minWidth: 60, maxWidth: 120, type: 'number' },
          { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
        ],
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
      });
      grid.on('columnResized', (e) => s.log(`columnResized ${e.colId} → ${e.width}px`));
    }),
};

export const FixedWidths: StoryObj = {
  name: 'Fixed widths',
  parameters: params(
    'fitColumns: false keeps the widths as given: the grid leaves room on the right.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns.slice(0, 4),
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        fitColumns: false,
      });
    }),
};

export const Flex: StoryObj = {
  name: 'Flex columns',
  parameters: params(
    'Customer takes two shares and Product one share of the free width (flex); the others keep their width. Resize the browser window to see them follow.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          { field: 'customer', header: 'Customer (flex 2)', flex: 2, minWidth: 140 },
          { field: 'product', header: 'Product (flex 1)', flex: 1, minWidth: 100 },
          { field: 'qty', header: 'Qty', width: 80, type: 'number' },
        ],
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
      });
    }),
};

export const ScrollbarGutter: StoryObj = {
  name: 'Room for the scrollbar',
  parameters: params(
    "Add rows until they no longer fit. With scrollbarGutter: 'stable' the columns keep their width when the scrollbar appears; with 'auto', the default, they get narrower to make room for it.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const rows = makeOrders(200);
      let next = 6;
      const grid = s.grid<Row>({
        columns: orderColumns.slice(0, 4),
        rowData: rows.slice(0, next),
        getRowId: (r) => r.id,
        scrollbarGutter: 'stable',
      });
      s.button(bar, '+ Add 5 rows', () => {
        grid.addRows(rows.slice(next, next + 5), { focus: false });
        next += 5;
      });
      s.button(bar, 'stable', () => grid.setOptions({ scrollbarGutter: 'stable' }));
      s.button(bar, 'auto', () => grid.setOptions({ scrollbarGutter: 'auto' }));
    }),
};

export const Autosize: StoryObj = {
  name: 'Autosize',
  parameters: params(
    'autoSizeColumns fits columns to their header and content. "Fit, then fill" keeps fitColumns growing them to the grid width; "Fit exactly" holds each at its content width. The header menu has the same items.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        defaultColumn: { width: 70 },
        // every column starts at the default 70 px
        columns: orderColumns.map(({ width: _width, ...c }) => c),
        rowData: makeOrders(100).map((r, i) => ({
          ...r,
          customer: i % 5 ? r.customer : `${r.customer} International Trading`,
        })),
        getRowId: (r) => r.id,
      });
      s.button(bar, 'Fit, then fill', () => grid.autoSizeColumns());
      s.button(bar, 'Fit exactly', () => grid.autoSizeColumns(undefined, { fill: false }));
      s.button(bar, 'Fit Customer', () => grid.autoSizeColumns(['customer']));
      grid.on('columnResized', (e) => s.log(`columnResized ${e.colId} → ${e.width}px`));
    }),
};

export const FromCode: StoryObj = {
  name: 'From code',
  parameters: params(
    'setColumnWidth sets a width, brought within minWidth and maxWidth. A width set this way is kept: fitColumns and flex leave that column alone.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
      });
      s.button(bar, 'Customer 300 px', () => grid.setColumnWidth('customer', 300));
      s.button(bar, 'Customer 10 px (min 40)', () => grid.setColumnWidth('customer', 10));
      grid.on('columnResized', (e) => s.log(`columnResized ${e.colId} → ${e.width}px`));
    }),
};

export const WidthDialog: StoryObj = {
  name: 'Width dialog and keyboard',
  parameters: params(
    'Without a mouse: right-click a header (or Shift+F10 on it) and pick "Column width…" to type a width. In the header, Alt+Right and Alt+Left widen and narrow the column by 10 px (Shift: 50 px).',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
      });
      grid.on('columnResized', (e) => s.log(`columnResized ${e.colId} → ${e.width}px`));
    }),
};
