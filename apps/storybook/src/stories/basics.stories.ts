import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef, MenuItem } from 'gridnova';
import {
  describe,
  makeOrders,
  money,
  mount,
  PRODUCTS,
  REGIONS,
  STATUSES,
  type Row,
} from '../support';

const orderColumns: ColumnDef<Row>[] = [
  { field: 'code', header: 'Order', width: 120 },
  { field: 'customer', header: 'Customer', width: 160 },
  { field: 'region', header: 'Region', width: 100, type: 'select', options: REGIONS },
  { field: 'product', header: 'Product', width: 120, type: 'select', options: PRODUCTS },
  { field: 'qty', header: 'Qty', width: 80, type: 'number', aggregate: 'sum' },
  { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
  { field: 'date', header: 'Date', width: 120, type: 'date' },
  { field: 'status', header: 'Status', width: 110, type: 'select', options: STATUSES },
  { field: 'vip', header: 'VIP', width: 70, type: 'boolean' },
];

interface BasicArgs {
  rowCount: number;
  rowNumbers: boolean;
  checkboxColumn: boolean;
  rowSelection: 'none' | 'single' | 'multiple';
  editable: boolean;
  rowHeight: number;
}

const meta: Meta<BasicArgs> = {
  title: 'Basics',
};
export default meta;

export const BasicGrid: StoryObj<BasicArgs> = {
  name: 'Basic grid',
  args: {
    rowCount: 10000,
    rowNumbers: true,
    checkboxColumn: false,
    rowSelection: 'multiple',
    editable: false,
    rowHeight: 34,
  },
  argTypes: {
    rowCount: { control: { type: 'select' }, options: [0, 50, 1000, 10000, 100000] },
    rowSelection: { control: 'inline-radio', options: ['none', 'single', 'multiple'] },
    rowHeight: { control: { type: 'range', min: 24, max: 60, step: 2 } },
  },
  parameters: describe(
    'createGrid(container, { columns, rowData }). Scroll through the rows (only the ones in view are in the page), resize and drag headers, select a range with the mouse or Shift+arrows. Change the row count in Controls.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.grid({
        columns: orderColumns,
        rowData: makeOrders(args.rowCount),
        getRowId: (r) => r.id,
        rowNumbers: args.rowNumbers,
        checkboxColumn: args.checkboxColumn,
        rowSelection: args.rowSelection,
        editable: args.editable,
        rowHeight: args.rowHeight,
        ariaLabel: 'Orders',
      });
    }),
};

export const ColumnTypes: StoryObj = {
  name: 'Column types and formatting',
  parameters: describe(
    'type picks the sorting, filter, editor, alignment and export format: text, number, date, boolean, select. numberFormat / dateFormat take Intl options; formatter, renderer and cellClass do the rest.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const esc = (v: unknown) =>
        String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
      s.grid({
        columns: [
          { field: 'code', header: 'text', width: 120 },
          {
            field: 'price',
            header: 'number (currency)',
            type: 'number',
            width: 150,
            numberFormat: { style: 'currency', currency: 'USD' },
          },
          {
            field: 'qty',
            header: 'number (formatter)',
            type: 'number',
            width: 150,
            formatter: (v) => `${v} pcs`,
          },
          {
            field: 'date',
            header: 'date (long)',
            type: 'date',
            width: 170,
            dateFormat: { year: 'numeric', month: 'long', day: 'numeric' },
          },
          { field: 'vip', header: 'boolean', type: 'boolean', width: 90 },
          {
            field: 'status',
            header: 'select (labels)',
            type: 'select',
            options: STATUSES,
            width: 130,
          },
          {
            colId: 'badge',
            header: 'renderer ({ html })',
            width: 150,
            valueGetter: (r) => r.status,
            renderer: (p) => ({
              html: `<span style="padding:1px 6px;border-radius:8px;background:#e0e7ff">${esc(p.value)}</span>`,
            }),
          },
          {
            field: 'qty',
            colId: 'qtyClass',
            header: 'cellClass',
            type: 'number',
            width: 100,
            cellClass: (p) => (p.value < 5 ? 'sb-negative' : undefined),
          },
        ],
        rowData: makeOrders(200),
        getRowId: (r) => r.id,
        locale: 'en-US',
      });
    }),
};

export const Sorting: StoryObj = {
  parameters: describe(
    'Click a header to sort, Shift+click to add a second sort. The buttons call setSortModel; the log shows sortChanged.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid({
        columns: orderColumns,
        rowData: makeOrders(500),
        getRowId: (r) => r.id,
      });
      s.button(bar, 'Region, then qty desc', () =>
        grid.setSortModel([
          { colId: 'region', dir: 'asc' },
          { colId: 'qty', dir: 'desc' },
        ]),
      );
      s.button(bar, 'Clear sort', () => grid.setSortModel([]));
      grid.on('sortChanged', () => s.log(`sortChanged ${JSON.stringify(grid.getSortModel())}`));
    }),
};

export const Tooltips: StoryObj<{ tooltipDelay: number }> = {
  args: { tooltipDelay: 500 },
  argTypes: { tooltipDelay: { control: { type: 'range', min: 0, max: 2000, step: 100 } } },
  parameters: describe(
    'Hover cells and headers. Customer shows its text when cut off (tooltip: "overflow"), Amount a computed tooltip, Note always. Headers have headerTooltip.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const rows: Row[] = makeOrders(200).map((r, i) => ({
        ...r,
        note: i % 3 ? 'Deliver to the back entrance; ask for the warehouse manager.' : '',
      }));
      s.grid({
        columns: [
          { field: 'code', header: 'Order', width: 110, headerTooltip: 'Order number' },
          { field: 'customer', header: 'Customer', width: 90, tooltip: 'overflow' },
          { field: 'qty', header: 'Qty', type: 'number', width: 70 },
          { field: 'price', header: 'Price', type: 'number', width: 90 },
          {
            colId: 'amount',
            header: 'Amount',
            type: 'number',
            width: 110,
            valueGetter: (r) => Math.round(r.qty * r.price * 100) / 100,
            tooltip: (p) => `${p.row.qty} × ${p.row.price}`,
            headerTooltip: 'Qty × price',
          },
          // Note takes the spare width, so fitColumns leaves Customer narrow enough to cut off
          { field: 'note', header: 'Note', width: 200, flex: 1, tooltip: true },
        ],
        rowData: rows,
        getRowId: (r) => r.id,
        tooltipDelay: args.tooltipDelay,
      });
    }),
};

export const Menus: StoryObj = {
  parameters: describe(
    'Right-click a header for its menu (sort, pin, autosize, group by, hide, Columns). This story adds "Copy header" and drops "Group by". Right-click a cell for a custom cell menu built with openMenu.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid({
        columns: orderColumns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        editable: true,
        headerMenu: ({ column, items }) => [
          ...items.filter((i) => i === 'separator' || i.id !== 'groupBy'),
          'separator',
          { label: 'Copy header', action: () => s.log(`copy header "${column.header}"`) },
        ],
      });
      grid.on('cellContextMenu', (e) => {
        e.event.preventDefault();
        const items: MenuItem[] = [
          { label: 'Copy', hint: 'Ctrl+C', action: () => void grid.copySelection() },
          { label: 'Paste', hint: 'Ctrl+V', action: () => void grid.pasteFromClipboard() },
          'separator',
          { label: 'Edit row…', action: () => void grid.openRowForm(e.node.id) },
          { label: 'Delete row', action: () => grid.deleteRows([e.node.id]) },
        ];
        grid.openMenu(items, { x: e.event.clientX, y: e.event.clientY });
      });
      grid.on('menuItemClick', (e) => s.log(`menuItemClick ${e.item.id ?? e.item.label}`));
    }),
};

export const KeyBindings: StoryObj = {
  name: 'Custom key bindings',
  parameters: describe(
    "keyBindings moves built-in actions: find is Ctrl+Shift+F (Ctrl+F is the browser's), Backspace no longer clears. registerShortcut adds Ctrl+S (save) and Ctrl+D (fill down). Click a cell first so the grid has the keyboard.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid({
        columns: orderColumns,
        rowData: makeOrders(200),
        getRowId: (r) => r.id,
        editable: true,
        statusColumn: true,
        keyBindings: { find: 'Mod+Shift+F', clear: ['Delete'] },
        onSave: async ({ rows }) => {
          s.log(`saved ${rows.length} rows`);
          return {};
        },
      });
      s.onCleanup(
        grid.registerShortcut(['Mod+S', 'F9'], () => {
          void grid.save();
        }),
      );
      s.onCleanup(
        grid.registerShortcut('Mod+D', () => {
          const r = grid.getSelectedRange();
          const f = grid.getFocusedCell();
          if (!r || !f) return;
          // the focused cell's value, down to the end of the selected range
          const value = grid.getValue(f.rowId, f.colId);
          for (let i = Math.min(r.startRow, r.endRow); i <= Math.max(r.startRow, r.endRow); i++) {
            const node = grid.getNodeAt(i);
            if (node && node.id !== f.rowId) grid.setValue(node.id, f.colId, value);
          }
          s.log('filled down');
        }),
      );
    }),
};
