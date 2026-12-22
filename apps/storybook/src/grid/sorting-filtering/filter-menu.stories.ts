import type { Meta, StoryObj } from '@storybook/html-vite';
import { argsWith, controlsFor, gridArgs, mergeControls } from '../../docs/controls';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is filter-menu.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Sorting & filtering/Filter menu' };
export default meta;

/** Orders over three years, so the date tree has more than one year. */
const threeYears = (n: number): Row[] =>
  makeOrders(n).map((r) => ({ ...r, date: `${2024 + (r.id % 3)}${String(r.date).slice(4)}` }));

// the options on this page, as controls described from the core's comments
const tryControls = mergeControls(
  controlsFor('GridOptions', ['filterMenu', 'filterTree']),
  controlsFor('ColumnDef', ['filterMenu'], { prefix: 'customer.', category: 'Customer column' }),
  controlsFor('ColumnDef', ['filterTree'], { prefix: 'date.', category: 'Date column' }),
);

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    "Change the options in Controls: the grid's filterMenu and filterTree, Customer's filterMenu and Date's filterTree. The button opens the Date filter.",
    [{ filterMenu: false }, { filterTree: true, 'date.filterTree': false }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        ...gridArgs(args),
        columns: orderColumns.map((c) =>
          'field' in c && (c.field === 'customer' || c.field === 'date')
            ? { ...c, ...argsWith(args, `${c.field}.`) }
            : c,
        ),
        rowData: threeYears(600),
        getRowId: (r) => r.id,
        statusBar: true,
      });
      s.button(bar, 'Open the Date filter', () => grid.openFilterMenu('date'));
      grid.on('filterChanged', () => s.log(`filter ${JSON.stringify(grid.getFilterModel())}`));
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'Hover a header and click its filter button: sort, up to two conditions joined by And / Or, and a searchable list of values with counts. OK applies, Clear removes the filter.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(500),
        getRowId: (r) => r.id,
        statusBar: true,
      });
    }),
};

export const CombinedFilters: StoryObj = {
  name: 'Combined filters',
  parameters: params(
    'filter: "multi" puts several filters in one popup, joined by and. Customer: text conditions, then the values. Qty: number conditions, text conditions ("starts with 1"), then the values (filterParts).',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns.map((c) => {
          if (!('field' in c)) return c;
          if (c.field === 'customer') return { ...c, filter: 'multi' as const };
          if (c.field === 'qty')
            return {
              ...c,
              filter: 'multi' as const,
              filterParts: ['number' as const, 'text' as const, 'values' as const],
            };
          return c;
        }),
        rowData: makeOrders(500),
        getRowId: (r) => r.id,
        filterRow: true,
        statusBar: true,
      });
      s.button(bar, 'Qty > 10, ticked 12 and 15', () =>
        grid.setColumnFilter('qty', {
          op: 'multi',
          filters: [{ op: 'gt', value: 10 }, null, { op: 'in', values: [12, 15] }],
        }),
      );
      s.button(bar, 'Open the Qty filter', () => grid.openFilterMenu('qty'));
      s.button(bar, 'Clear', () => grid.setFilterModel({}));
      grid.on('filterChanged', () => s.log(`filter ${JSON.stringify(grid.getFilterModel())}`));
    }),
};

export const DateTree: StoryObj = {
  name: 'Date tree',
  parameters: params(
    'filterTree lists a date column\'s values as years → months → days, with tri-state check marks. Open the Date filter; type "march" or "2025" to search. The filter is still an `in` list of dates.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: threeYears(600),
        getRowId: (r) => r.id,
        filterTree: true,
      });
      s.button(bar, 'Open the Date filter', () => grid.openFilterMenu('date'));
      grid.on('filterChanged', () => {
        const values = grid.getFilterModel().date?.values;
        s.log(`date filter: ${values ? `${values.length} days ticked` : 'none'}`);
      });
    }),
};

export const TurnedOff: StoryObj = {
  name: 'Turned off',
  parameters: params(
    'filterMenu: false on a column hides its filter button: Order and Customer have none. filterMenu: false on the grid hides them all; the filter row still works.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns.map((c) =>
          'field' in c && (c.field === 'code' || c.field === 'customer')
            ? { ...c, filterMenu: false }
            : c,
        ),
        rowData: makeOrders(200),
        getRowId: (r) => r.id,
        filterRow: true,
      });
    }),
};
