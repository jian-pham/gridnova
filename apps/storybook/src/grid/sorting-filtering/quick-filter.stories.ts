import type { Meta, StoryObj } from '@storybook/html-vite';
import { argsWith, controlsFor, mergeControls } from '../../docs/controls';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is quick-filter.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Sorting & filtering/Quick filter' };
export default meta;

// the options on this page, as controls described from the core's comments
const tryControls = mergeControls(
  controlsFor('GridState', ['quickFilter'], {
    prefix: 'initialState.',
    category: 'initialState',
    args: { 'initialState.quickFilter': 'an laptop' },
  }),
  controlsFor('ToolbarOptions', ['searchDelay'], { prefix: 'toolbar.', category: 'toolbar' }),
  controlsFor('ColumnDef', ['hidden'], { prefix: 'customer.', category: 'Customer column' }),
);

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Change the start text, the delay of the search box, or hide Customer in Controls: "an" then no longer matches the customer names. The log shows filterChanged.',
    [{ 'customer.hidden': true, 'initialState.quickFilter': '' }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns.map((c) =>
          'field' in c && c.field === 'customer' ? { ...c, ...argsWith(args, 'customer.') } : c,
        ),
        rowData: makeOrders(500),
        getRowId: (r) => r.id,
        toolbar: { items: ['search'], ...argsWith(args, 'toolbar.') },
        initialState: argsWith(args, 'initialState.'),
        statusBar: true,
      });
      grid.on('filterChanged', (e) => s.log(`filterChanged quickFilter="${e.quickFilter}"`));
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'toolbar: ["search"] puts a search box above the grid. Type "north laptop": a row is kept when every word is found in one of its shown cells.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(500),
        getRowId: (r) => r.id,
        toolbar: ['search'],
        statusBar: true,
      });
    }),
};

export const FromCode: StoryObj = {
  name: 'From code',
  parameters: params(
    'Your own search box calls setQuickFilter. The buttons set a text; the log shows filterChanged with the quick filter.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const input = document.createElement('input');
      input.type = 'search';
      input.placeholder = 'Search orders…';
      input.setAttribute('aria-label', 'Search orders');
      bar.appendChild(input);
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(500),
        getRowId: (r) => r.id,
        statusBar: true,
      });
      let timer: ReturnType<typeof setTimeout> | undefined;
      input.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(() => grid.setQuickFilter(input.value), 150);
      });
      s.onCleanup(() => clearTimeout(timer));
      const set = (text: string) => {
        input.value = text;
        grid.setQuickFilter(text);
      };
      s.button(bar, '"south phone"', () => set('south phone'));
      s.button(bar, '"paid"', () => set('paid'));
      s.button(bar, 'Clear', () => set(''));
      grid.on('filterChanged', (e) => s.log(`filterChanged quickFilter="${e.quickFilter}"`));
    }),
};

export const WithColumnFilters: StoryObj = {
  name: 'With column filters',
  parameters: params(
    'The quick filter is applied on top of the column filters: here Region is filtered to North in the filter row, and the search narrows those rows further.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(500),
        getRowId: (r) => r.id,
        toolbar: ['search'],
        filterRow: true,
        statusBar: true,
        initialState: {
          filter: { region: { op: 'in', values: ['North'] } },
          quickFilter: 'laptop',
        },
      });
    }),
};
