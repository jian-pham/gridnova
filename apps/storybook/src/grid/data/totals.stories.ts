import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef } from 'gridnova';
import { controlsFor, gridArgs } from '../../docs/controls';
import { makeOrders, makeTree, money, mount, params, type Row } from '../../support';

// The guide is totals.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Data/Totals' };
export default meta;

const columns: ColumnDef<Row>[] = [
  { field: 'region', header: 'Region', width: 110 },
  { field: 'product', header: 'Product', width: 120 },
  { field: 'code', header: 'Order', width: 130 },
  { field: 'qty', header: 'Qty', width: 90, type: 'number', aggregate: 'sum', editable: true },
  {
    field: 'price',
    header: 'Price (avg)',
    width: 120,
    type: 'number',
    numberFormat: money,
    aggregate: 'avg',
  },
];

// the options on this page, as controls described from the core's comments
const tryControls = controlsFor('GridOptions', ['footer', 'groupTotalRow', 'grandTotalRow'], {
  // footer left unset: the footer then follows grandTotalRow, as the option says
  args: { footer: undefined, groupTotalRow: 'bottom', grandTotalRow: 'bottom' },
});

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Change the options in Controls: total rows under each group, a grand total row first or last, or the footer.',
    [{ footer: true, groupTotalRow: 'top', grandTotalRow: 'pinnedBottom' }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        ...gridArgs(args),
        columns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        groupBy: ['region', 'product'],
        groupDefaultExpanded: 1,
      });
    }),
};

export const Basic: StoryObj = {
  name: 'Footer',
  parameters: params(
    'A column with aggregate turns the footer on: it totals every row that passes the filters. Filter or edit a Qty and it follows.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        filterRow: true,
      });
    }),
};

export const GroupTotalRows: StoryObj = {
  name: 'Group total rows',
  parameters: params(
    'groupTotalRow "bottom": each open group gets a "Total …" row under its rows. Close a group and its own row shows the totals again.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        groupBy: ['region', 'product'],
        groupDefaultExpanded: 1,
        groupTotalRow: 'bottom',
      });
    }),
};

export const GrandTotalRow: StoryObj<{ grandTotalRow: 'top' | 'bottom' | 'pinnedBottom' }> = {
  name: 'Grand total row',
  args: { grandTotalRow: 'bottom' },
  argTypes: {
    grandTotalRow: { control: 'inline-radio', options: ['top', 'bottom', 'pinnedBottom'] },
  },
  parameters: params(
    'grandTotalRow puts the totals of every row in a row of its own: first or last in the list (it scrolls with the rows), or pinned at the bottom as the footer.',
    [{ grandTotalRow: 'top' }, { grandTotalRow: 'pinnedBottom' }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        groupBy: ['region'],
        grandTotalRow: args.grandTotalRow,
      });
    }),
};

export const TreeTotals: StoryObj = {
  name: 'Tree totals',
  parameters: params(
    'treeData.aggregateParents: each parent shows the sum of the leaf budgets under it. Edit a leaf and every parent above it follows; parent cells are read-only.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'name', header: 'Team', width: 240, tree: true },
          {
            field: 'budget',
            header: 'Budget',
            width: 140,
            type: 'number',
            aggregate: 'sum',
            numberFormat: { style: 'currency', currency: 'USD', maximumFractionDigits: 0 },
          },
        ],
        rowData: makeTree(),
        getRowId: (r) => r.id,
        editable: true,
        treeData: { defaultExpanded: true, aggregateParents: true },
      });
    }),
};
