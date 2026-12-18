/**
 * The data adapter story end to end, without a browser: each adapter's requests go to the
 * story's pretend server, which reads them as OData, REST or GraphQL. The rows must be the
 * ones the same filter keeps in memory, so a translation the server cannot read, or reads
 * differently, fails here.
 */
import { describe, expect, it } from 'vitest';
import type { DataSourceParams, FilterModel } from 'gridnova';
import { graphqlSource, odataSource, restSource } from 'gridnova/adapters';
import { adapterServer } from '../src/demos/adapter-server';
import { makeOrders, orderColumns, type Row } from '../src/support';

const all = makeOrders(300);

function sources(table: Row[]) {
  const fetch = adapterServer(table, { latency: 0, log: () => {} });
  const shared = {
    columns: orderColumns,
    fields: { date: { type: 'date' as const } },
    fetch,
    quickFilterFields: ['code', 'customer'],
  };
  return {
    odata: odataSource<Row>({ ...shared, url: '/odata/Orders' }),
    rest: restSource<Row>({ ...shared, url: '/api/orders' }),
    graphql: graphqlSource<Row>({
      ...shared,
      url: '/graphql',
      query: 'query { orders }',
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
});
