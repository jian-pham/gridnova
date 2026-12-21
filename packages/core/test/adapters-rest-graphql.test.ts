import { describe, expect, it } from 'vitest';
import type { ColumnDef, SavePayload } from '../src';
import { AdapterError, graphqlSource, restSource } from '../src/adapters';
import { mockFetch, request } from './helpers/mockFetch';

interface Order {
  id: number;
  customer: string;
  qty: number;
  region: string;
}

const columns: ColumnDef<Order>[] = [
  { field: 'customer' },
  { field: 'qty', type: 'number', aggregate: 'sum' },
  { field: 'region', type: 'select' },
];

const payload = (rows: Array<Partial<Order> & { _status: 'I' | 'U' | 'D' }>) =>
  ({ added: [], changed: [], deleted: [], rows }) as unknown as SavePayload<Order>;

const params = (url: string) => Object.fromEntries(new URL(url, 'http://x.test').searchParams);

describe('restSource reads', () => {
  it('sends paging, sort, the filter tree and search as query parameters', async () => {
    const { fetch, calls } = mockFetch(() => ({
      body: [{ id: 1, customer: 'Acme', qty: 2, region: 'North' }],
      headers: { 'X-Total-Count': '41' },
    }));
    const source = restSource<Order>({ url: '/api/orders/', columns, fetch });
    const r = await source.getRows(
      request({
        startRow: 50,
        endRow: 100,
        sort: [
          { colId: 'qty', dir: 'desc' },
          { colId: 'customer', dir: 'asc' },
        ],
        filter: { qty: { op: 'between', value: 1, value2: 5 } },
        quickFilter: 'ac',
      }),
    );
    expect(r).toEqual({
      rows: [{ id: 1, customer: 'Acme', qty: 2, region: 'North' }],
      rowCount: 41,
    });
    expect(calls[0].url.startsWith('/api/orders?')).toBe(true);
    const q = params(calls[0].url);
    expect(q).toEqual({
      offset: '50',
      limit: '50',
      sort: '-qty,customer',
      filter: JSON.stringify({
        and: [
          { field: 'qty', op: 'ge', type: 'number', value: 1 },
          { field: 'qty', op: 'le', type: 'number', value: 5 },
        ],
      }),
      search: 'ac',
    });
  });

  it('renames or drops parameters, pages by number, and lets the app change the query', async () => {
    const { fetch, calls } = mockFetch(() => ({ body: { items: [], total: 0 } }));
    const source = restSource<Order>({
      url: '/api/orders',
      columns,
      fetch,
      paging: 'page',
      params: { page: 'p', pageSize: 'size', filter: false, sort: 'order' },
      query: (q, parts) => ({
        ...q,
        ...(parts.filter && 'field' in parts.filter
          ? { [`${parts.filter.field}_${parts.filter.op}`]: String(parts.filter.value) }
          : {}),
      }),
    });
    expect(
      await source.getRows(
        request({
          startRow: 100,
          endRow: 150,
          sort: [{ colId: 'qty', dir: 'asc' }],
          filter: { qty: { op: 'gt', value: 3 } },
        }),
      ),
    ).toEqual({ rows: [], rowCount: 0 });
    expect(params(calls[0].url)).toEqual({ p: '3', size: '50', order: 'qty', qty_gt: '3' });
  });

  it('asks a group level with groupBy and the totals, the open groups in the filter', async () => {
    const { fetch, calls } = mockFetch(() => ({
      body: { rows: [{ Product: 'Pens', qty: 4 }], count: 1, totals: { qty: 4 } },
    }));
    const source = restSource<Order>({
      url: '/api/orders',
      columns,
      fields: { product: { name: 'Product' } },
      fetch,
    });
    const r = await source.getRows(
      request({ groupBy: ['region', 'product'], groupKeys: ['North'] }),
    );
    expect(r).toEqual({ rows: [{ product: 'Pens', qty: 4 }], rowCount: 1, totals: { qty: 4 } });
    expect(params(calls[0].url)).toEqual({
      offset: '0',
      limit: '100',
      filter: JSON.stringify({ field: 'region', op: 'eq', type: 'string', value: 'North' }),
      groupBy: 'Product',
      aggregates: 'qty:sum',
    });
  });

  it('posts the request as JSON when asked, with the grid’s signal', async () => {
    const { fetch, calls } = mockFetch(() => ({ body: { data: [] } }));
    const source = restSource<Order>({ url: '/api/orders/search', columns, fetch, method: 'POST' });
    const signal = new AbortController().signal;
    await source.getRows(request({ parentId: 'p1', endRow: 10, signal }));
    expect(calls[0].method).toBe('POST');
    expect(calls[0].signal).toBe(signal);
    expect(calls[0].body).toEqual({
      offset: 0,
      limit: 10,
      page: 1,
      pageSize: 10,
      sort: [],
      filter: null,
      search: null,
      groupBy: null,
      aggregates: null,
      parentId: 'p1',
      pivot: null,
    });
  });

  it('takes a request and a parser from the app', async () => {
    const { fetch, calls } = mockFetch(() => ({ body: { hits: { list: [{ id: 3 }], n: 9 } } }));
    const source = restSource<Order>({
      url: '/unused',
      fetch,
      request: (parts) => ({
        url: `/api/v2/orders?from=${parts.offset}`,
        init: { headers: { 'X-Q': '1' } },
      }),
      parse: (body: { hits: { list: Order[]; n: number } }) => ({
        rows: body.hits.list,
        rowCount: body.hits.n,
      }),
    });
    expect(await source.getRows(request())).toEqual({ rows: [{ id: 3 }], rowCount: 9 });
    expect(calls[0].url).toBe('/api/v2/orders?from=0');
    expect(calls[0].headers.get('X-Q')).toBe('1');
  });

  it('fails a read on an error status, and with no rows in the answer', async () => {
    const bad = mockFetch(() => ({ status: 502, body: 'Bad gateway' }));
    const err = await restSource<Order>({ url: '/api/o', fetch: bad.fetch })
      .getRows(request())
      .catch((e) => e);
    expect(err).toBeInstanceOf(AdapterError);
    expect(err.status).toBe(502);
    const odd = mockFetch(() => ({ body: { nothing: true } }));
    await expect(
      restSource<Order>({ url: '/api/o', fetch: odd.fetch }).getRows(request()),
    ).rejects.toThrow(/no rows/);
  });

  it('lists distinct values', async () => {
    const { fetch, calls } = mockFetch(() => ({ body: ['North', 'South'] }));
    const source = restSource<Order>({ url: '/api/orders', fetch });
    expect(await source.getFilterValues('region')).toEqual(['North', 'South']);
    expect(calls[0].url).toBe('/api/orders?distinct=region');
  });
});

describe('restSource saves', () => {
  it('sends POST, PATCH and DELETE per row and writes back what the server answers', async () => {
    const { fetch, calls } = mockFetch((req) =>
      req.method === 'POST'
        ? { status: 201, body: { id: 70, customer: 'New', createdBy: 'server' } }
        : { status: 204 },
    );
    const source = restSource<Order>({ url: '/api/orders', columns, fetch, keyFromServer: true });
    const r = await source.save(
      payload([
        { id: -1, customer: 'New', _status: 'I' },
        { id: 5, qty: 3, _status: 'U' },
        { id: 6, _status: 'D' },
      ]),
    );
    expect(calls.map((c) => `${c.method} ${c.url} ${c.text}`)).toEqual([
      'DELETE /api/orders/6 ',
      'PATCH /api/orders/5 {"id":5,"qty":3}',
      'POST /api/orders {"customer":"New"}',
    ]);
    // fields the row does not have (createdBy) are not written into it
    expect(r).toEqual({ updates: [{ rowId: '-1', values: { id: 70, customer: 'New' } }] });
  });

  it('maps validation problem details and error lists to cells', async () => {
    const { fetch } = mockFetch((req) =>
      req.url.endsWith('/5')
        ? {
            status: 422,
            body: {
              title: 'One or more validation errors occurred.',
              errors: { Qty: ['Must be positive', 'Must be whole'], '': ['Row is locked'] },
            },
          }
        : { status: 400, body: { errors: [{ field: 'customer', message: 'Unknown' }] } },
    );
    const source = restSource<Order>({ url: '/api/orders', columns, fetch, updateMethod: 'PUT' });
    expect(
      await source.save(
        payload([
          { id: 5, qty: -1, _status: 'U' },
          { id: 6, customer: '?', _status: 'U' },
        ]),
      ),
    ).toEqual({
      errors: [
        { rowId: '5', colId: 'qty', message: 'Must be positive' },
        { rowId: '5', colId: 'qty', message: 'Must be whole' },
        { rowId: '5', message: 'Row is locked' },
        { rowId: '6', colId: 'customer', message: 'Unknown' },
      ],
    });
  });

  it('takes the app’s save requests and refuses a kind turned off', async () => {
    const { fetch, calls } = mockFetch(() => ({ status: 200, body: { ok: true } }));
    const source = restSource<Order>({
      url: '/api/orders',
      fetch,
      saveRequests: {
        update: {
          method: 'POST',
          url: (op) => `/api/orders/${op.rowId}/revise`,
          body: (op) => ({ changes: op.body }),
        },
        delete: false,
      },
    });
    const r = await source.save(
      payload([
        { id: 1, qty: 2, _status: 'U' },
        { id: 2, _status: 'D' },
      ]),
    );
    expect(calls.map((c) => `${c.method} ${c.url} ${c.text}`)).toEqual([
      'POST /api/orders/1/revise {"changes":{"id":1,"qty":2}}',
    ]);
    expect(r).toEqual({
      errors: [{ rowId: '2', message: 'Could not save the row (405 Method Not Allowed)' }],
    });
  });
});

describe('graphqlSource', () => {
  const query = 'query Orders($offset: Int, $limit: Int) { orders { nodes { id } totalCount } }';

  it('sends the request as variables and reads nodes and totalCount', async () => {
    const { fetch, calls } = mockFetch(() => ({
      body: { data: { orders: { nodes: [{ id: 1, customer: 'A' }], totalCount: 12 } } },
    }));
    const source = graphqlSource<Order>({ url: '/graphql', query, columns, fetch });
    const r = await source.getRows(
      request({
        startRow: 0,
        endRow: 20,
        sort: [{ colId: 'qty', dir: 'desc' }],
        filter: { region: { op: 'in', values: ['North', ''] } },
      }),
    );
    expect(r).toEqual({ rows: [{ id: 1, customer: 'A' }], rowCount: 12 });
    expect(calls[0].method).toBe('POST');
    expect(calls[0].body).toEqual({
      query,
      variables: {
        offset: 0,
        limit: 20,
        sort: [{ field: 'qty', dir: 'DESC' }],
        filter: {
          or: [
            { field: 'region', op: 'in', type: 'string', values: ['North'] },
            { field: 'region', op: 'blank', type: 'string' },
          ],
        },
        search: null,
        groupBy: null,
        aggregates: null,
        parentId: null,
        pivot: null,
      },
    });
  });

  it('maps variables and reads rows by path, edges included', async () => {
    const { fetch, calls } = mockFetch(() => ({
      body: { data: { shop: { orders: { edges: [{ node: { id: 4 } }] }, n: 1 } } },
    }));
    const source = graphqlSource<Order>({
      url: '/graphql',
      query: 'query($where: W) { … }',
      fetch,
      variables: (v) => ({ where: v.filter, first: v.limit }),
      countPath: 'shop.n',
      parse: undefined,
      rowsPath: undefined,
    });
    // edges come from the first field's `edges` only when the rows are its own; here they are deeper
    await expect(source.getRows(request())).rejects.toThrow(/no rows/);
    const byPath = graphqlSource<Order>({
      url: '/graphql',
      query: 'q',
      fetch,
      rowsPath: 'shop.orders.edges',
      countPath: 'shop.n',
      variables: (v) => ({ first: v.limit }),
    });
    expect(await byPath.getRows(request({ endRow: 5 }))).toEqual({
      rows: [{ node: { id: 4 } }],
      rowCount: 1,
    });
    expect((calls.at(-1)!.body as { variables: unknown }).variables).toEqual({ first: 5 });
    const edges = mockFetch(() => ({
      body: { data: { orders: { edges: [{ node: { id: 9 } }], totalCount: 1 } } },
    }));
    expect(
      await graphqlSource<Order>({ url: '/g', query: 'q', fetch: edges.fetch }).getRows(request()),
    ).toEqual({ rows: [{ id: 9 }], rowCount: 1 });
  });

  it('fails a read whose answer has errors', async () => {
    const { fetch } = mockFetch(() => ({
      body: { errors: [{ message: 'Cannot query field "x"' }], data: null },
    }));
    await expect(
      graphqlSource<Order>({ url: '/g', query: 'q', fetch }).getRows(request()),
    ).rejects.toThrow('Cannot query field "x"');
  });

  it('saves with one mutation per row, errors on the fields they name', async () => {
    const { fetch, calls } = mockFetch((req) => {
      const { variables } = req.body as { variables: { key?: number; input?: Partial<Order> } };
      if (variables.input?.qty === -1)
        return {
          body: {
            data: null,
            errors: [{ message: 'Qty must be positive', extensions: { field: 'input.qty' } }],
          },
        };
      if (variables.input && variables.key === undefined)
        return { body: { data: { addOrder: { id: 99, customer: variables.input.customer } } } };
      return { body: { data: { removeOrder: true } } };
    });
    const source = graphqlSource<Order>({
      url: '/g',
      query: 'q',
      columns,
      fetch,
      mutations: {
        insert: 'mutation($input: OrderIn!) { addOrder(input: $input) { id customer } }',
        update:
          'mutation($key: ID!, $input: OrderIn!) { setOrder(id: $key, input: $input) { id } }',
        delete: 'mutation($key: ID!) { removeOrder(id: $key) }',
      },
    });
    const r = await source.save(
      payload([
        { id: -1, customer: 'N', _status: 'I' },
        { id: 3, qty: -1, _status: 'U' },
        { id: 4, _status: 'D' },
      ]),
    );
    expect(calls.map((c) => (c.body as { variables: unknown }).variables)).toEqual([
      { key: 4 },
      { key: 3, input: { id: 3, qty: -1 } },
      { input: { id: -1, customer: 'N' } },
    ]);
    expect(r).toEqual({
      errors: [{ rowId: '3', colId: 'qty', message: 'Qty must be positive' }],
    });
  });

  it('needs a mutation for each kind of change it saves, and a query for values', async () => {
    const { fetch } = mockFetch(() => ({ body: { data: {} } }));
    const source = graphqlSource<Order>({ url: '/g', query: 'q', fetch });
    await expect(source.save(payload([{ id: 1, _status: 'U' }]))).rejects.toThrow(
      /mutations.update/,
    );
    await expect(source.getFilterValues('region')).rejects.toThrow(/valuesQuery/);
    const values = mockFetch(() => ({ body: { data: { regions: [{ value: 'N' }, 'S'] } } }));
    expect(
      await graphqlSource<Order>({
        url: '/g',
        query: 'q',
        valuesQuery: 'query($field: String!) { regions: distinct(field: $field) { value } }',
        fetch: values.fetch,
      }).getFilterValues('region'),
    ).toEqual(['N', 'S']);
    expect((values.calls[0].body as { variables: unknown }).variables).toEqual({ field: 'region' });
  });
});
