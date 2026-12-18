/**
 * A pretend backend for the data adapter story, behind a `fetch` of its own: it speaks enough
 * OData v4 (`$filter`, `$orderby`, `$skip`, `$top`, `$count`, `$apply`), REST (the
 * `restSource` defaults) and GraphQL (the story's query) to answer `odataSource`, `restSource` and `graphqlSource` over an in-memory
 * table. Nothing leaves the browser.
 */
import type { FilterNode } from 'gridnova/adapters';
import { delay, type Row } from '../support';

type Pred = (row: Row) => boolean;
type Val = (row: Row) => unknown;

// ------------------------------------------------------------------ OData $filter

const TOKEN =
  /\s*(?:('(?:[^']|'')*')|(\d{4}-\d{2}-\d{2}(?:T[\d:.]+(?:Z|[+-]\d{2}:\d{2}))?)|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|([A-Za-z_$][\w/.]*)|([(),]))/y;

function tokenize(text: string): string[] {
  const out: string[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < text.length) {
    const m = TOKEN.exec(text);
    if (!m) {
      if (!text.slice(TOKEN.lastIndex).trim()) break;
      throw new Error(`cannot read $filter at ${TOKEN.lastIndex}: ${text}`);
    }
    out.push(m[0].trim());
  }
  return out;
}

const cmp = (a: unknown, b: unknown) => (a == null || b == null ? NaN : a < b ? -1 : a > b ? 1 : 0);

/** A predicate from an OData `$filter`, for the operators `odataSource` writes. */
export function parseODataFilter(text: string): Pred {
  const t = tokenize(text);
  let i = 0;
  const peek = () => t[i];
  const take = (want?: string) => {
    const tok = t[i++];
    if (want && tok !== want) throw new Error(`expected ${want}, got ${tok}`);
    return tok;
  };
  const value = (): Val => {
    const tok = take();
    if (tok === '(') {
      const inner = or();
      take(')');
      return inner as Val;
    }
    if (tok.startsWith("'")) {
      const s = tok.slice(1, -1).replace(/''/g, "'");
      return () => s;
    }
    if (tok === 'null') return () => null;
    if (tok === 'true' || tok === 'false') return () => tok === 'true';
    if (/^\d{4}-\d{2}-\d{2}T/.test(tok)) return () => tok; // instants compare as ISO text
    if (/^\d{4}-\d{2}-\d{2}$/.test(tok)) return () => tok;
    if (/^-?\d/.test(tok)) return () => Number(tok);
    if (peek() === '(') {
      take('(');
      const args: Val[] = [];
      while (peek() !== ')') {
        args.push(
          /^Edm\./.test(peek())
            ? (
                (n) => () =>
                  n
              )(take())
            : (or() as Val),
        );
        if (peek() === ',') take(',');
      }
      take(')');
      const [a, b] = args;
      const str = (r: Row) => (a(r) == null ? null : String(a(r)));
      switch (tok) {
        case 'contains':
          return (r) => str(r)?.includes(String(b(r))) ?? false;
        case 'startswith':
          return (r) => str(r)?.startsWith(String(b(r))) ?? false;
        case 'endswith':
          return (r) => str(r)?.endsWith(String(b(r))) ?? false;
        case 'tolower':
          return (r) => str(r)?.toLowerCase() ?? null;
        case 'cast':
          return str;
        default:
          throw new Error(`unknown function ${tok}`);
      }
    }
    const path = tok.split('/');
    return (r) => path.reduce<unknown>((o, k) => (o as Row | null)?.[k], r);
  };
  const comparison = (): Val => {
    if (peek() === 'not') {
      take();
      const inner = comparison();
      return (r) => !inner(r);
    }
    const left = value();
    const op = peek();
    if (op === 'in') {
      take();
      take('(');
      const list: Val[] = [];
      while (peek() !== ')') {
        list.push(value());
        if (peek() === ',') take(',');
      }
      take(')');
      return (r) => list.some((v) => v(r) === left(r));
    }
    if (!['eq', 'ne', 'gt', 'ge', 'lt', 'le'].includes(op)) return left;
    take();
    const right = value();
    return (r) => {
      const a = left(r);
      const b = right(r);
      if (op === 'eq') return a === b || (a == null && b == null);
      if (op === 'ne') return !(a === b || (a == null && b == null));
      const c = cmp(a, b);
      return op === 'gt' ? c > 0 : op === 'ge' ? c >= 0 : op === 'lt' ? c < 0 : c <= 0;
    };
  };
  const and = (): Val => {
    let left = comparison();
    while (peek() === 'and') {
      take();
      const l = left;
      const right = comparison();
      left = (r) => !!l(r) && !!right(r);
    }
    return left;
  };
  const or = (): Val => {
    let left = and();
    while (peek() === 'or') {
      take();
      const l = left;
      const right = and();
      left = (r) => !!l(r) || !!right(r);
    }
    return left;
  };
  const expr = or();
  if (i < t.length) throw new Error(`unread $filter: ${t.slice(i).join(' ')}`);
  return (r) => !!expr(r);
}

// ------------------------------------------------------------------ the filter tree (REST, GraphQL)

/** A predicate from `restSource` / `graphqlSource`'s filter tree. */
export function treePredicate(node: FilterNode | null): Pred {
  if (!node) return () => true;
  if ('and' in node) {
    const parts = node.and.map(treePredicate);
    return (r) => parts.every((p) => p(r));
  }
  if ('or' in node) {
    const parts = node.or.map(treePredicate);
    return (r) => parts.some((p) => p(r));
  }
  const textual = node.type === 'string';
  const read = (r: Row) => {
    const v = r[node.field];
    if (v == null) return v;
    if (textual) return node.ignoreCase ? String(v).toLowerCase() : String(v);
    return v;
  };
  const arg = textual && node.ignoreCase ? String(node.value ?? '').toLowerCase() : node.value;
  return (r) => {
    const v = read(r);
    const s = String(v ?? '');
    switch (node.op) {
      case 'blank':
        return v == null || v === '';
      case 'notBlank':
        return !(v == null || v === '');
      case 'in':
        return (node.values ?? []).includes(v);
      case 'contains':
        return v != null && s.includes(String(arg));
      case 'notContains':
        return !(v != null && s.includes(String(arg)));
      case 'startsWith':
        return v != null && s.startsWith(String(arg));
      case 'endsWith':
        return v != null && s.endsWith(String(arg));
      case 'eq':
        return v === arg;
      case 'ne':
        return v !== arg;
      default: {
        const c = cmp(v, arg);
        return node.op === 'gt'
          ? c > 0
          : node.op === 'ge'
            ? c >= 0
            : node.op === 'lt'
              ? c < 0
              : c <= 0;
      }
    }
  };
}

// ------------------------------------------------------------------ the table

function sortRows(rows: Row[], sort: Array<{ field: string; desc: boolean }>): Row[] {
  if (!sort.length) return rows;
  return [...rows].sort((a, b) => {
    for (const s of sort) {
      const c = cmp(a[s.field], b[s.field]);
      if (c) return s.desc ? -c : c;
    }
    return 0;
  });
}

function groupRows(
  rows: Row[],
  field: string,
  aggregates: Array<{ field: string; aggregate: string; as: string }>,
  countAs?: string,
): Row[] {
  const groups = new Map<unknown, Row[]>();
  for (const r of rows) {
    const k = r[field] ?? null;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  return [...groups].map(([key, list]) => {
    const out: Row = { [field]: key };
    for (const a of aggregates) {
      const nums = list.map((r) => Number(r[a.field]) || 0);
      out[a.as] =
        a.aggregate === 'count'
          ? list.length
          : a.aggregate === 'min'
            ? Math.min(...nums)
            : a.aggregate === 'max'
              ? Math.max(...nums)
              : a.aggregate === 'avg' || a.aggregate === 'average'
                ? nums.reduce((x, y) => x + y, 0) / (nums.length || 1)
                : nums.reduce((x, y) => x + y, 0);
    }
    if (countAs) out[countAs] = list.length;
    return out;
  });
}

/** How slow the pretend server is, and where it logs each request. */
export interface AdapterServerOptions {
  latency: number;
  log: (line: string) => void;
}

const json = (body: unknown, status = 200) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

/**
 * The server: `fetch` answers `/odata/Orders`, `/api/orders` and `/graphql` from `table`.
 */
export function adapterServer(table: Row[], options: AdapterServerOptions) {
  function odataRead(url: URL): Response {
    const q = url.searchParams;
    let rows = table;
    const apply = q.get('$apply');
    if (apply) {
      const steps = apply.split(/\/(?=groupby|aggregate|filter)/);
      let grouped: Row[] | null = null;
      for (const step of steps) {
        const filter = /^filter\((.*)\)$/s.exec(step);
        if (filter) rows = rows.filter(parseODataFilter(filter[1]));
        const g = /^groupby\(\(([\w/]+)\)(?:,aggregate\((.*)\))?\)$/.exec(step);
        const agg = /^aggregate\((.*)\)$/.exec(step);
        const items = (g?.[2] ?? agg?.[1] ?? '').split(',').filter(Boolean);
        const aggregates = items
          .filter((s) => !s.startsWith('$count'))
          .map((s) => {
            const m = /^(\w+) with (\w+) as (\w+)$/.exec(s)!;
            return { field: m[1], aggregate: m[2], as: m[3] };
          });
        const countAs = items.find((s) => s.startsWith('$count'))?.split(' as ')[1];
        if (g) grouped = groupRows(rows, g[1], aggregates, countAs);
        if (agg)
          grouped = groupRows(
            rows.map((r) => ({ ...r, __all: 1 })),
            '__all',
            aggregates,
          );
      }
      rows = grouped ?? rows;
    }
    const filter = q.get('$filter');
    if (filter) rows = rows.filter(parseODataFilter(filter));
    const sort = (q.get('$orderby') ?? '')
      .split(',')
      .filter(Boolean)
      .map((s) => ({ field: s.split(' ')[0], desc: / desc$/.test(s) }));
    rows = sortRows(rows, sort);
    const skip = Number(q.get('$skip') ?? 0);
    const top = Number(q.get('$top') ?? rows.length);
    return json({
      '@odata.context': '$metadata#Orders',
      ...(q.get('$count') === 'true' ? { '@odata.count': rows.length } : {}),
      value: rows.slice(skip, skip + top),
    });
  }

  function restRead(url: URL): Response {
    const q = url.searchParams;
    const distinct = q.get('distinct');
    if (distinct) return json([...new Set(table.map((r) => r[distinct]))].sort());
    const filter = q.get('filter');
    let rows = table.filter(treePredicate(filter ? JSON.parse(filter) : null));
    const search = q.get('search')?.toLowerCase();
    if (search)
      rows = rows.filter((r) =>
        Object.values(r).some((v) => String(v).toLowerCase().includes(search)),
      );
    const groupBy = q.get('groupBy');
    if (groupBy) {
      const aggregates = (q.get('aggregates') ?? '')
        .split(',')
        .filter(Boolean)
        .map((s) => {
          const [field, aggregate] = s.split(':');
          return { field, aggregate, as: field };
        });
      rows = groupRows(rows, groupBy, aggregates, '__count');
    }
    const sort = (q.get('sort') ?? '')
      .split(',')
      .filter(Boolean)
      .map((s) => ({ field: s.replace(/^-/, ''), desc: s.startsWith('-') }));
    rows = sortRows(rows, sort);
    const offset = Number(q.get('offset') ?? 0);
    const limit = Number(q.get('limit') ?? rows.length);
    return json({ rows: rows.slice(offset, offset + limit), total: rows.length });
  }

  function graphql(body: { query: string; variables: Record<string, any> }): Response {
    const v = body.variables ?? {};
    let rows = table.filter(treePredicate(v.filter ?? null));
    if (v.search) {
      const s = String(v.search).toLowerCase();
      rows = rows.filter((r) => Object.values(r).some((x) => String(x).toLowerCase().includes(s)));
    }
    if (v.groupBy)
      rows = groupRows(
        rows,
        v.groupBy,
        (v.aggregates ?? []).map((a: { field: string; aggregate: string }) => ({
          ...a,
          as: a.field,
        })),
        '__count',
      );
    rows = sortRows(
      rows,
      (v.sort ?? []).map((s: { field: string; dir: string }) => ({
        field: s.field,
        desc: s.dir === 'DESC',
      })),
    );
    return json({
      data: {
        orders: { nodes: rows.slice(v.offset, v.offset + v.limit), totalCount: rows.length },
      },
    });
  }

  const fetchFn = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), 'http://pretend.server');
    const method = init.method ?? 'GET';
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    options.log(`${method} ${decodeURIComponent(url.pathname + url.search)}`);
    await delay(options.latency, init.signal ?? undefined);
    try {
      if (url.pathname === '/graphql') return graphql(body);
      if (url.pathname === '/odata/Orders' && method === 'GET') return odataRead(url);
      if (url.pathname === '/api/orders' && method === 'GET') return restRead(url);
      return json({ error: { message: `No route ${url.pathname}` } }, 404);
    } catch (error) {
      return json({ error: { message: String((error as Error).message) } }, 400);
    }
  }) as typeof fetch;
  return fetchFn;
}
