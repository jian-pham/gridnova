import type { Meta, StoryObj } from '@storybook/html-vite';
import { controlsFor, gridArgs } from '../../docs/controls';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is filter-row.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Sorting & filtering/Filter row' };
export default meta;

// the options on this page, as controls described from the core's comments
const tryControls = controlsFor('GridOptions', ['filterRow', 'filterMenu'], {
  args: { filterRow: true },
});

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Turn the filter row and the filter menu on and off in Controls. Type ">10" under Qty or "^an" under Customer; the log shows the filter model.',
    [{ filterRow: false, filterMenu: false }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        ...gridArgs(args),
        columns: orderColumns,
        rowData: makeOrders(500),
        getRowId: (r) => r.id,
        statusBar: true,
      });
      grid.on('filterChanged', () => s.log(`filter ${JSON.stringify(grid.getFilterModel())}`));
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'filterRow puts an input under each header. Try ">10" under Qty, "^La" under Product, "10..20 | >1500" under Price.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(500),
        getRowId: (r) => r.id,
        filterRow: true,
        statusBar: true,
      });
    }),
};

export const Syntax: StoryObj = {
  name: 'Filter syntax',
  parameters: params(
    'Type into the filter row: "5..10" or "<3 | >18" under Qty, "^an" or "ltd$" under Customer. The log shows the condition the grid read from the text (getFilterModel).',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(500),
        getRowId: (r) => r.id,
        filterRow: true,
        statusBar: true,
      });
      s.button(bar, 'Clear filters', () => grid.setFilterModel({}));
      grid.on('filterChanged', () => s.log(`filter ${JSON.stringify(grid.getFilterModel())}`));
    }),
};

export const InputKinds: StoryObj = {
  name: 'Input kinds',
  parameters: params(
    'The column type picks the input: Region, Status and VIP get a list, Date a box with a calendar, Qty and Price expressions. Product is a select column searched as text (filter: "text"); Order has no filter (filter: false).',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns.map((c) => {
          if (!('field' in c)) return c;
          if (c.field === 'code') return { ...c, filter: false as const };
          if (c.field === 'product') return { ...c, filter: 'text' as const };
          return c;
        }),
        rowData: makeOrders(500),
        getRowId: (r) => r.id,
        filterRow: true,
      });
    }),
};
