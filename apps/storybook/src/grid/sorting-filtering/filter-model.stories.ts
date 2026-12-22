import type { Meta, StoryObj } from '@storybook/html-vite';
import type { FilterModel } from 'gridnova';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is filter-model.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Sorting & filtering/Filter model' };
export default meta;

export const Basic: StoryObj = {
  parameters: params(
    'setFilterModel replaces every column filter at once; {} clears them. The log shows filterChanged with getFilterModel().',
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
      s.button(bar, 'North and East, qty 5–10', () =>
        grid.setFilterModel({
          region: { op: 'in', values: ['North', 'East'] },
          qty: { op: 'between', value: 5, value2: 10 },
        }),
      );
      s.button(bar, 'Price < 100 or > 1900', () =>
        grid.setFilterModel({
          price: {
            op: 'or',
            conditions: [
              { op: 'lt', value: 100 },
              { op: 'gt', value: 1900 },
            ],
          },
        }),
      );
      s.button(bar, 'Clear', () => grid.setFilterModel({}));
      grid.on('filterChanged', () =>
        s.log(`filterChanged ${JSON.stringify(grid.getFilterModel())}`),
      );
    }),
};

export const OneColumn: StoryObj = {
  name: 'One column',
  parameters: params(
    'setColumnFilter changes one column and keeps the others; null clears it. Try the buttons in any order.',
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
      s.button(bar, 'Customer starts with "an"', () =>
        grid.setColumnFilter('customer', { op: 'startsWith', value: 'an' }),
      );
      s.button(bar, 'Status not cancelled', () =>
        grid.setColumnFilter('status', { op: 'notEquals', value: 'Cancelled' }),
      );
      s.button(bar, 'VIP only', () => grid.setColumnFilter('vip', { op: 'in', values: [true] }));
      s.button(bar, 'Clear customer', () => grid.setColumnFilter('customer', null));
      grid.on('filterChanged', () => s.log(`filter ${JSON.stringify(grid.getFilterModel())}`));
    }),
};

export const SaveRestore: StoryObj = {
  name: 'Save and restore',
  parameters: params(
    'Filter with the filter row or the filter menu, click Save, change the filters, then Restore: getFilterModel gives plain JSON that setFilterModel takes back.',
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
      let saved: FilterModel = {};
      s.button(bar, 'Save', () => {
        saved = grid.getFilterModel();
        s.log(`saved ${JSON.stringify(saved)}`);
      });
      s.button(bar, 'Restore', () => grid.setFilterModel(saved));
      s.button(bar, 'Clear', () => grid.setFilterModel({}));
    }),
};

export const BeforeFilter: StoryObj = {
  name: 'Change or refuse a filter',
  parameters: params(
    'beforeFilter is cancelable and editable: filters on Customer are refused with e.cancel(), and from the first filter change on, cancelled orders are hidden by adding a Status filter to e.filter.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(500),
        getRowId: (r) => r.id,
        filterRow: true,
        statusBar: true,
      });
      grid.on('beforeFilter', (e) => {
        if (e.filter.customer) {
          e.cancel();
          s.log('beforeFilter: filtering by customer refused');
          return;
        }
        e.filter = { ...e.filter, status: { op: 'notEquals', value: 'Cancelled' } };
      });
    }),
};
