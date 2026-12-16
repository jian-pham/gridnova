import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef, Density, MenuItem } from 'gridnova';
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

const columns: ColumnDef<Row>[] = [
  { field: 'code', header: 'Order', width: 120 },
  { field: 'customer', header: 'Customer', width: 160, editable: true },
  { field: 'region', header: 'Region', width: 100, type: 'select', options: REGIONS },
  { field: 'product', header: 'Product', width: 120, type: 'select', options: PRODUCTS },
  { field: 'qty', header: 'Qty', width: 80, type: 'number', editable: true },
  { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
  { field: 'date', header: 'Date', width: 120, type: 'date' },
  { field: 'status', header: 'Status', width: 110, type: 'select', options: STATUSES },
];

interface ToolbarArgs {
  density: Density;
  undoRedo: boolean;
}

const meta: Meta<ToolbarArgs> = { title: 'Layout/Toolbar and density' };
export default meta;

export const Toolbar: StoryObj<ToolbarArgs> = {
  name: 'Toolbar',
  args: { density: 'standard', undoRedo: true },
  argTypes: {
    density: { control: 'inline-radio', options: ['compact', 'standard', 'comfortable'] },
  },
  parameters: describe(
    'toolbar: a quick search box, Columns, Filters (the filter builder), Density and Export menus, and undo / redo. Tab to the bar, then move with the arrow keys; ↓ opens a menu. Make the window narrow: the buttons keep their icons only.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.grid({
        columns,
        rowData: makeOrders(2000),
        getRowId: (r) => r.id,
        density: args.density,
        toolbar: args.undoRedo
          ? [
              'search',
              'spacer',
              'undo',
              'redo',
              'separator',
              'columns',
              'filterBuilder',
              'density',
              'export',
            ]
          : true,
        statusBar: true,
      });
    }),
};

export const CustomItems: StoryObj<ToolbarArgs> = {
  name: 'Custom items',
  parameters: describe(
    'Items of your own next to the built-in ones: a button, a button with a menu and plain content. The Export menu offers Excel and PDF only, with a file name.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid({
        columns: [...columns, { field: 'vip', header: 'VIP', width: 70, type: 'boolean' }],
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        groupPanel: true,
        toolbar: {
          items: [
            'search',
            {
              id: 'vip',
              label: 'VIP only',
              onClick: (api) => {
                const on = !api.getFilterModel().vip;
                api.setFilterModel(on ? { vip: { op: 'equals', value: true } } : {});
                s.log(on ? 'VIP filter on' : 'VIP filter off');
              },
            },
            {
              id: 'group',
              label: 'Group by',
              items: (): MenuItem[] =>
                ['region', 'product', 'status'].map((colId) => ({
                  id: colId,
                  label: colId,
                  checked: grid.getGroupBy().includes(colId),
                  action: () => grid.setGroupBy([colId]),
                })),
            },
            'spacer',
            { id: 'note', render: () => ({ html: '<em class="sb-note">Orders 2026</em>' }) },
            'separator',
            'export',
          ],
          exportFormats: ['excel', 'pdf'],
          exportOptions: { excel: { fileName: 'orders' }, pdf: { fileName: 'orders' } },
        },
      });
    }),
};
