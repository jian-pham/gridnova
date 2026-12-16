import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef } from 'gridnova';
import {
  describe,
  makeOrders,
  makeTree,
  money,
  mount,
  PRODUCTS,
  REGIONS,
  STATUSES,
  type Row,
} from '../support';

const meta: Meta = { title: 'Headers & row motion' };
export default meta;

export const HeaderWrap: StoryObj<{ wrapHeaderText: boolean; autoHeaderHeight: boolean }> = {
  name: 'Header text wrap and auto height',
  args: { wrapHeaderText: true, autoHeaderHeight: true },
  parameters: describe(
    'Long header texts wrap (wrapHeaderText) and the header rows grow to the tallest header (autoHeaderHeight), the group row on its own. Resize a column: the header height follows. Turn the options off to see one line with an ellipsis.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const flags = {
        wrapHeaderText: args.wrapHeaderText,
        autoHeaderHeight: args.autoHeaderHeight,
      };
      const columns: ColumnDef<Row>[] = [
        { field: 'code', header: 'Order', width: 110 },
        { field: 'customer', header: 'Customer name as on the invoice', width: 150, ...flags },
        {
          header: 'Quantities and prices agreed with the customer at the time of the order',
          ...flags,
          children: [
            {
              field: 'qty',
              header: 'Quantity ordered',
              width: 110,
              type: 'number',
              ...flags,
            },
            {
              field: 'price',
              header: 'Unit price before discounts and taxes',
              width: 120,
              type: 'number',
              numberFormat: money,
              ...flags,
            },
          ],
        },
        { field: 'region', header: 'Region', width: 100, type: 'select', options: REGIONS },
        {
          field: 'status',
          header: 'Delivery status reported by the carrier',
          width: 130,
          type: 'select',
          options: STATUSES,
          ...flags,
        },
      ];
      s.grid({
        columns,
        rowData: makeOrders(200),
        getRowId: (r) => r.id,
        filterRow: true,
        fitColumns: false,
      });
    }),
};

export const CollapsibleColumnGroups: StoryObj = {
  name: 'Collapsible column groups',
  parameters: describe(
    'Each year is a header group with a chevron: closed it shows the year total, open it shows the quarters (columnGroupShow). 2026 starts open (openByDefault). The open groups are part of getState(); the log shows columnGroupOpened.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const quarters = ['q1', 'q2', 'q3', 'q4'];
      const yearGroup = (y: number): ColumnDef<Row> => ({
        header: String(y),
        groupId: `y${y}`,
        openByDefault: y === 2026,
        children: [
          {
            field: `t${y}`,
            header: 'Year',
            width: 110,
            type: 'number',
            numberFormat: money,
            columnGroupShow: 'closed',
          },
          ...quarters.map((q): ColumnDef<Row> => ({
            field: `${q}${y}`,
            header: q.toUpperCase(),
            width: 100,
            type: 'number',
            numberFormat: money,
            columnGroupShow: 'open',
          })),
        ],
      });
      const rows = makeOrders(60).map((r): Row => {
        const out: Row = { id: r.id, customer: r.customer, region: r.region };
        for (const y of [2025, 2026]) {
          let total = 0;
          quarters.forEach((q, i) => {
            const v = Math.round(r.price * (r.qty + i) * (y === 2026 ? 1.1 : 1));
            out[`${q}${y}`] = v;
            total += v;
          });
          out[`t${y}`] = total;
        }
        return out;
      });
      const grid = s.grid({
        columns: [
          { field: 'customer', header: 'Customer', width: 160, pinned: 'left' },
          { field: 'region', header: 'Region', width: 100 },
          yearGroup(2025),
          yearGroup(2026),
        ],
        rowData: rows,
        getRowId: (r) => r.id,
        fitColumns: false,
      });
      s.button(bar, 'Open all', () => {
        grid.setColumnGroupOpened('y2025', true);
        grid.setColumnGroupOpened('y2026', true);
      });
      s.button(bar, 'Close all', () => {
        grid.setColumnGroupOpened('y2025', false);
        grid.setColumnGroupOpened('y2026', false);
      });
      grid.on('columnGroupOpened', (e) => s.log(`columnGroupOpened ${e.groupId} → ${e.opened}`));
    }),
};

export const StickyGroupRows: StoryObj<{ stickyGroupRows: boolean; tree: boolean }> = {
  name: 'Sticky group rows',
  args: { stickyGroupRows: true, tree: false },
  parameters: describe(
    'Scroll: the row of the group you are in (region, then product) stays under the header, and the next group pushes it away. Click a sticky row to collapse its group. Switch tree on for tree data.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      if (args.tree) {
        s.grid<Row>({
          columns: [
            { field: 'name', header: 'Team', width: 260, tree: true },
            { field: 'owner', header: 'Owner', width: 120 },
            { field: 'budget', header: 'Budget', width: 120, type: 'number', aggregate: 'sum' },
          ],
          rowData: makeTree(),
          getRowId: (r) => r.id,
          treeData: { defaultExpanded: true, aggregateParents: true },
          stickyGroupRows: args.stickyGroupRows,
        });
        return;
      }
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 130 },
          { field: 'customer', header: 'Customer', width: 160 },
          { field: 'region', header: 'Region', width: 100, type: 'select', options: REGIONS },
          { field: 'product', header: 'Product', width: 120, type: 'select', options: PRODUCTS },
          { field: 'qty', header: 'Qty', width: 80, type: 'number', aggregate: 'sum' },
          { field: 'status', header: 'Status', width: 110, type: 'select', options: STATUSES },
        ],
        rowData: makeOrders(1000),
        getRowId: (r) => r.id,
        groupBy: ['region', 'product'],
        groupDefaultExpanded: true,
        stickyGroupRows: args.stickyGroupRows,
        rowNumbers: true,
      });
    }),
};

export const RowAnimation: StoryObj<{ animateRows: boolean }> = {
  name: 'Row animation',
  args: { animateRows: true },
  parameters: describe(
    'animateRows: sort (click a header or the buttons), filter, group, drag a row by its handle, add or remove rows: the rows on screen slide to their new place. Nothing moves with reduced motion turned on in the system.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      let next = 1000;
      const grid = s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 130, rowDrag: true },
          { field: 'customer', header: 'Customer', width: 160 },
          { field: 'region', header: 'Region', width: 100, type: 'select', options: REGIONS },
          { field: 'qty', header: 'Qty', width: 80, type: 'number' },
          { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
        ],
        rowData: makeOrders(40),
        getRowId: (r) => r.id,
        animateRows: args.animateRows,
      });
      s.button(bar, 'Sort by qty', () => grid.setSortModel([{ colId: 'qty', dir: 'desc' }]));
      s.button(bar, 'Sort by customer', () =>
        grid.setSortModel([{ colId: 'customer', dir: 'asc' }]),
      );
      s.button(bar, 'Clear sort', () => grid.setSortModel([]));
      s.button(bar, 'Only North', () =>
        grid.setFilterModel({ region: { op: 'in', values: ['North'] } }),
      );
      s.button(bar, 'Clear filter', () => grid.setFilterModel({}));
      s.button(bar, 'Group by region', () =>
        grid.setGroupBy(grid.getGroupBy().length ? [] : ['region']),
      );
      s.button(bar, 'Add a row on top', () => {
        const id = next++;
        grid.addRows(
          [{ id, code: `NEW-${id}`, customer: 'New customer', region: 'North', qty: 1 }],
          {
            index: 0,
          },
        );
      });
      s.button(bar, 'Remove the first row', () => {
        const first = grid.getNodeAt(0);
        if (first && !first.group) grid.applyTransaction({ remove: [first.id] });
      });
    }),
};
