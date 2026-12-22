import type { Meta, StoryObj } from '@storybook/html-vite';
import { controlsFor, gridArgs } from '../../docs/controls';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is filtering-groups.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Sorting & filtering/Filtering groups' };
export default meta;

// the options on this page, as controls described from the core's comments
const tryControls = controlsFor(
  'GridOptions',
  ['groupAggFiltering', 'filterRow', 'groupDefaultExpanded'],
  { args: { groupAggFiltering: true, filterRow: true } },
);

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Qty > 150 is set. With groupAggFiltering it keeps the region / product groups whose Qty sum is above 150; without it, it tests orders and none is left. Type another filter under Qty.',
    [{ groupAggFiltering: false, groupDefaultExpanded: true }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        ...gridArgs(args),
        columns: orderColumns,
        rowData: makeOrders(500),
        getRowId: (r) => r.id,
        groupBy: ['region', 'product'],
        initialState: { filter: { qty: { op: 'gt', value: 150 } } },
      });
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'groupAggFiltering: a filter on Qty (sum) tests each group\'s total. Type ">200" under Qty, or click the button: only the region / product groups whose Qty sum is above 200 stay.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(500),
        getRowId: (r) => r.id,
        groupBy: ['region', 'product'],
        filterRow: true,
        groupAggFiltering: true,
      });
      s.button(bar, 'Qty sum > 200', () => grid.setColumnFilter('qty', { op: 'gt', value: 200 }));
      s.button(bar, 'Clear', () => grid.setFilterModel({}));
    }),
};

export const RowsByDefault: StoryObj = {
  name: 'Rows by default',
  parameters: params(
    "Without groupAggFiltering a filter tests rows: Qty > 15 keeps the orders above 15, and each group's total is the sum of the rows kept.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(500),
        getRowId: (r) => r.id,
        groupBy: ['region'],
        filterRow: true,
        initialState: { filter: { qty: { op: 'gt', value: 15 } } },
      });
    }),
};

export const GroupFilter: StoryObj = {
  name: 'groupFilter function',
  parameters: params(
    'groupFilter keeps the products (level 1) whose average Qty is above 10; regions (level 0) are all kept. It runs after the filters.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(500),
        getRowId: (r) => r.id,
        groupBy: ['region', 'product'],
        groupFilter: (group, level) =>
          level === 0 || Number(group.aggregates.qty) > group.leafCount * 10,
      });
    }),
};
