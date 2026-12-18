/**
 * The data adapter story end to end, without a browser: each adapter's requests go to the
 * story's pretend server, which reads them as OData, REST or GraphQL. The rows must be the
 * ones the same filter keeps in memory, so a translation the server cannot read, or reads
 * differently, fails here.
 */
import { describe, expect, it } from 'vitest';
import type { DataSourceParams, FilterModel, SavePayload, SaveResponse } from 'gridnova';
import { graphqlSource, odataSource, restSource } from 'gridnova/adapters';
import { adapterServer } from '../src/demos/adapter-server';
import { makeOrders, orderColumns, type Row } from '../src/support';

const all = makeOrders(300);

function sources(table: Row[]) {
  const fetch = adapterServer(table, { latency: 0, maxQty: 100, log: () => {} });
  const shared = {
    columns: orderColumns,
    fields: { date: { type: 'date' as const } },
    fetch,
    quickFilterFields: ['code', 'customer'],
    keyFromServer: true,
  };
  return {
    odata: odataSource<Row>({ ...shared, url: '/odata/Orders' }),
    odataBatch: odataSource<Row>({ ...shared, url: '/odata/Orders', batch: true }),
    rest: restSource<Row>({ ...shared, url: '/api/orders' }),
    graphql: graphqlSource<Row>({
      ...shared,
      url: '/graphql',
      query: 'query { orders }',
      mutations: {
        insert: 'mutation { addOrder }',
        update: 'mutation { updateOrder }',
        delete: 'mutation { deleteOrder }',
      },
    }),
  };
}

const request = (over: Partial<DataSourceParams>): DataSourceParams => ({
  startRow: 0,
  endRow: 1000,
  sort: [],
  filter: {},
  quickFilter: '',
  groupBy: [],
  groupKeys: [],
  signal: new AbortController().signal,
  ...over,
});

const cases: Array<[string, Partial<DataSourceParams>, (r: Row) => boolean]> = [
  ['qty > 15', { filter: { qty: { op: 'gt', value: 15 } } }, (r) => r.qty > 15],
  [
    'customer contains "co." (any case)',
    { filter: { customer: { op: 'contains', value: 'CO.' } } },
    (r) => r.customer.toLowerCase().includes('co.'),
  ],
  [
    'region North or South, qty between 3 and 5',
    {
      filter: {
        region: { op: 'in', values: ['North', 'South'] },
        qty: { op: 'between', value: 3, value2: 5 },
      } as FilterModel,
    },
    (r) => ['North', 'South'].includes(r.region) && r.qty >= 3 && r.qty <= 5,
  ],
  [
    'a date day and after',
    { filter: { date: { op: 'gte', value: '2026-06-01' } } },
    (r) => r.date >= '2026-06-01',
  ],
  [
    'the filter builder: product Phone, or qty < 3 and code ends with 7',
    {
      advancedFilter: {
        op: 'or',
        conditions: [
          { colId: 'product', op: 'equals', value: 'phone' },
          {
            op: 'and',
            conditions: [
              { colId: 'qty', op: 'lt', value: 3 },
              { colId: 'code', op: 'endsWith', value: '7' },
            ],
          },
        ],
      },
    },
    (r) => r.product === 'Phone' || (r.qty < 3 && r.code.endsWith('7')),
  ],
  [
    "a quote in a value: customer starts with An'",
    { filter: { customer: { op: 'startsWith', value: "An'" } } },
    () => false,
  ],
  ['the quick filter', { quickFilter: 'binh' }, (r) => r.customer.toLowerCase().includes('binh')],
];

describe.each(['odata', 'rest', 'graphql'] as const)('%s through the story server', (kind) => {
  it.each(cases)('%s', async (_name, over, keep) => {
    const source = sources(all.map((r) => ({ ...r })))[kind];
    const result = await source.getRows(request({ ...over, sort: [{ colId: 'id', dir: 'asc' }] }));
    const expected = all.filter(keep);
    expect(result.rows.map((r) => r.id)).toEqual(expected.map((r) => r.id));
    expect(result.rowCount).toBe(expected.length);
  });

  it('pages, sorts and groups', async () => {
    const source = sources(all.map((r) => ({ ...r })))[kind];
    const page = await source.getRows(
      request({
        startRow: 10,
        endRow: 20,
        sort: [
          { colId: 'qty', dir: 'desc' },
          { colId: 'id', dir: 'asc' },
        ],
      }),
    );
    const sorted = [...all].sort((a, b) => b.qty - a.qty || a.id - b.id);
    expect(page.rows.map((r) => r.id)).toEqual(sorted.slice(10, 20).map((r) => r.id));
    const groups = await source.getRows(
      request({ groupBy: ['region'], sort: [{ colId: 'region', dir: 'asc' }] }),
    );
    const north = all.filter((r) => r.region === 'North');
    expect(groups.rows.find((g) => g.region === 'North')).toEqual({
      region: 'North',
      qty: north.reduce((t, r) => t + r.qty, 0),
      __count: north.length,
    });
    const inGroup = await source.getRows(request({ groupBy: ['region'], groupKeys: ['North'] }));
    expect(inGroup.rowCount).toBe(north.length);
  });

  it('saves, and puts the server’s refusal on the cell', async () => {
    const table = all.slice(0, 5).map((r) => ({ ...r }));
    const source = sources(table)[kind];
    const refused = String(table[1].id); // the table changes as it saves
    const payload = (rows: Row[]) =>
      ({ added: [], changed: [], deleted: [], rows }) as unknown as SavePayload<Row>;
    const r = await source.save(
      payload([
        { ...table[0], qty: 7, _status: 'U' },
        { ...table[1], qty: 500, _status: 'U' },
        { ...table[2], _status: 'D' },
        { id: -1, code: 'SO-NEW', customer: 'New', qty: 2, _status: 'I' },
      ]),
    );
    expect(r).toEqual({
      errors: [
        {
          rowId: refused,
          colId: 'qty',
          message: 'Qty must be at most 100 (the server says)',
        },
      ],
    });
    expect(table.find((x) => x.id === all[0].id)?.qty).toBe(7);
    expect(table.some((x) => x.id === all[2].id)).toBe(false);
    expect(table[0]).toMatchObject({ code: 'SO-NEW', id: 6 });
    // fixed: only that row goes again, and the new row's server id comes back
    const again = await source.save(
      payload([
        { ...all[0], qty: 7, _status: 'U' },
        { ...all[1], qty: 50, _status: 'U' },
        { ...all[2], _status: 'D' },
        { id: -1, code: 'SO-NEW', customer: 'New', qty: 2, _status: 'I' },
      ]),
    );
    expect((again as SaveResponse<Row>).updates).toContainEqual({
      rowId: '-1',
      values: { id: 6, code: 'SO-NEW', customer: 'New', qty: 2 },
    });
    expect(table.find((x) => x.id === all[1].id)?.qty).toBe(50);
    expect(table.filter((x) => x.code === 'SO-NEW')).toHaveLength(1);
  });
});

describe('an OData $batch through the story server', () => {
  it('is all or nothing', async () => {
    const table = all.slice(0, 3).map((r) => ({ ...r }));
    const { odataBatch } = sources(table);
    const payload = {
      added: [],
      changed: [],
      deleted: [],
      rows: [
        { ...table[0], qty: 9, _status: 'U' },
        { ...table[1], qty: 900, _status: 'U' },
      ],
    } as unknown as SavePayload<Row>;
    const r = await odataBatch.save(payload);
    expect((r as SaveResponse<Row>).errors).toEqual([
      {
        rowId: String(table[1].id),
        colId: 'qty',
        message: 'Qty must be at most 100 (the server says)',
      },
    ]);
    expect(table[0].qty).toBe(all[0].qty);
  });
});
