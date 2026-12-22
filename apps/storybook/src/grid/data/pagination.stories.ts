import type { Meta, StoryObj } from '@storybook/html-vite';
import { fakeServer } from '../../fake-server';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is pagination.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Data/Pagination' };
export default meta;

export const Basic: StoryObj = {
  parameters: params(
    'pagination: true shows pageSize rows at a time, with a page bar under the grid: rows per page, the range, first / previous / next / last and a page box.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(1000),
        getRowId: (r) => r.id,
        pagination: true,
        pageSize: 50,
      });
    }),
};

export const FromCode: StoryObj = {
  name: 'From code',
  parameters: params(
    'setPage and setPageSize move and resize the pages; pageSizes sets the choices in the bar. The log shows pageChanged.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(1000),
        getRowId: (r) => r.id,
        pagination: true,
        pageSize: 25,
        pageSizes: [10, 25, 100],
      });
      s.button(bar, 'First', () => grid.setPage(0));
      s.button(bar, 'Third', () => grid.setPage(2));
      s.button(bar, 'Last', () => grid.setPage(grid.getPageCount() - 1));
      s.button(bar, '10 per page', () => grid.setPageSize(10));
      s.button(bar, '100 per page', () => grid.setPageSize(100));
      grid.on('pageChanged', (e) =>
        s.log(
          `pageChanged page ${e.page + 1} of ${e.pageCount}, ${e.pageSize} rows, ${e.rowCount} in all`,
        ),
      );
    }),
};

export const WithGrouping: StoryObj = {
  name: 'With grouping',
  parameters: params(
    'Pages cut the displayed rows after filter, sort and grouping, group rows included. Grouping, sorting or filtering go back to the first page.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(500),
        getRowId: (r) => r.id,
        groupBy: ['region'],
        groupDefaultExpanded: true,
        pagination: true,
        pageSize: 20,
      });
    }),
};

export const WithDataSource: StoryObj = {
  name: 'With a data source',
  parameters: params(
    'With a dataSource each page loads the blocks it needs. The log shows each request.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        getRowId: (r) => r.id,
        pagination: true,
        pageSize: 50,
        serverBlockSize: 50,
        dataSource: fakeServer(makeOrders(5000), {
          latency: 300,
          onRequest: (p) => s.log(`getRows ${p.startRow}–${p.endRow}`),
        }),
      });
    }),
};
