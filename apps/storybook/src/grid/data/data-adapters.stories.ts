import type { Meta, StoryObj } from '@storybook/html-vite';
import { graphqlSource, odataSource, restSource } from 'gridnova/adapters';
import { adapterServer } from '../../demos/adapter-server';
import { makeOrders, mount, orderColumns, params, withoutFields, type Row } from '../../support';

// The guide is data-adapters.mdx; these are the demos it shows. A pretend server in the page
// (demos/adapter-server.ts) answers the requests; nothing leaves the browser.
const meta: Meta = { title: 'Data Grid/Data/Data adapters' };
export default meta;

const columns = withoutFields(orderColumns, 'vip');

/** What every adapter here shares: the columns, the date field's type and the pretend fetch. */
function shared(log: (line: string) => void, maxQty = 100) {
  return {
    columns,
    // the date column holds days: an Edm.Date on the OData side
    fields: { date: { type: 'date' as const } },
    fetch: adapterServer(makeOrders(2000), { latency: 300, maxQty, log }),
    quickFilterFields: ['code', 'customer'],
    keyFromServer: true,
  };
}

export const Basic: StoryObj = {
  name: 'OData v4',
  parameters: params(
    'odataSource makes the dataSource from the entity set URL. Sort, filter in the filter row or scroll: the log shows the $filter, $orderby, $skip and $top it sends.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const source = odataSource<Row>({ ...shared((l) => s.log(l)), url: '/odata/Orders' });
      s.grid<Row>({
        columns,
        getRowId: (r) => r.id,
        dataSource: source,
        serverBlockSize: 50,
        filterRow: true,
      });
    }),
};

export const Rest: StoryObj = {
  name: 'REST',
  parameters: params(
    'restSource sends a GET with query parameters: offset, limit, sort, a JSON filter tree and search. getFilterValues asks the server for the regions of the filter popup.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const source = restSource<Row>({ ...shared((l) => s.log(l)), url: '/api/orders' });
      const grid = s.grid<Row>({
        columns,
        getRowId: (r) => r.id,
        dataSource: source,
        serverBlockSize: 50,
        filterRow: true,
      });
      source
        .getFilterValues('region')
        .then((values) => {
          s.log(`getFilterValues('region') → ${JSON.stringify(values)}`);
          grid.setColumns(
            columns.map((c) =>
              'field' in c && c.field === 'region' ? { ...c, filterValues: values } : c,
            ),
          );
        })
        .catch((e) => s.log(`getFilterValues failed: ${String(e)}`));
    }),
};

const ORDERS_QUERY = `query Orders($offset: Int, $limit: Int, $sort: [Sort!], $filter: JSON, $search: String, $groupBy: String, $aggregates: [Aggregate!]) {
  orders(offset: $offset, limit: $limit, sort: $sort, filter: $filter, search: $search, groupBy: $groupBy, aggregates: $aggregates) { nodes totalCount }
}`;

export const GraphQL: StoryObj = {
  name: 'GraphQL',
  parameters: params(
    "graphqlSource posts the app's query with the request as variables (offset, limit, sort, filter, search, groupBy, aggregates). Here the rows are grouped by Region on the server.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const source = graphqlSource<Row>({
        ...shared((l) => s.log(l)),
        url: '/graphql',
        query: ORDERS_QUERY,
      });
      s.grid<Row>({
        columns,
        getRowId: (r) => r.id,
        dataSource: source,
        serverBlockSize: 50,
        groupBy: ['region'],
        getChildCount: (g) => g.__count,
      });
    }),
};

export const Saving: StoryObj<{ batch: boolean }> = {
  name: 'Saving through an adapter',
  args: { batch: false },
  parameters: params(
    'source.save is the save handler. Edit cells, add or delete rows, then Save: a Qty above 100 is refused by the server and its message lands on the cell. With batch, OData sends one atomic $batch, so nothing is saved while one row is refused.',
    [{ batch: true }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const source = odataSource<Row>({
        ...shared((l) => s.log(l)),
        url: '/odata/Orders',
        batch: args.batch || undefined,
      });
      let nextNew = -1;
      const grid = s.grid<Row>({
        columns,
        getRowId: (r) => r.id,
        dataSource: source,
        onSave: source.save,
        serverBlockSize: 50,
        editable: true,
        statusColumn: true,
      });
      s.button(bar, 'Save', async () => {
        const r = await grid.save();
        s.log(
          r.ok
            ? `saved ${r.saved} row(s)`
            : `not saved (${r.reason}): ${r.errors.map((e) => `${e.rowId} ${e.colId ?? ''} ${e.message}`).join('; ')}`,
        );
      });
      s.button(bar, 'Add row', () =>
        grid.addRows([
          { id: nextNew--, code: 'SO-NEW', customer: 'New Co.', region: 'North', qty: 1 },
        ]),
      );
      s.button(bar, 'Delete selected', () => grid.deleteRows());
      s.button(bar, 'Revert', () => grid.revertChanges());
    }),
};
