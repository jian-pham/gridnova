import type { Meta, StoryObj } from '@storybook/html-vite';
import { controlsFor, gridArgs } from '../../docs/controls';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is filter-builder.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Sorting & filtering/Filter builder' };
export default meta;

// the options on this page, as controls described from the core's comments
const tryControls = controlsFor('GridOptions', ['filterBuilder', 'toolbar'], {
  args: { filterBuilder: true, toolbar: true },
});

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'filterBuilder adds "Filter builder…" to the header menu (right-click a header); the toolbar\'s Filters button opens the builder too. The grid starts with Status is Paid and Price at least 1000.',
    [{ filterBuilder: false, toolbar: false }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        ...gridArgs(args),
        columns: orderColumns,
        rowData: makeOrders(500),
        getRowId: (r) => r.id,
        statusBar: true,
        initialState: {
          advancedFilter: {
            op: 'and',
            conditions: [
              { colId: 'status', op: 'equals', value: 'Paid' },
              { colId: 'price', op: 'gte', value: 1000 },
            ],
          },
        },
      });
      grid.on('filterChanged', (e) =>
        s.log(`filterChanged advancedFilter=${JSON.stringify(e.advancedFilter)}`),
      );
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'filterBuilder adds "Filter builder…" to the header menu. Or click the button: add conditions on any columns, nest groups, switch between Match all (and) and Match any (or).',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(500),
        getRowId: (r) => r.id,
        filterBuilder: true,
        statusBar: true,
      });
      s.button(bar, 'Filter builder…', () => grid.openFilterBuilder());
    }),
};

export const FromCode: StoryObj = {
  name: 'From code',
  parameters: params(
    'setAdvancedFilter sets a filter across columns: Region is North, or (Qty > 15 and Product starts with M). getAdvancedFilter reads it back; the log shows filterChanged.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(500),
        getRowId: (r) => r.id,
        filterBuilder: true,
        statusBar: true,
      });
      s.button(bar, 'North, or qty > 15 and product ^M', () =>
        grid.setAdvancedFilter({
          op: 'or',
          conditions: [
            { colId: 'region', op: 'equals', value: 'North' },
            {
              op: 'and',
              conditions: [
                { colId: 'qty', op: 'gt', value: 15 },
                { colId: 'product', op: 'startsWith', value: 'M' },
              ],
            },
          ],
        }),
      );
      s.button(bar, 'Edit in the builder…', () => grid.openFilterBuilder());
      s.button(bar, 'Clear', () => grid.setAdvancedFilter(null));
      grid.on('filterChanged', (e) =>
        s.log(`filterChanged advancedFilter=${JSON.stringify(e.advancedFilter)}`),
      );
    }),
};

export const InToolbar: StoryObj = {
  name: 'In the toolbar',
  parameters: params(
    "The toolbar's Filters button opens the builder and is marked while a filter across columns is set.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(500),
        getRowId: (r) => r.id,
        toolbar: ['search', 'spacer', 'filterBuilder'],
        initialState: {
          advancedFilter: {
            op: 'and',
            conditions: [
              { colId: 'status', op: 'equals', value: 'paid' },
              { colId: 'price', op: 'gte', value: 1000 },
            ],
          },
        },
      });
    }),
};
