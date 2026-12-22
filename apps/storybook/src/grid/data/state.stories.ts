import type { Meta, StoryObj } from '@storybook/html-vite';
import type { GridState } from 'gridnova';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is state.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Data/Saving the state' };
export default meta;

export const Basic: StoryObj = {
  parameters: params(
    'Sort, filter, resize, move or group, then "Save layout" keeps getState(); change things again and "Restore layout" applies it back with setState.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        filterRow: true,
        groupPanel: true,
      });
      let saved: GridState = grid.getState();
      s.button(bar, 'Save layout', () => {
        saved = grid.getState();
        s.log(`saved ${JSON.stringify(saved).slice(0, 240)}…`);
      });
      s.button(bar, 'Restore layout', () => grid.setState(saved));
    }),
};

const STORAGE_KEY = 'gridnova-storybook-state-demo';

export const PersistState: StoryObj = {
  name: 'Kept in localStorage',
  parameters: params(
    'persistState keeps the layout in localStorage: sort, filter or resize, then reload the page and it comes back. "Forget" removes the key; the next time the grid is created it starts fresh.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        filterRow: true,
        persistState: STORAGE_KEY,
      });
      s.button(bar, 'Show what is stored', () =>
        s.log(localStorage.getItem(STORAGE_KEY) ?? '(nothing yet)'),
      );
      s.button(bar, 'Forget', () => localStorage.removeItem(STORAGE_KEY));
    }),
};

export const InitialState: StoryObj = {
  name: 'Initial state',
  parameters: params(
    'initialState starts the grid sorted by Qty, filtered to the North region, grouped by Product, with Customer hidden and Order pinned left.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(500),
        getRowId: (r) => r.id,
        initialState: {
          sort: [{ colId: 'qty', dir: 'desc' }],
          filter: { region: { op: 'equals', value: 'North' } },
          groupBy: ['product'],
          columns: [
            { colId: 'code', pinned: 'left' },
            { colId: 'customer', hidden: true },
          ],
        },
      });
    }),
};

export const StateChanged: StoryObj = {
  name: 'Saving it yourself',
  parameters: params(
    'stateChanged fires 300 ms after the last change to what getState returns: the place to send the layout to a server. Here only the columns and the sort are kept (getState with parts).',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
      });
      grid.on('stateChanged', () =>
        s.log(`stateChanged ${JSON.stringify(grid.getState(['columns', 'sort'])).slice(0, 240)}`),
      );
    }),
};
