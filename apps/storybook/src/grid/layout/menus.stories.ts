import type { Meta, StoryObj } from '@storybook/html-vite';
import { controlsFor } from '../../docs/controls';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is menus.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Layout/Menus' };
export default meta;

const rows = makeOrders(200);

const groupedColumns = [
  { field: 'code', header: 'Order', width: 120 },
  {
    header: 'Customer',
    children: [
      { field: 'customer', header: 'Name', width: 160 },
      { field: 'region', header: 'Region', width: 100 },
    ],
  },
  {
    header: 'Line',
    children: [
      { field: 'product', header: 'Product', width: 120 },
      { field: 'qty', header: 'Qty', width: 80, type: 'number' as const },
    ],
  },
];

export const TryIt: StoryObj = {
  name: 'Try it',
  ...controlsFor('GridOptions', ['headerMenu', 'headerGroupMenu', 'cellMenu', 'notes'], {
    args: { headerMenu: true, headerGroupMenu: true, cellMenu: true, notes: true },
  }),
  parameters: params(
    'Turn the menus on and off in Controls, then right-click a header, a group header (Customer, Line) or a cell. notes gives cells their note items, so the cell menu has something to show.',
    [{ headerMenu: false, cellMenu: false }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({ ...args, columns: groupedColumns, rowData: rows, getRowId: (r) => r.id });
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'Right-click a header for its menu: sort, pin, move, column width, autosize, group by, hide, and a Columns submenu. Right-click a group header (Customer, Line) for the group menu. Shift+F10 opens it from the keyboard, and openHeaderMenu from code.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({ columns: groupedColumns, rowData: rows, getRowId: (r) => r.id });
      s.button(bar, 'Open the Qty header menu', () => grid.openHeaderMenu('qty'));
    }),
};

export const HeaderMenu: StoryObj = {
  name: 'Header menu items',
  parameters: params(
    'headerMenu gets the built-in items and returns the menu: here Group by is dropped by id, and Copy header plus a submenu are added after a separator.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: rows,
        getRowId: (r) => r.id,
        headerMenu: ({ column, items }) => [
          ...items.filter((i) => i === 'separator' || i.id !== 'groupBy'),
          'separator',
          {
            id: 'copyHeader',
            label: 'Copy header',
            action: () => s.log(`copy "${column.header}"`),
          },
          {
            label: 'More',
            items: [
              { label: `Column id: ${column.colId}`, disabled: true },
              { label: 'Checked item', checked: true, action: () => s.log('checked item') },
            ],
          },
        ],
      });
    }),
};

export const CellMenu: StoryObj = {
  name: 'Cell menu',
  parameters: params(
    "cellMenu adds the app's items to the built-in ones (here the note items, as notes: true). Right-click a cell, or press Shift+F10 on it. Group rows get no menu.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: rows,
        getRowId: (r) => r.id,
        notes: true,
        cellMenu: ({ node, column, value, items }) =>
          node.group
            ? []
            : [
                ...items,
                'separator',
                {
                  id: 'copy',
                  label: 'Copy',
                  hint: 'Ctrl+C',
                  action: () => void grid.copySelection(),
                },
                {
                  id: 'filterBy',
                  label: `Filter ${column.header} = ${String(value)}`,
                  action: () => grid.setColumnFilter(column.colId, { op: 'equals', value }),
                },
                {
                  id: 'clear',
                  label: 'Clear filters',
                  action: () => grid.setFilterModel({}),
                },
              ],
      });
    }),
};

export const OwnMenu: StoryObj = {
  name: 'A menu of your own',
  parameters: params(
    'A cellContextMenu handler calls preventDefault and opens its own menu with openMenu at the pointer. The built-in items are not shown.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({ columns: orderColumns, rowData: rows, getRowId: (r) => r.id });
      grid.on('cellContextMenu', (e) => {
        e.event.preventDefault();
        grid.openMenu(
          [
            { label: `Open ${String(e.row.code)}`, action: () => s.log(`open ${e.node.id}`) },
            { label: 'Copy', hint: 'Ctrl+C', action: () => void grid.copySelection() },
            'separator',
            { label: 'Delete', className: 'sb-negative', action: () => s.log('delete') },
          ],
          { x: e.event.clientX, y: e.event.clientY },
        );
      });
    }),
};

export const Off: StoryObj = {
  name: 'Turned off',
  parameters: params(
    'headerMenu: false and cellMenu: false: right-clicks show the browser menu. The headerContextMenu and cellContextMenu events still fire (see the log).',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: rows,
        getRowId: (r) => r.id,
        headerMenu: false,
        cellMenu: false,
      });
      grid.on('headerContextMenu', (e) => s.log(`headerContextMenu ${e.column.colId}`));
      grid.on('cellContextMenu', (e) => s.log(`cellContextMenu ${e.node.id}/${e.column.colId}`));
    }),
};
