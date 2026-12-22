import type { Meta, StoryObj } from '@storybook/html-vite';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is sorting.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Sorting & filtering/Sorting' };
export default meta;

export const Basic: StoryObj = {
  parameters: params(
    'Click a header to sort ascending, again for descending, a third time to clear. Shift+click adds a column to the sort.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({ columns: orderColumns, rowData: makeOrders(200), getRowId: (r) => r.id });
    }),
};

export const FromCode: StoryObj = {
  name: 'From code',
  parameters: params(
    'setSortModel sorts by one or more columns; getSortModel reads the sort back. The log shows sortChanged.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(200),
        getRowId: (r) => r.id,
        initialState: { sort: [{ colId: 'region', dir: 'asc' }] },
      });
      s.button(bar, 'Region, then qty ↓', () =>
        grid.setSortModel([
          { colId: 'region', dir: 'asc' },
          { colId: 'qty', dir: 'desc' },
        ]),
      );
      s.button(bar, 'Price ↓', () => grid.setSortModel([{ colId: 'price', dir: 'desc' }]));
      s.button(bar, 'Clear', () => grid.setSortModel([]));
      grid.on('sortChanged', () => s.log(`sortChanged ${JSON.stringify(grid.getSortModel())}`));
    }),
};

const PRIORITY = ['High', 'Medium', 'Low'];

export const CustomComparator: StoryObj = {
  name: 'Custom comparator',
  parameters: params(
    "Priority sorts by its meaning (High, Medium, Low), not alphabetically, through the column's comparator. Order cannot be sorted (sortable: false).",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 130, sortable: false },
          { field: 'customer', header: 'Customer', width: 170 },
          {
            field: 'priority',
            header: 'Priority',
            width: 120,
            comparator: (a, b) => PRIORITY.indexOf(String(a)) - PRIORITY.indexOf(String(b)),
          },
          { field: 'qty', header: 'Qty', width: 90, type: 'number' },
        ],
        rowData: makeOrders(60).map((r, i) => ({ ...r, priority: PRIORITY[(i * 7) % 3] })),
        getRowId: (r) => r.id,
      });
    }),
};

export const CancelSort: StoryObj = {
  name: 'Cancel a sort',
  parameters: params(
    'beforeSort is cancelable: here sorting by Customer is refused with e.cancel().',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
      });
      grid.on('beforeSort', (e) => {
        if (e.sort.some((m) => m.colId === 'customer')) {
          e.cancel();
          s.log('beforeSort: sorting by customer refused');
        }
      });
    }),
};
