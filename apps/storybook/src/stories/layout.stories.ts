import type { Meta, StoryObj } from '@storybook/html-vite';
import { createGrid, type ColumnDef } from 'gridnova';
import {
  describe,
  makeOrders,
  money,
  mount,
  orderLines,
  PRODUCTS,
  REGIONS,
  STATUSES,
  type Row,
} from '../support';

const columns: ColumnDef<Row>[] = [
  { field: 'code', header: 'Order', width: 120 },
  { field: 'customer', header: 'Customer', width: 160 },
  { field: 'region', header: 'Region', width: 100, type: 'select', options: REGIONS },
  { field: 'product', header: 'Product', width: 120, type: 'select', options: PRODUCTS },
  { field: 'qty', header: 'Qty', width: 80, type: 'number', aggregate: 'sum' },
  { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
  { field: 'date', header: 'Date', width: 120, type: 'date' },
  { field: 'status', header: 'Status', width: 110, type: 'select', options: STATUSES },
];

const meta: Meta = { title: 'Layout' };
export default meta;

export const PinnedColumnsAndRows: StoryObj = {
  name: 'Pinned columns and rows',
  parameters: describe(
    'Order is pinned left and Status right; scroll sideways. pinnedTopRowData and pinnedBottomRowData stay put while the rows scroll, and are left out of sorting, filters and export. Pin and unpin from the header menu.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const wide: ColumnDef<Row>[] = columns.map((c) => ({
        ...c,
        width: 160,
        pinned: c.field === 'code' ? 'left' : c.field === 'status' ? 'right' : undefined,
      }));
      s.grid({
        columns: wide,
        rowData: makeOrders(500),
        getRowId: (r) => r.id,
        pinnedTopRowData: [{ code: 'TARGET', customer: 'Monthly target', qty: 5000 }],
        pinnedBottomRowData: [{ code: 'LAST YEAR', customer: 'Same month last year', qty: 4100 }],
        rowClass: (node) => (node.pinned ? 'gn-cell-aggregate' : ''),
      });
    }),
};

export const ColumnGroupsAndSpans: StoryObj = {
  name: 'Column groups and spans',
  parameters: describe(
    'A column with children is a header group (right-click a group header for its menu). Section rows span every column with colSpan. Region merges equal neighbours with merge: true.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const rows: Row[] = [];
      for (const region of REGIONS) {
        rows.push({ id: `s-${region}`, section: true, region, customer: `${region} region` });
        for (const r of makeOrders(40)
          .filter((o) => o.region === region)
          .slice(0, 6))
          rows.push({ ...r, id: `${region}-${r.id}` });
      }
      s.grid({
        columns: [
          {
            field: 'customer',
            header: 'Customer',
            width: 180,
            colSpan: (p) => (p.row.section ? 5 : 1),
            cellStyle: (p) => (p.row.section ? { fontWeight: '600' } : undefined),
          },
          { field: 'region', header: 'Region', width: 100, merge: true },
          {
            header: 'Line',
            children: [
              { field: 'product', header: 'Product', width: 120 },
              { field: 'qty', header: 'Qty', width: 80, type: 'number' },
              { field: 'price', header: 'Price', width: 100, type: 'number', numberFormat: money },
            ],
          },
          {
            header: 'Delivery',
            children: [
              { field: 'date', header: 'Date', width: 120, type: 'date' },
              { field: 'status', header: 'Status', width: 110, type: 'select', options: STATUSES },
            ],
          },
        ],
        rowData: rows,
        getRowId: (r) => r.id,
      });
    }),
};

export const RowHeightsAndWrap: StoryObj = {
  name: 'Row heights and wrapped text',
  parameters: describe(
    'Note has autoHeight: rows grow to fit the wrapped text. VIP rows are taller through getRowHeight. The button sets one row to 80 px with setRowHeight.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const notes = [
        'Call before delivery.',
        'Deliver to the back entrance; the front door is closed on weekends. Ask for the warehouse manager and get a signature on the second copy of the invoice.',
        '',
        'Fragile: monitors packed separately.',
      ];
      const bar = s.toolbar();
      const grid = s.grid({
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          { field: 'customer', header: 'Customer', width: 150 },
          { field: 'vip', header: 'VIP', type: 'boolean', width: 70 },
          { field: 'note', header: 'Note (autoHeight)', width: 320, autoHeight: true },
        ],
        rowData: makeOrders(300).map((r, i): Row => ({ ...r, note: notes[i % notes.length] })),
        getRowId: (r) => r.id,
        getRowHeight: ({ data }) => (data.vip ? 48 : null),
      });
      s.button(bar, 'Row 3 → 80 px', () => grid.setRowHeight(3, 80));
      s.button(bar, 'Reset heights', () => {
        grid.setRowHeight(3, null);
        grid.resetRowHeights();
      });
    }),
};

export const Pagination: StoryObj<{ pageSize: number; pagination: boolean }> = {
  args: { pagination: true, pageSize: 50 },
  argTypes: { pageSize: { control: { type: 'select' }, options: [20, 50, 100, 500] } },
  parameters: describe(
    'pagination: true shows pageSize rows at a time with a page bar. Sorting and filtering go back to page 1. The log shows pageChanged.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid({
        columns,
        rowData: makeOrders(2000),
        getRowId: (r) => r.id,
        pagination: args.pagination,
        pageSize: args.pageSize,
        filterRow: true,
      });
      grid.on('pageChanged', (e) =>
        s.log(`pageChanged page ${e.page + 1} of ${e.pageCount}, ${e.rowCount} rows`),
      );
    }),
};

export const StatusBar: StoryObj = {
  name: 'Status bar',
  parameters: describe(
    'The bar under the grid shows the row count, the filtered count and the selection. Select two or more cells of Qty or Price to see count, sum, average, min and max.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid({
        columns,
        rowData: makeOrders(1000),
        getRowId: (r) => r.id,
        filterRow: true,
        checkboxColumn: true,
        statusBar: { aggregates: ['count', 'sum', 'avg', 'min', 'max'], rows: true },
      });
    }),
};

export const SidePanel: StoryObj = {
  name: 'Side panel',
  parameters: describe(
    'Tabs at the right edge: Columns (show, hide, reorder, group by), Filters, and Pivot. The Columns panel starts open.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid({
        columns,
        rowData: makeOrders(500),
        getRowId: (r) => r.id,
        sidePanel: { panels: ['columns', 'filters', 'pivot'], open: 'columns', width: 260 },
      });
    }),
};

export const MasterDetail: StoryObj<{ detailHeight: 'auto' | number }> = {
  name: 'Master–detail',
  args: { detailHeight: 'auto' },
  argTypes: { detailHeight: { control: 'inline-radio', options: ['auto', 160, 240] } },
  parameters: describe(
    'Click the toggle next to an order (or → on it) to open its lines in a nested grid. Orders with id divisible by 5 have no lines and no toggle (isRowMaster).',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid({
        columns,
        rowData: makeOrders(200),
        getRowId: (r) => r.id,
        isRowMaster: (r) => r.id % 5 !== 0,
        detailHeight: args.detailHeight,
        detailRenderer: ({ data }) => ({
          mount: (host: HTMLElement) => {
            const box = document.createElement('div');
            box.style.height = '150px';
            host.appendChild(box);
            const lines = createGrid(box, {
              columns: [
                { field: 'sku', header: 'SKU', width: 110 },
                { field: 'product', header: 'Product', width: 130 },
                { field: 'qty', header: 'Qty', type: 'number', width: 80, aggregate: 'sum' },
                { field: 'price', header: 'Price', type: 'number', width: 100 },
              ],
              rowData: orderLines(data),
            });
            return () => lines.destroy();
          },
        }),
      });
      s.button(bar, 'Open all', () => grid.setAllDetailsOpen(true));
      s.button(bar, 'Close all', () => grid.setAllDetailsOpen(false));
      grid.on('rowDetailToggled', (e) => s.log(`rowDetailToggled ${e.node.id} ${e.open}`));
    }),
};

export const RightToLeft: StoryObj<{ rtl: boolean }> = {
  name: 'Right to left',
  args: { rtl: true },
  parameters: describe(
    'rtl: true lays the grid out from the right: columns, left-pinned columns, the scrollbar, arrow keys, resizing and the side panel follow.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.root.dir = args.rtl ? 'rtl' : 'ltr';
      s.grid({
        columns: columns.map((c) => (c.field === 'code' ? { ...c, pinned: 'left' } : c)),
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        rtl: args.rtl,
        rowNumbers: true,
        sidePanel: true,
      });
    }),
};
