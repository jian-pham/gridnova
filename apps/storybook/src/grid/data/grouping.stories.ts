import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef } from 'gridnova';
import { controlsFor, gridArgs } from '../../docs/controls';
import {
  makeOrders,
  money,
  mount,
  params,
  PRODUCTS,
  REGIONS,
  STATUSES,
  type Row,
} from '../../support';

// The guide is grouping.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Data/Grouping & aggregation' };
export default meta;

/** Orders with a sum of Qty and an average Price on every group row. */
const columns: ColumnDef<Row>[] = [
  { field: 'code', header: 'Order', width: 130 },
  { field: 'customer', header: 'Customer', width: 160 },
  { field: 'region', header: 'Region', width: 100, type: 'select', options: REGIONS },
  { field: 'product', header: 'Product', width: 120, type: 'select', options: PRODUCTS },
  { field: 'date', header: 'Date', width: 110, type: 'date' },
  { field: 'qty', header: 'Qty', width: 80, type: 'number', aggregate: 'sum' },
  {
    field: 'price',
    header: 'Price (avg)',
    width: 110,
    type: 'number',
    numberFormat: money,
    aggregate: 'avg',
  },
  { field: 'status', header: 'Status', width: 110, type: 'select', options: STATUSES },
];

// the options on this page, as controls described from the core's comments
const tryControls = controlsFor(
  'GridOptions',
  ['groupDefaultExpanded', 'groupAggFiltering', 'stickyGroupRows', 'footer'],
  { args: { groupDefaultExpanded: true } },
);

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Change the options in Controls. With groupAggFiltering on, ">1500" in the filter row under Qty keeps the groups whose sum is above 1500.',
    [{ groupDefaultExpanded: false, groupAggFiltering: true, footer: false }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        ...gridArgs(args),
        columns,
        rowData: makeOrders(1000),
        getRowId: (r) => r.id,
        groupBy: ['region', 'product'],
        filterRow: true,
      });
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'Rows grouped by Region, then Product. Group rows show the sum of Qty and the average Price of their rows; the footer totals every row.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns,
        rowData: makeOrders(1000),
        getRowId: (r) => r.id,
        groupBy: ['region', 'product'],
        groupDefaultExpanded: 1,
      });
    }),
};

export const FromCode: StoryObj = {
  name: 'From code',
  parameters: params(
    'setGroupBy changes the grouping; expandAll and collapseAll open and close every group. The log shows groupByChanged and rowToggled.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(1000),
        getRowId: (r) => r.id,
        groupBy: ['region'],
      });
      s.button(bar, 'Region', () => grid.setGroupBy(['region']));
      s.button(bar, 'Status, then Region', () => grid.setGroupBy(['status', 'region']));
      s.button(bar, 'No grouping', () => grid.setGroupBy([]));
      s.button(bar, 'Expand all', () => grid.expandAll());
      s.button(bar, 'Collapse all', () => grid.collapseAll());
      grid.on('groupByChanged', (e) => s.log(`groupByChanged ${JSON.stringify(e.groupBy)}`));
      grid.on('rowToggled', (e) => s.log(`rowToggled ${e.node.id} expanded=${e.expanded}`));
    }),
};

export const DateIntervals: StoryObj = {
  name: 'Date intervals',
  parameters: params(
    'groupBy "date:quarter", then "date:month": the dates are grouped by quarter and by month, with no helper column.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns,
        rowData: makeOrders(1000),
        getRowId: (r) => r.id,
        groupBy: ['date:quarter', 'date:month'],
        groupDefaultExpanded: 1,
      });
    }),
};

export const CustomAggregate: StoryObj = {
  name: 'Custom aggregates',
  parameters: params(
    'Qty uses a function (the largest order), Price a named aggregate registered with registerAggregate (the median), Order counts its rows.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: [
          { field: 'region', header: 'Region', width: 110 },
          { field: 'code', header: 'Order', width: 130, aggregate: 'count' },
          {
            field: 'qty',
            header: 'Qty (max)',
            width: 100,
            type: 'number',
            aggregate: (values) => Math.max(...values.map(Number)),
          },
          {
            field: 'price',
            header: 'Price (median)',
            width: 130,
            type: 'number',
            numberFormat: money,
            aggregate: 'median',
          },
        ],
        rowData: makeOrders(400),
        getRowId: (r) => r.id,
      });
      grid.registerAggregate('median', (values) => {
        const sorted = values.map(Number).sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1]! + sorted[mid]!) / 2;
      });
      // registered once the grid exists: group after that, so the groups know the name
      grid.setGroupBy(['region']);
    }),
};

export const FilteringGroups: StoryObj = {
  name: 'Filtering groups',
  parameters: params(
    'groupAggFiltering: the filter row under Qty tests each group\'s sum, not the rows. Type ">1500" to keep the regions whose total is above 1500.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns,
        rowData: makeOrders(1000),
        getRowId: (r) => r.id,
        groupBy: ['region', 'product'],
        filterRow: true,
        groupAggFiltering: true,
      });
    }),
};

export const GroupFilter: StoryObj = {
  name: 'Group filter',
  parameters: params(
    'groupFilter keeps only the product groups (level 1) with more than 35 orders; regions (level 0) all stay.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns,
        rowData: makeOrders(1000),
        getRowId: (r) => r.id,
        groupBy: ['region', 'product'],
        groupDefaultExpanded: 1,
        groupFilter: (group, level) => level === 0 || group.leafCount > 35,
      });
    }),
};

export const StickyGroupRows: StoryObj = {
  name: 'Sticky group rows',
  parameters: params(
    'stickyGroupRows: scroll down and the group rows of the rows in view stay under the header, nested groups stacked. Click a sticky row to close its group.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns,
        rowData: makeOrders(1000),
        getRowId: (r) => r.id,
        groupBy: ['region', 'product'],
        groupDefaultExpanded: true,
        stickyGroupRows: true,
      });
    }),
};
