import type { Meta, StoryObj } from '@storybook/html-vite';
import { delay, makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is loading-empty.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Rendering/Loading overlay & empty state' };
export default meta;

export const Loading: StoryObj = {
  name: 'Loading overlay',
  parameters: params(
    'The grid starts with loading: true and no rows; a fake fetch fills it after 1.5 s and turns the overlay off. Reload does it again. The header stays usable while it loads.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const abort = new AbortController();
      s.onCleanup(() => abort.abort());
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: [],
        getRowId: (r) => r.id,
        loading: true,
      });
      const load = async () => {
        grid.setLoading(true);
        try {
          await delay(1500, abort.signal);
        } catch {
          return;
        }
        grid.setRowData(makeOrders(200));
        grid.setLoading(false);
      };
      s.button(bar, 'Reload', () => void load());
      void load();
    }),
};

export const LoadingText: StoryObj = {
  name: 'Loading text',
  parameters: params(
    'A string instead of true replaces the default text (localeText.loading). The rows stay under the overlay.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        loading: 'Refreshing prices…',
      });
      s.button(bar, 'Show', () => grid.setLoading('Refreshing prices…'));
      s.button(bar, 'Hide', () => grid.setLoading(false));
      s.button(bar, 'isLoading?', () => s.log(`isLoading ${String(grid.isLoading)}`));
    }),
};

export const EmptyState: StoryObj = {
  name: 'Empty state',
  parameters: params(
    'With no rows the body shows localeText.noRows under a picture of its own from icons.empty. It shows too when a filter leaves no row: add rows, then type "zzz" in the search box.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: [],
        getRowId: (r) => r.id,
        toolbar: ['search'],
        localeText: { noRows: 'No orders yet. Create one to get started.' },
        icons: {
          empty:
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 7h18l-2 13H5L3 7z"/><path d="M8 7V5a4 4 0 0 1 8 0v2"/></svg>',
        },
      });
      s.button(bar, 'Add rows', () => grid.setRowData(makeOrders(20)));
      s.button(bar, 'Clear rows', () => grid.setRowData([]));
    }),
};
