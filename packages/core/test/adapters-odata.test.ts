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
import { vi as viText } from '../src/locales/vi';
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

// ------------------------------------------------------------------ saves

type SaveRows = Parameters<ReturnType<typeof odataSource<Order>>['save']>[0];
const payload = (rows: Array<Partial<Order> & { _status: 'I' | 'U' | 'D' }>): SaveRows =>
  ({ added: [], changed: [], deleted: [], rows }) as unknown as SaveRows;

describe('odataSource saves', () => {
  it('sends inserts, updates and deletes, with ETags, and writes the answers back', async () => {
    const { fetch, calls } = mockFetch((req) => {
      if (req.method === 'POST')
        return { status: 201, body: { ...(req.body as object), id: 501, '@odata.etag': 'W/"9"' } };
      if (req.method === 'PATCH') return { status: 204 };
      return { status: 204 };
    });
    const source = odataSource<Order>({
      url: '/odata/Orders',
      columns,
      fetch,
      keyFromServer: true,
      readOnlyFields: ['qty'],
    });
    const response = await source.save(
      payload([
        { id: -1, customer: 'New', qty: 1, shipped: new Date(Date.UTC(2026, 0, 2)), _status: 'I' },
        {
          id: 7,
          customer: "O'Neil",
          qty: 2,
          _status: 'U',
          ...({ '@odata.etag': 'W/"3"' } as object),
        },
        { id: 8, customer: 'Gone', _status: 'D' },
      ]),
    );
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'DELETE /odata/Orders(8)',
      'PATCH /odata/Orders(7)',
      'POST /odata/Orders',
    ]);
    const [, patch, post] = calls;
    expect(patch.headers.get('If-Match')).toBe('W/"3"');
    expect(patch.body).toEqual({ id: 7, customer: "O'Neil" });
    expect(post.body).toEqual({ customer: 'New', shipped: '2026-01-02T00:00:00.000Z' });
    expect(post.headers.get('Prefer')).toBe('return=representation');
    expect(response).toEqual({
      updates: [
        {
          rowId: '-1',
          values: {
            customer: 'New',
            shipped: '2026-01-02T00:00:00.000Z',
            id: 501,
            '@odata.etag': 'W/"9"',
          },
        },
      ],
    });
  });

  it('writes keys of every type in the URL, escaped', async () => {
    const { fetch, calls } = mockFetch(() => ({ status: 204 }));
    const source = odataSource<Record<string, unknown>>({
      url: '/o/Lines',
      fetch,
      key: ['order', 'code'],
      fields: { order: { type: 'guid' } },
    });
    await source.save(
      payload([
        { order: '0f8fad5b-d9cb-469f-a165-70867728950e', code: "a'b/c", _status: 'D' } as never,
      ]) as never,
    );
    expect(calls[0].url).toBe(
      "/o/Lines(order=0f8fad5b-d9cb-469f-a165-70867728950e,code='a''b%2Fc')",
    );
  });

  it('puts the server’s errors on the rows and cells they name', async () => {
    const { fetch } = mockFetch((req) =>
      req.url.endsWith('(7)')
        ? {
            status: 400,
            body: {
              error: {
                code: 'validation',
                message: 'Invalid order',
                details: [
                  { target: 'Quantity', message: 'Quantity must be positive' },
                  { target: 'customer', message: 'Unknown customer' },
                ],
              },
            },
          }
        : req.url.endsWith('(8)')
          ? { status: 500, body: 'oops' }
          : { status: 409 },
    );
    const source = odataSource<Order>({
      url: '/o/Orders',
      columns,
      fields: { qty: { name: 'Quantity' } },
      fetch,
    });
    const r = await source.save(
      payload([
        { id: 7, qty: -1, _status: 'U' },
        { id: 8, qty: 1, _status: 'U' },
        { id: 9, qty: 1, _status: 'U' },
      ]),
    );
    expect(r).toEqual({
      errors: [
        { rowId: '7', colId: 'qty', message: 'Quantity must be positive' },
        { rowId: '7', colId: 'customer', message: 'Unknown customer' },
        { rowId: '8', message: 'oops' },
        { rowId: '9', message: 'Could not save the row (409)' },
      ],
    });
  });

  it('says so on the row when the server cannot be reached, in the grid’s language', async () => {
    const { fetch } = mockFetch(() => {
      throw new TypeError('Failed to fetch');
    });
    const source = odataSource<Order>({ url: '/o/Orders', fetch, localeText: viText });
    expect(await source.save(payload([{ id: 1, _status: 'U' }]))).toEqual({
      errors: [{ rowId: '1', message: viText.saveNetworkFailed }],
    });
  });

  it('does not send again what went through when other rows failed', async () => {
    let failQty = true;
    const { fetch, calls } = mockFetch((req) => {
      const body = req.body as Partial<Order> | undefined;
      if (failQty && body?.qty === -1)
        return { status: 400, body: { error: { message: 'bad qty' } } };
      if (req.method === 'POST') return { status: 201, body: { ...body, id: 900 } };
      return { status: 204 };
    });
    const source = odataSource<Order>({ url: '/o/Orders', fetch, keyFromServer: true });
    const rows = [
      { id: -5, customer: 'Fresh', _status: 'I' as const },
      { id: 2, customer: 'Edited', _status: 'U' as const },
      { id: 3, qty: -1, _status: 'U' as const },
    ];
    const first = await source.save(payload(rows));
    expect(first).toEqual({ errors: [{ rowId: '3', message: 'bad qty' }] });
    expect(calls).toHaveLength(3);

    // the grid kept all three; the user fixes row 3 and edits the new row again
    calls.length = 0;
    failQty = false;
    const second = await source.save(
      payload([
        { id: -5, customer: 'Fresh, renamed', _status: 'I' },
        { id: 2, customer: 'Edited', _status: 'U' },
        { id: 3, qty: 1, _status: 'U' },
      ]),
    );
    // row 2 is not sent again; the new row is updated under the key the server gave it
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'PATCH /o/Orders(900)',
      'PATCH /o/Orders(3)',
    ]);
    expect(calls[0].body).toEqual({ customer: 'Fresh, renamed', id: 900 });
    expect(second).toEqual({ updates: [{ rowId: '-5', values: { customer: 'Fresh', id: 900 } }] });

    // all saved: nothing is remembered any more
    calls.length = 0;
    await source.save(payload([{ id: 2, customer: 'Edited', _status: 'U' }]));
    expect(calls).toHaveLength(1);
  });

  it('sends one JSON $batch as a change set and maps its answers to the rows', async () => {
    const { fetch, calls } = mockFetch(() => ({
      body: {
        responses: [
          { id: '1', status: 204 },
          { id: '2', status: 400, body: { error: { target: 'qty', message: 'Too many' } } },
          { id: '3', status: 424 },
        ],
      },
    }));
    const source = odataSource<Order>({
      url: 'https://h.test/odata/Orders',
      columns,
      fetch,
      batch: true,
    });
    const r = await source.save(
      payload([
        { id: -1, customer: 'N', _status: 'I' },
        { id: 2, qty: 99, _status: 'U' },
        { id: 3, _status: 'D' },
      ]),
    );
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://h.test/odata/$batch');
    expect(calls[0].body).toEqual({
      requests: [
        { id: '1', method: 'DELETE', url: 'Orders(3)', headers: {}, atomicityGroup: 'changes' },
        {
          id: '2',
          method: 'PATCH',
          url: 'Orders(2)',
          headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
          body: { id: 2, qty: 99 },
          atomicityGroup: 'changes',
        },
        {
          id: '3',
          method: 'POST',
          url: 'Orders',
          headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
          body: { id: -1, customer: 'N' },
          atomicityGroup: 'changes',
        },
      ],
    });
    // the 424 (not run because of the 400) gets no message of its own
    expect(r).toEqual({ errors: [{ rowId: '2', colId: 'qty', message: 'Too many' }] });
  });

  it('marks every row when the batch as a whole is refused', async () => {
    const { fetch } = mockFetch(() => ({ status: 400, body: { error: { message: 'Bad batch' } } }));
    const source = odataSource<Order>({ url: '/o/Orders', fetch, batch: 'json' });
    expect(
      await source.save(
        payload([
          { id: 1, _status: 'U' },
          { id: 2, _status: 'D' },
        ]),
      ),
    ).toEqual({
      errors: [
        { rowId: '1', message: 'Bad batch' },
        { rowId: '2', message: 'Bad batch' },
      ],
    });
  });

  it('sends a multipart $batch and reads its answer', async () => {
    const answer = [
      '--batchresponse_1',
      'Content-Type: multipart/mixed; boundary=changesetresponse_1',
      '',
      '--changesetresponse_1',
      'Content-Type: application/http',
      'Content-Transfer-Encoding: binary',
      'Content-ID: 1',
      '',
      'HTTP/1.1 204 No Content',
      '',
      '',
      '--changesetresponse_1',
      'Content-Type: application/http',
      'Content-Transfer-Encoding: binary',
      'Content-ID: 2',
      '',
      'HTTP/1.1 201 Created',
      'Content-Type: application/json',
      '',
      '{"id":77,"customer":"N"}',
      '--changesetresponse_1--',
      '--batchresponse_1--',
      '',
    ].join('\r\n');
    const { fetch, calls } = mockFetch(() => ({
      body: answer,
      headers: { 'Content-Type': 'multipart/mixed; boundary=batchresponse_1' },
    }));
    const source = odataSource<Order>({ url: '/svc/Orders', fetch, batch: 'multipart' });
    const r = await source.save(
      payload([
        { id: -1, customer: 'N', _status: 'I' },
        { id: 4, customer: 'E', _status: 'U' },
      ]),
    );
    expect(r).toEqual({ updates: [{ rowId: '-1', values: { id: 77, customer: 'N' } }] });
    const sent = calls[0];
    expect(sent.url).toBe('/svc/$batch');
    const type = sent.headers.get('Content-Type')!;
    const boundary = /boundary=(\S+)/.exec(type)![1];
    expect(
      sent.text.startsWith(`--${boundary}\r\nContent-Type: multipart/mixed; boundary=changeset_`),
    ).toBe(true);
    expect(sent.text).toContain('Content-ID: 1\r\n\r\nPATCH Orders(4) HTTP/1.1\r\n');
    expect(sent.text).toContain('Content-ID: 2\r\n\r\nPOST Orders HTTP/1.1\r\n');
    expect(sent.text).toContain('{"id":-1,"customer":"N"}');
    expect(sent.text.trimEnd().endsWith(`--${boundary}--`)).toBe(true);
  });

  it('marks every row of a failed multipart change set that answered once', async () => {
    const answer = [
      '--b',
      'Content-Type: application/http',
      '',
      'HTTP/1.1 400 Bad Request',
      'Content-Type: application/json',
      '',
      '{"error":{"message":"Rejected"}}',
      '--b--',
    ].join('\r\n');
    const { fetch } = mockFetch(() => ({
      body: answer,
      headers: { 'Content-Type': 'multipart/mixed; boundary=b' },
    }));
    const source = odataSource<Order>({ url: '/svc/Orders', fetch, batch: 'multipart' });
    const r = await source.save(
      payload([
        { id: 1, _status: 'U' },
        { id: 2, _status: 'U' },
      ]),
    );
    expect(r).toEqual({
      errors: [
        { rowId: '1', message: 'Rejected' },
        { rowId: '2', message: 'Rejected' },
      ],
    });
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

  it('loads, filters and saves through the adapter, with server errors on the rows', async () => {
    const table: Order[] = Array.from({ length: 30 }, (_, i) => ({
      id: i + 1,
      customer: `C${i + 1}`,
      qty: i,
      shipped: null,
      region: i % 2 ? 'North' : 'South',
      paid: false,
    }));
    const { fetch, calls } = mockFetch((req) => {
      if (req.method === 'PATCH')
        return {
          status: 400,
          body: { error: { message: 'x', details: [{ target: 'qty', message: 'Too big' }] } },
        };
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
      onSave: source.save,
      editable: true,
      serverBlockSize: 50,
    });
    await loadAll();
    expect(grid.getDisplayedRowCount()).toBe(30);
    grid.setColumnFilter('qty', { op: 'gt', value: 25 });
    await loadAll();
    expect(queryOf(calls.at(-1)!.url).$filter).toBe('qty gt 25');
    expect(grid.getDisplayedRowCount()).toBe(4);

    grid.setValue(27, 'qty', 1000);
    const result = await grid.save();
    expect(result).toMatchObject({
      ok: false,
      reason: 'server',
      errors: [{ rowId: '27', colId: 'qty', message: 'Too big' }],
    });
    expect(calls.at(-1)!.url).toBe('/odata/Orders(27)');
    expect(grid.getChanges().changed).toHaveLength(1);
  });
});
