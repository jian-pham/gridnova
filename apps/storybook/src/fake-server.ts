/**
 * A pretend backend for the server-side stories: it filters, sorts and slices an in-memory
 * table after a delay, the way an API built from the grid's request would.
 */
import type { DataSource, DataSourceParams, FilterCondition } from 'gridnova';
import { delay, type Row } from './support';

function matches(value: unknown, c: FilterCondition): boolean {
  const blank = value === null || value === undefined || value === '';
  const text = blank ? '' : String(value).toLowerCase();
  const arg = String(c.value ?? '').toLowerCase();
  const num = (v: unknown) => (typeof v === 'number' ? v : Date.parse(String(v)) || Number(v));
  switch (c.op) {
    case 'and':
      return (c.conditions ?? []).every((x) => matches(value, x));
    case 'or':
      return (c.conditions ?? []).some((x) => matches(value, x));
    case 'multi':
      return (c.filters ?? []).every((x) => !x || matches(value, x));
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

/** A data source over `table` that answers after `latency` ms and reports each request. */
export function fakeServer(
  table: Row[],
  options: { latency?: number; onRequest?: (p: DataSourceParams) => void } = {},
): DataSource<Row> {
  return {
    async getRows(p) {
      options.onRequest?.(p);
      await delay(options.latency ?? 300, p.signal);
      let rows = table.filter((r) =>
        Object.entries(p.filter).every(([colId, c]) => matches(r[colId], c)),
      );
      const q = p.quickFilter.trim().toLowerCase();
      if (q)
        rows = rows.filter((r) =>
          Object.values(r).some((v) => String(v).toLowerCase().includes(q)),
        );
      for (const s of [...p.sort].reverse()) {
        const dir = s.dir === 'desc' ? -1 : 1;
        rows = [...rows].sort((a, b) =>
          a[s.colId] < b[s.colId] ? -dir : a[s.colId] > b[s.colId] ? dir : 0,
        );
      }
      const qty = rows.reduce((t, r) => t + (Number(r.qty) || 0), 0);
      return { rows: rows.slice(p.startRow, p.endRow), rowCount: rows.length, totals: { qty } };
    },
  };
}
