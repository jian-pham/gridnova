import type { Meta, StoryObj } from '@storybook/html-vite';
import type { MenuItem } from 'gridnova';
import { delay, describe, makeOrders, money, mount, REGIONS, type Row } from '../support';

const meta: Meta = { title: 'Menus, keys & data types' };
export default meta;

const CUSTOMERS = Array.from({ length: 300 }, (_, i) => ({
  value: i + 1,
  label: `${['Acme', 'Bolt', 'Cargo', 'Delta', 'Eagle', 'Fleet'][i % 6]} ${['Logistics', 'Shipping', 'Freight', 'Trading'][i % 4]} ${i + 1}`,
}));

export const CellMenu: StoryObj<{ notes: boolean; builtIn: boolean }> = {
  name: 'Cell menu with app items',
  args: { notes: true, builtIn: true },
  parameters: describe(
    "Right-click a cell. cellMenu gets the grid's own items (here the note items) and adds the app's: copy, edit the row in the form, hide the row, filter by the value. A function that returns an empty list leaves the browser's menu.",
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          { field: 'customer', header: 'Customer', width: 160 },
          { field: 'region', header: 'Region', width: 100, type: 'select', options: REGIONS },
          { field: 'qty', header: 'Qty', width: 80, type: 'number' },
          { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
        ],
        rowData: makeOrders(60),
        getRowId: (r) => r.id,
        editable: true,
        notes: args.notes,
        cellMenu: args.builtIn
          ? ({ node, column, value, items }): MenuItem[] => [
              ...items,
              ...(items.length ? (['separator'] as MenuItem[]) : []),
              { id: 'copy', label: 'Copy', hint: 'Ctrl+C', action: () => grid.copySelection() },
              { id: 'edit', label: 'Edit row…', action: () => void grid.openRowForm(node.id) },
              { id: 'hide', label: 'Hide row', action: () => grid.hideRows([node.id]) },
              {
                id: 'filter',
                label: `Filter ${column.header} = ${String(value)}`,
                action: () => grid.setColumnFilter(column.colId, { op: 'equals', value }),
              },
            ]
          : false,
      });
      grid.on('menuItemClick', (e) => s.log(`menuItemClick ${e.item.id ?? e.item.label}`));
    }),
};

export const ShortcutsInEditors: StoryObj = {
  name: 'Shortcuts inside editors',
  parameters: describe(
    'Ctrl+S (Cmd+S) saves, also while a cell is being edited or the find bar (Ctrl+F) has the keyboard: registerShortcut(…, { inEditors: true }). The handler commits the open editor first. F9 is registered without the option and only works on the grid itself.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120, editable: false },
          { field: 'customer', header: 'Customer', width: 180 },
          { field: 'qty', header: 'Qty', width: 80, type: 'number' },
        ],
        rowData: makeOrders(40),
        getRowId: (r) => r.id,
        editable: true,
        statusColumn: true,
        findBar: true,
      });
      grid.registerShortcut(
        'Mod+S',
        () => {
          const wasEditing = grid.isEditing;
          if (wasEditing && !grid.stopEditing()) return; // invalid: stay in the cell
          const changes = grid.getChanges();
          grid.commitChanges();
          s.log(
            `Ctrl+S ${wasEditing ? 'in an editor' : 'on the grid'}: ${changes.changed.length} saved`,
          );
        },
        { inEditors: true },
      );
      grid.registerShortcut('F9', () => s.log('F9 on the grid'));
    }),
};

export const RowFormLookup: StoryObj<{ latency: number; openOnStart: boolean }> = {
  name: 'Row form with a server lookup',
  args: { latency: 300, openOnStart: false },
  argTypes: { latency: { control: { type: 'range', min: 0, max: 2000, step: 100 } } },
  parameters: describe(
    'Customer is a lookup column. In the row form it searches the pretend server as you type: arrows and Enter or a click pick, Escape closes the list. Text that names no customer stops the form from saving.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120, required: true },
          {
            field: 'customerId',
            header: 'Customer',
            width: 220,
            required: true,
            lookup: {
              minLength: 1,
              delay: 200,
              search: async (text, _row, { signal }) => {
                await delay(args.latency, signal);
                const t = text.toLowerCase();
                return CUSTOMERS.filter((c) => c.label.toLowerCase().includes(t)).slice(0, 20);
              },
              label: (id) => CUSTOMERS[Number(id) - 1]?.label,
            },
          },
          { field: 'qty', header: 'Qty', width: 80, type: 'number' },
        ],
        rowData: [
          { id: 1, code: 'SO-1', customerId: 3, qty: 4 },
          { id: 2, code: 'SO-2', customerId: 18, qty: 1 },
        ],
        getRowId: (r) => r.id,
        editable: true,
        statusColumn: true,
      });
      const add = () =>
        void grid.openRowForm(null, { initial: { id: Date.now(), code: 'SO-NEW' } });
      s.button(bar, '+ Add…', add);
      s.button(bar, 'Edit first…', () => void grid.openRowForm(1));
      grid.on('rowFormClose', (e) =>
        s.log(`rowFormClose ${e.row ? JSON.stringify(e.row) : 'cancelled'}`),
      );
      if (args.openOnStart) setTimeout(add, 0);
    }),
};

export const InferTypes: StoryObj<{ inferTypes: boolean }> = {
  name: 'Data type inference',
  args: { inferTypes: true },
  parameters: describe(
    'The columns have no type. With inferTypes the grid looks at the first rows: Qty and Price become numbers (right-aligned, number filter), Shipped a boolean (check box), ETA a date (date editor and format). Turn it off to see them all as text.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const rows = makeOrders(80).map((r) => ({
        id: r.id,
        code: r.code,
        customer: r.customer,
        qty: r.qty,
        price: r.price,
        shipped: r.vip,
        eta: r.date,
      }));
      const grid = s.grid<Row>({
        columns: ['code', 'customer', 'qty', 'price', 'shipped', 'eta'].map((field) => ({
          field,
          header: field[0].toUpperCase() + field.slice(1),
          width: 130,
        })),
        rowData: rows,
        getRowId: (r) => r.id,
        editable: true,
        filterRow: true,
        inferTypes: args.inferTypes,
      });
      s.log(
        `types: ${grid
          .getColumns()
          .map((c) => `${c.colId}=${grid.getColumnType(c.colId)}`)
          .join(', ')}`,
      );
    }),
};

export const HiddenRows: StoryObj = {
  name: 'Hidden rows',
  parameters: describe(
    'Tick rows and hide them: they leave the view and the totals but stay in the data, and the filters are untouched (clearing them does not bring the rows back). Export with or without them.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          { field: 'region', header: 'Region', width: 100 },
          { field: 'qty', header: 'Qty', width: 80, type: 'number', aggregate: 'sum' },
        ],
        rowData: makeOrders(30),
        getRowId: (r) => r.id,
        checkboxColumn: true,
        rowSelection: 'multiple',
        statusBar: true,
      });
      s.button(bar, 'Hide selected', () => {
        grid.hideRows(grid.getSelectedNodes().map((n) => n.id));
        grid.deselectAll();
      });
      s.button(bar, 'Show all', () => grid.showRows());
      s.button(bar, 'CSV without hidden', () =>
        s.log(grid.getCsv().split('\n').length - 1 + ' lines'),
      );
      s.button(bar, 'CSV with hidden', () =>
        s.log(grid.getCsv({ includeHiddenRows: true }).split('\n').length - 1 + ' lines'),
      );
      grid.on('hiddenRowsChanged', (e) => s.log(`hiddenRowsChanged [${e.rowIds.join(', ')}]`));
      grid.hideRows([2, 3]);
    }),
};
