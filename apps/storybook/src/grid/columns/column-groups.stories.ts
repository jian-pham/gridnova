import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef } from 'gridnova';
import { argsWith, controlsFor, gridArgs, mergeControls } from '../../docs/controls';
import { makeOrders, money, mount, params, STATUSES, type Row } from '../../support';

// The guide is column-groups.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Columns/Column groups' };
export default meta;

// the options on this page, as controls described from the core's comments
const tryControls = mergeControls(
  controlsFor('GridOptions', ['headerHeight'], { args: { headerHeight: 38 } }),
  controlsFor('ColumnDef', ['header', 'openByDefault', 'wrapHeaderText', 'autoHeaderHeight'], {
    prefix: 'delivery.',
    category: 'Delivery group',
    args: { 'delivery.header': 'Delivery details for the customer' },
  }),
);

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Change the options in Controls. Delivery is a collapsible group: closed it shows Status, open also Date and Region (columnGroupShow). openByDefault applies when the grid is created. wrapHeaderText and autoHeaderHeight decide how the long group header fits.',
    [{ headerHeight: 60, 'delivery.openByDefault': true, 'delivery.autoHeaderHeight': true }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        ...gridArgs(args),
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          { field: 'customer', header: 'Customer', width: 160 },
          {
            groupId: 'delivery',
            ...argsWith(args, 'delivery.'),
            children: [
              { field: 'status', header: 'Status', width: 110 },
              { field: 'date', header: 'Date', width: 120, type: 'date', columnGroupShow: 'open' },
              { field: 'region', header: 'Region', width: 100, columnGroupShow: 'open' },
            ],
          },
        ],
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        fitColumns: false,
      });
      grid.on('columnGroupOpened', (e) => s.log(`columnGroupOpened ${e.groupId} → ${e.opened}`));
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'A column with children is a header group: Line and Delivery span their columns. Groups nest: Order holds Line.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'customer', header: 'Customer', width: 170 },
          {
            header: 'Order',
            children: [
              { field: 'code', header: 'Code', width: 120 },
              {
                header: 'Line',
                children: [
                  { field: 'product', header: 'Product', width: 120 },
                  { field: 'qty', header: 'Qty', width: 80, type: 'number' },
                  {
                    field: 'price',
                    header: 'Price',
                    width: 110,
                    type: 'number',
                    numberFormat: money,
                  },
                ],
              },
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
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
      });
    }),
};

const QUARTERS = ['q1', 'q2', 'q3', 'q4'];

function yearGroup(year: number): ColumnDef<Row> {
  return {
    header: String(year),
    groupId: `y${year}`,
    openByDefault: year === 2026,
    children: [
      {
        field: `t${year}`,
        header: 'Year',
        width: 110,
        type: 'number',
        numberFormat: money,
        columnGroupShow: 'closed',
      },
      ...QUARTERS.map((q): ColumnDef<Row> => ({
        field: `${q}${year}`,
        header: q.toUpperCase(),
        width: 100,
        type: 'number',
        numberFormat: money,
        columnGroupShow: 'open',
      })),
    ],
  };
}

function yearRows(): Row[] {
  return makeOrders(60).map((r): Row => {
    const out: Row = { id: r.id, customer: r.customer };
    for (const y of [2025, 2026]) {
      let total = 0;
      QUARTERS.forEach((q, i) => {
        const v = Math.round(r.price * (r.qty + i) * (y === 2026 ? 1.1 : 1));
        out[`${q}${y}`] = v;
        total += v;
      });
      out[`t${y}`] = total;
    }
    return out;
  });
}

export const Collapsible: StoryObj = {
  name: 'Collapsible groups',
  parameters: params(
    'Closed, a year shows its total; open, its quarters (columnGroupShow). 2026 starts open (openByDefault). Click the chevron in a year header, or use the buttons. The log shows columnGroupOpened.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: [
          { field: 'customer', header: 'Customer', width: 170, pinned: 'left' },
          yearGroup(2025),
          yearGroup(2026),
        ],
        rowData: yearRows(),
        getRowId: (r) => r.id,
        fitColumns: false,
      });
      for (const open of [true, false])
        s.button(bar, open ? 'Open all' : 'Close all', () => {
          grid.setColumnGroupOpened('y2025', open);
          grid.setColumnGroupOpened('y2026', open);
        });
      s.button(bar, 'Is 2025 open?', () =>
        s.log(`2025 open: ${grid.isColumnGroupOpened('y2025')}`),
      );
      grid.on('columnGroupOpened', (e) => s.log(`columnGroupOpened ${e.groupId} → ${e.opened}`));
    }),
};

export const ColumnList: StoryObj = {
  name: 'Groups in the column list',
  parameters: params(
    "The Columns panel at the right, the toolbar's Columns menu and Columns in any header menu all show groups as a tree above their columns: a group's mark is on, off or mixed (Price starts hidden, so Line and Order are mixed); click a group to show or hide all its columns. The chevron folds a group, and it stays folded. In the menu, keyboard: Right unfolds, Left folds or goes to the parent. The log shows columnVisible.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: [
          { field: 'customer', header: 'Customer', width: 170 },
          {
            header: 'Order',
            groupId: 'order',
            children: [
              { field: 'code', header: 'Code', width: 120 },
              {
                header: 'Line',
                groupId: 'line',
                children: [
                  { field: 'product', header: 'Product', width: 120 },
                  { field: 'qty', header: 'Qty', width: 80, type: 'number' },
                  {
                    field: 'price',
                    header: 'Price',
                    width: 110,
                    type: 'number',
                    numberFormat: money,
                    hidden: true,
                  },
                ],
              },
            ],
          },
          {
            header: 'Delivery',
            groupId: 'delivery',
            children: [
              { field: 'date', header: 'Date', width: 120, type: 'date' },
              { field: 'status', header: 'Status', width: 110, type: 'select', options: STATUSES },
            ],
          },
        ],
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        toolbar: ['search', 'spacer', 'columns'],
        sidePanel: { panels: ['columns'], open: 'columns' },
      });
      grid.on('columnVisible', (e) => s.log(`columnVisible ${e.colId} → ${e.visible}`));
    }),
};

export const HeaderHeight: StoryObj = {
  name: 'Header height and wrapping',
  parameters: params(
    'headerHeight sets each header row to 48 px. Gross weight in kilograms has autoHeaderHeight: its text wraps and its header row grows to fit. Shipment wraps its group header the same way.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        headerHeight: 48,
        columns: [
          {
            header: 'Shipment details for the customer',
            autoHeaderHeight: true,
            children: [
              { field: 'code', header: 'Code', width: 120 },
              { field: 'customer', header: 'Customer', width: 150 },
            ],
          },
          {
            field: 'qty',
            header: 'Gross weight in kilograms',
            width: 100,
            type: 'number',
            autoHeaderHeight: true,
          },
          { field: 'date', header: 'Estimated time of arrival', width: 120, type: 'date' },
        ],
        rowData: makeOrders(60),
        getRowId: (r) => r.id,
        fitColumns: false,
      });
    }),
};
