import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef } from 'gridnova';
import {
  describe,
  makeOrders,
  money,
  mount,
  PRODUCTS,
  REGIONS,
  STATUSES,
  type Row,
} from '../support';

const columns: ColumnDef<Row>[] = [
  { field: 'code', header: 'Order', width: 120 },
  { field: 'customer', header: 'Customer', width: 160 },
  { field: 'region', header: 'Region', width: 100, type: 'select', options: REGIONS },
  { field: 'product', header: 'Product', width: 120, type: 'select', options: PRODUCTS },
  { field: 'qty', header: 'Qty', width: 80, type: 'number', aggregate: 'sum' },
  { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
  { field: 'date', header: 'Date', width: 120, type: 'date' },
  { field: 'status', header: 'Status', width: 110, type: 'select', options: STATUSES },
];

const meta: Meta = { title: 'Filtering' };
export default meta;

export const FilterRowAndPopup: StoryObj<{ filterRow: boolean; filterMenu: boolean }> = {
  name: 'Filter row and filter popup',
  args: { filterRow: true, filterMenu: true },
  parameters: describe(
    'Type under a header: numbers and dates take >10, <=5, 10..20, and & / | (e.g. "<3 | >18"); text takes abc, =exact, !not, ^start, end$. The funnel button in a header opens the Excel-style popup with conditions and a value list. Both edit the same filter.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(2000),
        getRowId: (r) => r.id,
        filterRow: args.filterRow,
        filterMenu: args.filterMenu,
        statusBar: true,
      });
      s.button(bar, 'Qty between 5 and 10', () =>
        grid.setFilterModel({ qty: { op: 'between', value: 5, value2: 10 } }),
      );
      s.button(bar, 'Region in North, East', () =>
        grid.setColumnFilter('region', { op: 'in', values: ['North', 'East'] }),
      );
      s.button(bar, 'Open Product popup', () => grid.openFilterMenu('product'));
      s.button(bar, 'Clear filters', () => grid.setFilterModel({}));
      grid.on('filterChanged', () =>
        s.log(`filterChanged ${JSON.stringify(grid.getFilterModel())}`),
      );
    }),
};

export const FilterBuilder: StoryObj = {
  name: 'Filter builder',
  parameters: describe(
    'An advanced filter is a tree of conditions on any columns joined by and / or. "Open builder" shows the dialog (also in the header menu: Filter builder…). The preset button sets: region = North, or (qty > 15 and product starts with "M").',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(1000),
        getRowId: (r) => r.id,
        filterBuilder: true,
        sidePanel: { panels: ['filters'] },
        statusBar: true,
      });
      s.button(bar, 'Open builder', () => grid.openFilterBuilder());
      s.button(bar, 'Preset', () =>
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
      s.button(bar, 'Clear', () => grid.setAdvancedFilter(null));
      grid.on('filterChanged', (e) => s.log(`advancedFilter ${JSON.stringify(e.advancedFilter)}`));
    }),
};

export const CombinedFilters: StoryObj = {
  name: 'Combined filters (multi)',
  parameters: describe(
    'filter: "multi" puts several filters in one popup, joined by and. Customer has text conditions and the value list; Qty can be searched as text ("starts with 1"), as a number (> 10) and ticked. The value list shows what the condition parts leave. The filter row edits the first part and keeps the others.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: columns.map((c) =>
          'field' in c && c.field === 'customer'
            ? { ...c, filter: 'multi' as const }
            : 'field' in c && c.field === 'qty'
              ? { ...c, filter: 'multi' as const, filterParts: ['text', 'number', 'values'] }
              : c,
        ),
        rowData: makeOrders(1000),
        getRowId: (r) => r.id,
        filterRow: true,
        statusBar: true,
      });
      s.button(bar, 'Open Customer popup', () => grid.openFilterMenu('customer'));
      s.button(bar, 'Qty: starts with 1, > 10', () =>
        grid.setColumnFilter('qty', {
          op: 'multi',
          filters: [{ op: 'startsWith', value: '1' }, { op: 'gt', value: 10 }, null],
        }),
      );
      s.button(bar, 'Clear', () => grid.setFilterModel({}));
      grid.on('filterChanged', (e) => s.log(`filter ${JSON.stringify(e.filter)}`));
    }),
};

export const QuickFilter: StoryObj<{ text: string }> = {
  name: 'Quick filter',
  args: { text: 'laptop' },
  parameters: describe(
    'setQuickFilter(text) keeps rows where any cell shows the text. Type in the box, or change "text" in Controls.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const input = document.createElement('input');
      input.type = 'search';
      input.placeholder = 'Search…';
      input.setAttribute('aria-label', 'Quick filter');
      input.value = args.text;
      bar.appendChild(input);
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(5000),
        getRowId: (r) => r.id,
        statusBar: true,
      });
      grid.setQuickFilter(args.text);
      let timer: ReturnType<typeof setTimeout> | undefined;
      input.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(() => grid.setQuickFilter(input.value), 150);
      });
      s.onCleanup(() => clearTimeout(timer));
    }),
};

export const FilteringGroups: StoryObj<{ groupAggFiltering: boolean }> = {
  name: 'Filtering groups (HAVING)',
  args: { groupAggFiltering: true },
  parameters: describe(
    'Grouped by region and product. With groupAggFiltering, typing ">400" under Qty keeps the groups whose total qty is above 400 (the input shows Σ). Turn it off to filter the rows instead.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns,
        rowData: makeOrders(2000),
        getRowId: (r) => r.id,
        groupBy: ['region', 'product'],
        filterRow: true,
        groupAggFiltering: args.groupAggFiltering,
      });
    }),
};
