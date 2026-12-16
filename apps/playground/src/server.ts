/**
 * "Server-side data" demo: a fake API over a large table, with a delay like a real network.
 * It sorts, filters and pages the way a backend would; the grid only asks for blocks.
 */
import {
  serverPivot,
  type DataSource,
  type DataSourceParams,
  type FilterCondition,
} from 'gridnova';

type Rec = Record<string, unknown>;

/** Tests one value against a filter condition, like a SQL WHERE built from the grid's filter. */
function test(value: unknown, c: FilterCondition): boolean {
  const blank = value === null || value === undefined || value === '';
  const text = blank ? '' : String(value).toLowerCase();
  const arg = String(c.value ?? '').toLowerCase();
  const num = (v: unknown) =>
    v instanceof Date
      ? v.getTime()
      : typeof v === 'number'
        ? v
        : Date.parse(String(v)) || Number(v);
  switch (c.op) {
    case 'and':
      return (c.conditions ?? []).every((x) => test(value, x));
    case 'or':
      return (c.conditions ?? []).some((x) => test(value, x));
    case 'contains':
      return text.includes(arg);
    case 'notContains':
      return !text.includes(arg);
    case 'equals':
      return typeof value === 'number' ? value === Number(c.value) : text === arg;
    case 'notEquals':
      return typeof value === 'number' ? value !== Number(c.value) : text !== arg;
    case 'startsWith':
      return text.startsWith(arg);
    case 'endsWith':
      return text.endsWith(arg);
    case 'gt':
      return !blank && num(value) > num(c.value);
    case 'gte':
      return !blank && num(value) >= num(c.value);
    case 'lt':
      return !blank && num(value) < num(c.value);
    case 'lte':
      return !blank && num(value) <= num(c.value);
    case 'between':
      return !blank && num(value) >= num(c.value) && num(value) <= num(c.value2);
    case 'in':
      return (c.values ?? []).some((v) => (v === null ? blank : v === value));
    case 'blank':
      return blank;
    case 'notBlank':
      return !blank;
    default:
      return true;
  }
}

/** Sums of qty and amount, and the average price, like SQL SUM / AVG. */
function totalsOf(rows: Rec[]): Rec {
  const sum = (k: string) => rows.reduce((t, r) => t + (Number(r[k]) || 0), 0);
  return {
    qty: sum('qty'),
    amount: Math.round(sum('amount') * 100) / 100,
    price: rows.length ? Math.round((sum('price') / rows.length) * 100) / 100 : null,
  };
}

/**
 * A data source over `table`, answering after `latency` ms. With `groupBy` it answers a group
 * level with one row per group (the key, the totals and `__count`), like `GROUP BY`.
 */
export function fakeServer<T extends Rec>(
  table: T[],
  options: { latency?: number; onRequest?: (p: DataSourceParams, ms: number) => void } = {},
): DataSource<T> {
  // the last query's matching rows, so scrolling does not filter and sort again
  let last: { key: string; rows: T[] } | null = null;
  const matching = (p: DataSourceParams): T[] => {
    const key = JSON.stringify([p.filter, p.quickFilter, p.sort]);
    if (last?.key === key) return last.rows;
    const words = p.quickFilter.toLowerCase().split(/\s+/).filter(Boolean);
    let rows = table.filter(
      (r) =>
        Object.entries(p.filter).every(([k, c]) => test(r[k], c)) &&
        words.every((w) =>
          Object.values(r).some((v) =>
            String(v ?? '')
              .toLowerCase()
              .includes(w),
          ),
        ),
    );
    if (p.sort.length) {
      rows = [...rows].sort((a, b) => {
        for (const s of p.sort) {
          const x = a[s.colId] as never;
          const y = b[s.colId] as never;
          const d = x < y ? -1 : x > y ? 1 : 0;
          if (d) return s.dir === 'desc' ? -d : d;
        }
        return 0;
      });
    }
    last = { key, rows };
    return rows;
  };

  return {
    async getRows(p) {
      const started = performance.now();
      await new Promise((done) => setTimeout(done, options.latency ?? 300));
      if (p.signal.aborted) throw new DOMException('aborted', 'AbortError');
      // pivot mode (the Pivot tab): the server turns the matching rows around
      if (p.pivot) {
        const answer = serverPivot(matching({ ...p, sort: [] }), p);
        options.onRequest?.(p, Math.round(performance.now() - started));
        return answer as never;
      }
      const all = matching(p);
      // WHERE group1 = key1 AND group2 = key2 …
      const rows = p.groupKeys.length
        ? all.filter((r) => p.groupKeys.every((k, i) => r[p.groupBy[i]] === k))
        : all;
      const level = p.groupKeys.length;
      let answer: T[] = rows;
      if (level < p.groupBy.length) {
        // GROUP BY the next column: one row per value, in the sort order of that column
        const col = p.groupBy[level];
        const groups = new Map<unknown, T[]>();
        for (const r of rows) {
          const list = groups.get(r[col]);
          if (list) list.push(r);
          else groups.set(r[col], [r]);
        }
        const dir = p.sort.find((s) => s.colId === col)?.dir === 'desc' ? -1 : 1;
        answer = [...groups.entries()]
          .sort(([a], [b]) => ((a as never) < (b as never) ? -dir : dir))
          .map(
            ([value, list]) =>
              ({ [col]: value, ...totalsOf(list), __count: list.length }) as unknown as T,
          );
      }
      options.onRequest?.(p, Math.round(performance.now() - started));
      return {
        rows: answer.slice(p.startRow, p.endRow),
        rowCount: answer.length,
        totals: level === 0 ? totalsOf(all) : undefined,
      };
    },
  };
}
