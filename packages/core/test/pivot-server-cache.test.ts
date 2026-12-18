import { afterEach, describe, expect, it } from 'vitest';
import {
  PivotCache,
  aggregates,
  createGrid,
  serverPivot,
  type DataSourceParams,
  type Grid,
  type PivotDrillDownParams,
} from '../src';

interface Sale {
  id: number;
  region: string;
  date: Date;
  amount: number;
}

// mid-month dates: the same month in every time zone the tests switch to
const d = (y: number, m: number, day: number) => new Date(y, m - 1, day, 12);
const sales = (): Sale[] => [
  { id: 1, region: 'North', date: d(2025, 1, 15), amount: 100 },
  { id: 2, region: 'North', date: d(2025, 2, 14), amount: 50 },
  { id: 3, region: 'North', date: d(2025, 4, 16), amount: 30 },
  { id: 4, region: 'South', date: d(2025, 1, 20), amount: 200 },
  { id: 5, region: 'South', date: d(2026, 7, 12), amount: 20 },
];

const hosts: HTMLElement[] = [];
const grids: Grid<Sale>[] = [];
const TZ = process.env.TZ;

afterEach(() => {
  grids.splice(0).forEach((g) => g.destroy());
  hosts.splice(0).forEach((h) => h.remove());
  document.querySelectorAll('dialog').forEach((x) => x.remove());
  if (TZ === undefined) delete process.env.TZ;
  else process.env.TZ = TZ;
});

const settle = async () => {
  for (let i = 0; i < 300; i++) await Promise.resolve();
};

/** Base params of a pivot request, as the grid sends them. */
function request(extra: Partial<DataSourceParams> = {}): DataSourceParams {
  return {
    startRow: 0,
    endRow: 100,
    sort: [],
    filter: {},
    quickFilter: '',
    groupBy: [],
    groupKeys: [],
    signal: new AbortController().signal,
    pivot: {
      rows: ['region'],
      columns: ['date:month'],
      values: [{ field: 'amount', aggregate: 'sum' }],
      rowTotals: true,
    },
    ...extra,
  };
}

/** A registry whose `sum` counts how often a pivot is built. */
function counting() {
  const calls = { n: 0 };
  const registry = {
    ...aggregates,
    sum: (values: unknown[], rows: unknown[]) => {
      calls.n++;
      return (aggregates.sum as any)(values, rows);
    },
  };
  return { calls, registry };
}

describe('serverPivot cache', () => {
  it('builds the pivot once for the blocks, sorts and groups of one query', () => {
    const rows = sales();
    const { calls, registry } = counting();
    const cache = new PivotCache();
    const first = serverPivot(rows, request({ endRow: 1 }), registry, { cache });
    const built = calls.n;
    expect(built).toBeGreaterThan(0);
    const second = serverPivot(rows, request({ startRow: 1, endRow: 2 }), registry, { cache });
    const sorted = serverPivot(
      rows,
      request({ sort: [{ colId: 'region', dir: 'desc' }] }),
      registry,
      { cache },
    );
    expect(calls.n).toBe(built);
    expect(cache.size).toBe(1);
    expect(first.rows.map((r) => r.region)).toEqual(['North']);
    expect(second.rows.map((r) => r.region)).toEqual(['South']);
    expect(sorted.rows.map((r) => r.region)).toEqual(['South', 'North']);
    // the same answer as without a cache
    expect(serverPivot(rows, request(), registry)).toEqual(
      serverPivot(rows, request(), registry, { cache }),
    );
  });

  it('keys by the pivot and the filters, and drops the least recently used', () => {
    const rows = sales();
    const { calls, registry } = counting();
    const cache = new PivotCache({ size: 2 });
    const a = request();
    const b = request({ filter: { region: { op: 'equals', value: 'North' } } });
    const c = request({ quickFilter: 'south' });
    serverPivot(rows, a, registry, { cache });
    serverPivot(rows, b, registry, { cache });
    expect(cache.size).toBe(2);
    let n = calls.n;
    serverPivot(rows, a, registry, { cache }); // a is now the most recent
    expect(calls.n).toBe(n);
    serverPivot(rows, c, registry, { cache }); // drops b
    expect(cache.size).toBe(2);
    n = calls.n;
    serverPivot(rows, a, registry, { cache });
    expect(calls.n).toBe(n);
    serverPivot(rows, b, registry, { cache });
    expect(calls.n).toBeGreaterThan(n);
    // key order in the request does not matter
    n = calls.n;
    const p = a.pivot!;
    serverPivot(
      rows,
      {
        ...a,
        pivot: { rowTotals: p.rowTotals, values: p.values, columns: p.columns, rows: p.rows },
      },
      registry,
      { cache },
    );
    expect(calls.n).toBe(n);
  });

  it('builds again for a new version or after clear()', () => {
    const rows = sales();
    const cache = new PivotCache();
    const total = (version?: number) =>
      serverPivot(rows, request(), undefined, { cache, version }).totals!['pivot:0:*'];
    expect(total(1)).toBe(400);
    rows.push({ id: 6, region: 'North', date: d(2025, 1, 10), amount: 5 });
    // the rows are not watched: the same version answers from the cache
    expect(total(1)).toBe(400);
    expect(total(2)).toBe(405);
    rows.push({ id: 7, region: 'North', date: d(2025, 1, 10), amount: 1 });
    expect(total()).toBe(405);
    cache.clear();
    expect(cache.size).toBe(0);
    expect(total()).toBe(406);
  });
});

describe('date keys over JSON', () => {
  /** A data source whose server runs in another time zone and answers through JSON. */
  function server(rows: Sale[], serverZone: string, clientZone: string) {
    const asked: DataSourceParams[] = [];
    const cache = new PivotCache();
    const getRows = (p: DataSourceParams) => {
      asked.push(p);
      const wire = JSON.parse(JSON.stringify({ ...p, signal: undefined }));
      process.env.TZ = serverZone;
      try {
        return JSON.parse(JSON.stringify(serverPivot(rows, wire, undefined, { cache })));
      } finally {
        process.env.TZ = clientZone;
      }
    };
    return { asked, source: { pivotSupport: { drillDown: true }, getRows } };
  }

  function make(source: any, extra: Record<string, unknown> = {}): Grid<Sale> {
    const host = document.createElement('div');
    document.body.appendChild(host);
    hosts.push(host);
    const grid = createGrid<Sale>(host, {
      columns: [
        { field: 'region', header: 'Region' },
        { field: 'date', header: 'Date', type: 'date' },
        { field: 'amount', header: 'Amount', type: 'number' },
      ],
      getRowId: (r) => r.id,
      groupDefaultExpanded: true,
      dataSource: source,
      ...extra,
    });
    grids.push(grid);
    return grid;
  }

  it('sends the days of interval keys and shows them as dates in another time zone', async () => {
    process.env.TZ = 'America/Los_Angeles';
    const rows = sales();
    const { source } = server(rows, 'Asia/Ho_Chi_Minh', 'America/Los_Angeles');
    // what goes over the wire
    const answer = JSON.parse(
      JSON.stringify(
        serverPivot(
          rows,
          request({
            pivot: {
              rows: ['date:quarter'],
              columns: ['date:month'],
              values: [{ field: 'amount', aggregate: 'sum' }],
              rowTotals: true,
            },
          }),
        ),
      ),
    );
    expect(answer.pivotKeys[0]).toEqual(['2025-01-01']);
    expect(answer.rows[0]['date:quarter']).toBe('2025-01-01');
    expect(Object.keys(answer.rows[0])).toContain('pivot:0:2025-01-01');

    const grid = make(source);
    await settle();
    grid.setPivot({ rows: ['date:quarter'], columns: ['date:month'], values: ['amount'] });
    await settle();
    const host = hosts[0];
    const headers = [...host.querySelectorAll('.gn-header-cell')].map((e) => e.textContent);
    expect(headers).toContain('Jan 2025');
    expect(headers).toContain('Jul 2026');
    expect(headers.some((h) => h?.includes('Dec 2024'))).toBe(false);
    const core = (grid as any).core;
    const first = core.display.rows[0];
    expect(first.data['date:quarter']).toBeInstanceOf(Date);
    expect(first.data['date:quarter'].getFullYear()).toBe(2025);
    expect(first.data['date:quarter'].getMonth()).toBe(0);
    const cells = [...host.querySelectorAll('.gn-cell')].map((e) => e.textContent);
    expect(cells).toContain('Q1 2025');
    expect(cells).toContain('Q3 2026');
    // the value under Jan 2025 of Q1 2025
    expect(core.columns.find('pivot:0:2025-01-01').getValue(first.data)).toBe(300);
  });

  it('sends a date group key and a drill-down key back as the text that came', async () => {
    process.env.TZ = 'America/Los_Angeles';
    const rows = sales();
    const { source, asked } = server(rows, 'Asia/Ho_Chi_Minh', 'America/Los_Angeles');
    let drilled: PivotDrillDownParams<Sale> | null = null;
    const grid = make(source, { pivotDrillDown: (p: PivotDrillDownParams<Sale>) => (drilled = p) });
    await settle();
    grid.setPivot({ rows: ['date:year', 'region'], columns: [], values: ['amount'] });
    await settle();
    const opened = asked.filter((p) => p.pivot && p.groupKeys.length === 1);
    expect(opened.map((p) => p.groupKeys[0]).sort()).toEqual(['2025-01-01', '2026-01-01']);
    const core = (grid as any).core;
    const groups = core.display.rows.filter((n: any) => n.group);
    expect(groups.map((n: any) => n.group.label)).toEqual(['2025', '2026']);
    expect(groups[0].group.key).toBeInstanceOf(Date);
    // a leaf of 2025: its rows come back from the server's drill-down
    const leaf = core.display.rows.find((n: any) => !n.group && n.data.region === 'South');
    expect(core.pivot.drillDown(leaf, 'pivot:0:*')).toBe(true);
    expect(drilled!.rowKeys[0]).toBeInstanceOf(Date);
    const result = await drilled!.dataSource!.getRows(request({ pivot: undefined }));
    expect(asked.at(-1)!.pivotDrillDown!.rowKeys).toEqual(['2025-01-01', 'South']);
    expect(result.rows.map((r: Sale) => r.id)).toEqual([4]);
  });
});
