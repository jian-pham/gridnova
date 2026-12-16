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

const columns: ColumnDef<Row>[] = [
  { field: 'code', header: 'Order', width: 130 },
  { field: 'customer', header: 'Customer', width: 160 },
  { field: 'region', header: 'Region', width: 100, type: 'select', options: REGIONS },
  { field: 'product', header: 'Product', width: 120, type: 'select', options: PRODUCTS },
  { field: 'month', header: 'Month', width: 80 },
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

const meta: Meta = { title: 'Grouping & pivot' };
export default meta;

interface GroupArgs {
  groupBy: string[];
  groupDefaultExpanded: boolean | number;
  groupPanel: boolean;
}

export const GroupingAndTotals: StoryObj<GroupArgs> = {
  name: 'Grouping and totals',
  args: { groupBy: ['region', 'product'], groupDefaultExpanded: 1, groupPanel: true },
  argTypes: {
    groupBy: { control: 'check', options: ['region', 'product', 'status', 'month'] },
    groupDefaultExpanded: { control: 'inline-radio', options: [false, 1, 2, true] },
  },
  parameters: describe(
    'Rows grouped by region and product, with group totals (sum of Qty, average Price) and a footer. Drag headers onto the group panel, drag chips to reorder, × to ungroup. Left / Right collapse and expand.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(2000),
        getRowId: (r) => r.id,
        groupBy: args.groupBy,
        groupDefaultExpanded: args.groupDefaultExpanded,
        groupPanel: args.groupPanel,
      });
      s.button(bar, 'Expand all', () => grid.expandAll());
      s.button(bar, 'Collapse all', () => grid.collapseAll());
      grid.on('groupByChanged', () => s.log(`groupBy ${JSON.stringify(grid.getGroupBy())}`));
    }),
};

export const TotalRows: StoryObj<{
  groupTotalRow: 'top' | 'bottom';
  grandTotalRow: 'none' | 'top' | 'bottom' | 'pinnedBottom';
}> = {
  name: 'Group footers and grand total',
  args: { groupTotalRow: 'bottom', grandTotalRow: 'bottom' },
  argTypes: {
    groupTotalRow: { control: 'inline-radio', options: ['top', 'bottom'] },
    grandTotalRow: { control: 'inline-radio', options: ['none', 'top', 'bottom', 'pinnedBottom'] },
  },
  parameters: describe(
    'groupTotalRow: "bottom" puts each open group\'s totals in a row under its rows ("Total North"); the open group row leaves its totals to it. grandTotalRow adds a "Grand total" row first or last in the list, or uses the pinned footer. Edit a Qty to see the totals follow.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: columns.map((c) =>
          'field' in c && c.field === 'qty' ? { ...c, editable: true } : c,
        ),
        rowData: makeOrders(400),
        getRowId: (r) => r.id,
        groupBy: ['region', 'product'],
        groupDefaultExpanded: 1,
        groupTotalRow: args.groupTotalRow,
        grandTotalRow: args.grandTotalRow === 'none' ? undefined : args.grandTotalRow,
      });
    }),
};

export const TreeData: StoryObj<{ aggregateParents: boolean }> = {
  name: 'Tree data',
  args: { aggregateParents: true },
  parameters: describe(
    'Nested rows from children arrays. With treeData: { aggregateParents: true } each parent shows the sum of the leaves under it; edit a leaf budget and the parents follow.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'name', header: 'Team', width: 240, tree: true },
          {
            field: 'budget',
            header: 'Budget',
            type: 'number',
            width: 140,
            aggregate: 'sum',
            numberFormat: { style: 'currency', currency: 'USD', maximumFractionDigits: 0 },
          },
        ],
        rowData: makeTree(),
        getRowId: (r) => r.id,
        editable: true,
        treeData: { defaultExpanded: true, aggregateParents: args.aggregateParents },
      });
    }),
};

export const Pivot: StoryObj<{
  rows: string[];
  columns: string[];
  rowTotals: boolean;
  grandTotals: boolean;
}> = {
  args: { rows: ['region'], columns: ['product'], rowTotals: true, grandTotals: true },
  argTypes: {
    rows: { control: 'check', options: ['region', 'status', 'month'] },
    columns: { control: 'check', options: ['product', 'status', 'month'] },
  },
  parameters: describe(
    "Pivot mode: one row per region, one column per product, the sum of Qty and the average Price in each cell, with totals. Edit the setup in the side panel's Pivot tab, or turn pivot off to see the rows.",
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const config = {
        rows: args.rows.length ? args.rows : ['region'],
        columns: args.columns,
        values: ['qty', { field: 'price', aggregate: 'avg' as const, header: 'Avg price' }],
        rowTotals: args.rowTotals,
        grandTotals: args.grandTotals,
      };
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(3000),
        getRowId: (r) => r.id,
        pivot: config,
        sidePanel: { panels: ['columns', 'pivot'] },
      });
      s.button(bar, 'Pivot off', () => grid.setPivot(null));
      s.button(bar, 'Pivot on', () => grid.setPivot(config));
      s.button(bar, 'computePivot → log', () => {
        const p = grid.computePivot(config);
        s.log(`computePivot: ${p.columns.length} columns, ${p.rows.length} rows`);
      });
    }),
};
