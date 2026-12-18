import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type ColumnDef, type Grid } from '../src';
import {
  AdapterError,
  odataFilter,
  odataLiteral,
  odataName,
  odataQuery,
  odataSource,
  requestFilter,
  type ODataSourceOptions,
} from '../src/adapters';
import { Fields } from '../src/adapters/fields';
import { mockFetch, queryOf, request } from './helpers/mockFetch';

interface Order {
  id: number;
  customer: string;
  qty: number;
  shipped: Date | string | null;
  region: string;
  paid: boolean;
}

const columns: ColumnDef<Order>[] = [
  { field: 'customer' },
  { field: 'qty', type: 'number', aggregate: 'sum' },
  { field: 'shipped', type: 'date' },
  { field: 'region', type: 'select', options: ['North', 'South'] },
  { field: 'paid', type: 'boolean' },
];

/** `$filter` of the column filter `cond` on `colId`. */
function filterOf(
  colId: string,
  cond: object,
  options: Partial<ODataSourceOptions<Order>> = {},
): string {
  const fields = new Fields({ columns, ...options });
  const { node } = requestFilter(
    { filter: { [colId]: cond as never }, quickFilter: '' },
    fields,
    options,
  );
  return node ? odataFilter(node, options) : '';
}

const iso = (y: number, m: number, d: number) => new Date(y, m - 1, d).toISOString();

describe('OData literals and names', () => {
  it('quotes text with its quotes doubled, so a value cannot leave its literal', () => {
    expect(odataLiteral("O'Brien")).toBe("'O''Brien'");
    expect(odataLiteral("x') or (1 eq 1")).toBe("'x'') or (1 eq 1'");
    expect(odataLiteral(null)).toBe('null');
  });

  it('checks numbers, booleans, dates and GUIDs, and throws on anything else', () => {
    expect(odataLiteral(12.5, 'number')).toBe('12.5');
    expect(odataLiteral('7', 'number')).toBe('7');
    expect(() => odataLiteral('7 or 1 eq 1', 'number')).toThrow(AdapterError);
    expect(() => odataLiteral(Number.NaN, 'number')).toThrow(AdapterError);
    expect(odataLiteral(true, 'boolean')).toBe('true');
    expect(() => odataLiteral('true', 'boolean')).toThrow(AdapterError);
    expect(odataLiteral(new Date(2026, 2, 5), 'date')).toBe('2026-03-05');
    expect(odataLiteral('2026-03-05', 'date')).toBe('2026-03-05');
    expect(odataLiteral(new Date(Date.UTC(2026, 2, 5, 10)), 'datetime')).toBe(
      '2026-03-05T10:00:00.000Z',
    );
    expect(() => odataLiteral('yesterday', 'datetime')).toThrow(AdapterError);
    const guid = '0f8fad5b-d9cb-469f-a165-70867728950e';
    expect(odataLiteral(guid, 'guid')).toBe(guid);
    expect(() => odataLiteral(`${guid}) or (true`, 'guid')).toThrow(AdapterError);
  });

  it('takes property paths only', () => {
    expect(odataName('customer.name')).toBe('customer/name');
    expect(odataName('Größe')).toBe('Größe');
    expect(() => odataName('qty) or (true')).toThrow(AdapterError);
    expect(() => odataName('a b')).toThrow(AdapterError);
  });
});

describe('OData $filter from the grid filters', () => {
  it('writes text conditions ignoring case, as the grid tests them', () => {
    expect(filterOf('customer', { op: 'contains', value: 'AcMe' })).toBe(
      "contains(tolower(customer),'acme')",
    );
    expect(filterOf('customer', { op: 'notContains', value: 'x' })).toBe(
      "not contains(tolower(customer),'x')",
    );
    expect(filterOf('customer', { op: 'startsWith', value: "O'B" })).toBe(
      "startswith(tolower(customer),'o''b')",
    );
    expect(filterOf('customer', { op: 'endsWith', value: 'Ltd' })).toBe(
      "endswith(tolower(customer),'ltd')",
    );
    expect(filterOf('customer', { op: 'equals', value: 'Acme' })).toBe(
      "tolower(customer) eq 'acme'",
    );
    expect(filterOf('customer', { op: 'notEquals', value: 'Acme' })).toBe(
      "tolower(customer) ne 'acme'",
    );
    expect(filterOf('customer', { op: 'blank' })).toBe("customer eq null or customer eq ''");
    expect(filterOf('customer', { op: 'notBlank' })).toBe("customer ne null and customer ne ''");
  });

  it('writes number conditions, between and nested and / or', () => {
    expect(filterOf('qty', { op: 'gt', value: '3' })).toBe('qty gt 3');
    expect(filterOf('qty', { op: 'gte', value: 3 })).toBe('qty ge 3');
    expect(filterOf('qty', { op: 'lt', value: 3 })).toBe('qty lt 3');
    expect(filterOf('qty', { op: 'lte', value: 3 })).toBe('qty le 3');
    expect(filterOf('qty', { op: 'equals', value: 3 })).toBe('qty eq 3');
    expect(filterOf('qty', { op: 'notEquals', value: 3 })).toBe('qty ne 3');
    expect(filterOf('qty', { op: 'between', value: 1, value2: 5 })).toBe('qty ge 1 and qty le 5');
    expect(filterOf('qty', { op: 'blank' })).toBe('qty eq null');
    expect(
      filterOf('qty', {
        op: 'or',
        conditions: [
          { op: 'lt', value: 0 },
          {
            op: 'and',
            conditions: [
              { op: 'gt', value: 10 },
              { op: 'lt', value: 20 },
            ],
          },
        ],
      }),
    ).toBe('qty lt 0 or (qty gt 10 and qty lt 20)');
    // a number filter typed as text that is no number matches nothing, as in the grid
    expect(filterOf('qty', { op: 'gt', value: 'abc' })).toBe('false');
  });

  it('tests a day of a date column as the span of that local day', () => {
    const day = [iso(2026, 3, 5), iso(2026, 3, 6)];
    expect(filterOf('shipped', { op: 'equals', value: '2026-03-05' })).toBe(
      `shipped ge ${day[0]} and shipped lt ${day[1]}`,
    );
    expect(filterOf('shipped', { op: 'notEquals', value: new Date(2026, 2, 5, 15) })).toBe(
      `shipped lt ${day[0]} or shipped ge ${day[1]} or shipped eq null`,
    );
    expect(filterOf('shipped', { op: 'gt', value: '2026-03-05' })).toBe(`shipped gt ${day[0]}`);
    // an Edm.Date property compares days
    expect(
      filterOf(
        'shipped',
        { op: 'equals', value: '2026-03-05' },
        { fields: { shipped: { type: 'date' } } },
      ),
    ).toBe('shipped eq 2026-03-05');
  });

  it('writes value lists with their blanks, and `in` when asked', () => {
    expect(filterOf('region', { op: 'in', values: ['North', 'South'] })).toBe(
      "region eq 'North' or region eq 'South'",
    );
    expect(filterOf('region', { op: 'in', values: ['North', null] })).toBe(
      "region eq 'North' or (region eq null or region eq '')",
    );
    expect(filterOf('region', { op: 'in', values: ['North', "S'th"] }, { useIn: true })).toBe(
      "region in ('North','S''th')",
    );
    expect(filterOf('region', { op: 'in', values: [] })).toBe('false');
    expect(filterOf('qty', { op: 'in', values: [1, '2'] })).toBe('qty eq 1 or qty eq 2');
    expect(filterOf('paid', { op: 'in', values: [true] })).toBe('paid eq true');
    expect(filterOf('paid', { op: 'equals', value: 'false' })).toBe('paid eq false');
  });

  it('reads the parts of a combined filter with their own kinds', () => {
    const cols: ColumnDef<Order>[] = [
      { field: 'qty', type: 'number', filter: 'multi', filterParts: ['text', 'number', 'values'] },
    ];
    const fields = new Fields({ columns: cols });
    const { node } = requestFilter(
      {
        filter: {
          qty: {
            op: 'multi',
            filters: [
              { op: 'startsWith', value: '12' },
              { op: 'gt', value: 100 },
              { op: 'in', values: [120, 125] },
            ],
          },
        },
        quickFilter: '',
      },
      fields,
    );
    expect(odataFilter(node!)).toBe(
      "startswith(tolower(cast(qty,Edm.String)),'12') and qty gt 100 and (qty eq 120 or qty eq 125)",
    );
    // the default parts of a number column: number conditions, then values
    expect(
      filterOf('qty', {
        op: 'multi',
        filters: [
          { op: 'lt', value: 4 },
          { op: 'in', values: [9] },
        ],
      }),
    ).toBe('qty lt 4 and qty eq 9');
  });

  it('joins the column filters, the filter builder and the quick filter fields', () => {
    const fields = new Fields({ columns });
    const { node, search } = requestFilter(
      {
        filter: { qty: { op: 'gt', value: 3 } },
        advancedFilter: {
          op: 'or',
          conditions: [
            { colId: 'region', op: 'equals', value: 'North' },
            {
              op: 'and',
              conditions: [
                { colId: 'customer', op: 'startsWith', value: 'c' },
                { colId: 'paid', op: 'in', values: [false] },
              ],
            },
          ],
        },
        quickFilter: ' acme ',
      },
      fields,
      { quickFilterFields: ['customer', 'qty'] },
    );
    expect(search).toBeUndefined();
    expect(odataFilter(node!)).toBe(
      "qty gt 3 and (tolower(region) eq 'north' or (startswith(tolower(customer),'c') and paid eq false))" +
        " and (contains(tolower(customer),'acme') or contains(tolower(cast(qty,Edm.String)),'acme'))",
    );
  });
});

describe('OData query options', () => {
  const opts: ODataSourceOptions<Order> = { url: '/odata/Orders', columns };

  it('sends sort, paging, the count, $search and the app options', () => {
    const { query } = odataQuery(
      request({
        startRow: 200,
        endRow: 300,
        sort: [
          { colId: 'qty', dir: 'desc' },
          { colId: 'customer', dir: 'asc' },
        ],
        filter: { qty: { op: 'gt', value: 3 } },
        quickFilter: 'a "b"',
      }),
      { ...opts, select: ['customer', 'qty'], expand: 'Lines', query: { 'sap-client': '100' } },
    );
    expect(queryOf(`?${query}`)).toEqual({
      $filter: 'qty gt 3',
      $search: '"a \\"b\\""',
      $select: 'customer,qty',
      $expand: 'Lines',
      $orderby: 'qty desc,customer asc',
      $skip: '200',
      $top: '100',
      $count: 'true',
      'sap-client': '100',
    });
    // values are encoded: & and = in a filter value do not split the query
    const amp = odataQuery(
      request({ filter: { customer: { op: 'equals', value: 'a&$top=1' } } }),
      opts,
    ).query;
    expect(amp).toContain('%26%24top%3D1');
    expect(queryOf(`?${amp}`).$top).toBe('100');
  });

  it('asks a group level with $apply: the open groups filtered, totals and counts per group', () => {
    const { query } = odataQuery(
      request({
        groupBy: ['region', 'customer'],
        groupKeys: ['North'],
        sort: [
          { colId: 'qty', dir: 'desc' },
          { colId: 'shipped', dir: 'asc' }, // not a group or total column: left out
        ],
        filter: { paid: { op: 'in', values: [true] } },
      }),
      opts,
    );
    expect(queryOf(`?${query}`)).toEqual({
      $apply:
        "filter(paid eq true and region eq 'North')/groupby((customer),aggregate(qty with sum as qty,$count as __count))",
      $orderby: 'qty desc',
      $skip: '0',
      $top: '100',
      $count: 'true',
    });
    // a blank group key is a blank test
    const blank = odataQuery(request({ groupBy: ['region', 'customer'], groupKeys: [null] }), opts);
    expect(queryOf(`?${blank.query}`).$apply).toContain("filter(region eq null or region eq '')");
  });

  it('filters a tree level on its parent field, and refuses what OData cannot answer', () => {
    const tree = {
      ...opts,
      fields: { parentId: { type: 'number' as const } },
      parentField: 'parentId',
    };
    expect(queryOf(`?${odataQuery(request({ parentId: '7' }), tree).query}`).$filter).toBe(
      'parentId eq 7',
    );
    expect(queryOf(`?${odataQuery(request(), tree).query}`).$filter).toBe('parentId eq null');
    expect(() => odataQuery(request({ parentId: '7' }), opts)).toThrow(/parentField/);
    expect(() =>
      odataQuery(request({ pivot: { rows: [], columns: [], values: [], rowTotals: false } }), opts),
    ).toThrow(/pivot/);
  });
});

describe('odataSource reads', () => {
  it('reads rows, the count and the totals, renaming server fields and dropping annotations', async () => {
    const { fetch, calls } = mockFetch((req) => {
      if (queryOf(req.url).$apply) return { body: { value: [{ qty: 42 }] } };
      return {
        body: {
          '@odata.context': '$metadata#Orders',
          '@odata.count': 2,
          value: [
            {
              '@odata.etag': 'W/"1"',
              id: 1,
              CustomerName: 'Acme',
              qty: 3,
              'qty@odata.type': '#Int32',
            },
            { '@odata.etag': 'W/"2"', id: 2, CustomerName: 'Bolt', qty: 5 },
          ],
        },
      };
    });
    const source = odataSource<Order>({
      url: 'https://example.test/odata/Orders/',
      columns,
      fields: { customer: { name: 'CustomerName' } },
      fetch,
      totals: true,
      headers: async () => ({ Authorization: 'Bearer t' }),
    });
    const signal = new AbortController().signal;
    const result = await source.getRows(
      request({ sort: [{ colId: 'customer', dir: 'asc' }], signal }),
    );
    expect(result).toEqual({
      rows: [
        { '@odata.etag': 'W/"1"', id: 1, customer: 'Acme', qty: 3 },
        { '@odata.etag': 'W/"2"', id: 2, customer: 'Bolt', qty: 5 },
      ],
      rowCount: 2,
      totals: { qty: 42 },
    });
    expect(calls).toHaveLength(2);
    const [rows, totals] = calls;
    expect(rows.url.startsWith('https://example.test/odata/Orders?')).toBe(true);
    expect(queryOf(rows.url).$orderby).toBe('CustomerName asc');
    expect(rows.headers.get('Authorization')).toBe('Bearer t');
    expect(rows.headers.get('Accept')).toBe('application/json');
    expect(rows.signal).toBe(signal);
    expect(queryOf(totals.url).$apply).toBe('aggregate(qty with sum as qty)');
  });

  it('reads group rows under the column ids', async () => {
    const { fetch } = mockFetch(() => ({
      body: { value: [{ region: 'North', qty: 9, __count: 4 }], '@odata.count': 1 },
    }));
    const source = odataSource<Order>({ url: '/odata/Orders', columns, fetch, count: true });
    const r = await source.getRows(request({ groupBy: ['region'] }));
    expect(r).toEqual({ rows: [{ region: 'North', qty: 9, __count: 4 }], rowCount: 1 });
  });

  it('throws the server message on an error answer', async () => {
    const { fetch } = mockFetch(() => ({
      status: 400,
      body: { error: { code: 'x', message: "Could not find a property named 'qtyy'" } },
    }));
    const source = odataSource<Order>({ url: '/odata/Orders', columns, fetch });
    const error = await source.getRows(request()).catch((e) => e);
    expect(error).toBeInstanceOf(AdapterError);
    expect(error.status).toBe(400);
    expect(error.message).toBe("Could not find a property named 'qtyy'");
  });

  it('tries a read again after a 503 or a network error when `retry` says so', async () => {
    let n = 0;
    const { fetch, calls } = mockFetch(() => {
      n++;
      if (n === 1) return { status: 503 };
      if (n === 2) throw new TypeError('Failed to fetch');
      return { body: { value: [] } };
    });
    const source = odataSource<Order>({ url: '/o/Orders', fetch, retry: { count: 2, delay: 1 } });
    await expect(source.getRows(request())).resolves.toEqual({ rows: [] });
    expect(calls).toHaveLength(3);

    // no retry by default; a 400 is never tried again
    const once = mockFetch(() => ({ status: 503 }));
    await expect(
      odataSource<Order>({ url: '/o/Orders', fetch: once.fetch }).getRows(request()),
    ).rejects.toThrow('503');
    expect(once.calls).toHaveLength(1);
    const bad = mockFetch(() => ({ status: 400 }));
    await expect(
      odataSource<Order>({ url: '/o/Orders', fetch: bad.fetch, retry: 3 }).getRows(request()),
    ).rejects.toThrow('400');
    expect(bad.calls).toHaveLength(1);
  });

  it('stops waiting to try again when the grid aborts the request', async () => {
    const { fetch, calls } = mockFetch(() => ({ status: 503 }));
    const source = odataSource<Order>({ url: '/o/Orders', fetch, retry: { count: 5, delay: 50 } });
    const control = new AbortController();
    const pending = source.getRows(request({ signal: control.signal }));
    await new Promise((r) => setTimeout(r, 5));
    control.abort();
    await expect(pending).rejects.toBeDefined();
    expect(calls).toHaveLength(1);
  });

  it('lists a column’s distinct values for its filterValues', async () => {
    const { fetch, calls } = mockFetch(() => ({
      body: { value: [{ Region: 'North' }, { Region: 'South' }, { Region: null }] },
    }));
    const source = odataSource<Order>({
      url: '/o/Orders',
      fetch,
      fields: { region: { name: 'Region' } },
    });
    expect(await source.getFilterValues('region')).toEqual(['North', 'South', null]);
    expect(queryOf(calls[0].url)).toEqual({ $apply: 'groupby((Region))', $orderby: 'Region' });
  });
});

// ------------------------------------------------------------------ in a grid

describe('odataSource in a grid', () => {
  let host: HTMLElement;
  let grid: Grid<Order>;
  afterEach(() => {
    grid?.destroy();
    host?.remove();
  });
  const loadAll = async () => {
    for (let i = 0; i < 40; i++) await new Promise((r) => setTimeout(r, 0));
  };

  it('loads and filters through the adapter', async () => {
    const table: Order[] = Array.from({ length: 30 }, (_, i) => ({
      id: i + 1,
      customer: `C${i + 1}`,
      qty: i,
      shipped: null,
      region: i % 2 ? 'North' : 'South',
      paid: false,
    }));
    const { fetch, calls } = mockFetch((req) => {
      const q = queryOf(req.url);
      const rows = q.$filter === 'qty gt 25' ? table.filter((r) => r.qty > 25) : table;
      const skip = Number(q.$skip);
      return {
        body: { '@odata.count': rows.length, value: rows.slice(skip, skip + Number(q.$top)) },
      };
    });
    const source = odataSource<Order>({ url: '/odata/Orders', columns, fetch });
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid<Order>(host, {
      columns,
      getRowId: (r) => r.id,
      dataSource: source,
      serverBlockSize: 50,
    });
    await loadAll();
    expect(grid.getDisplayedRowCount()).toBe(30);
    grid.setColumnFilter('qty', { op: 'gt', value: 25 });
    await loadAll();
    expect(queryOf(calls.at(-1)!.url).$filter).toBe('qty gt 25');
    expect(grid.getDisplayedRowCount()).toBe(4);
  });
});
