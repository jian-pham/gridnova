/* eslint-disable @typescript-eslint/no-explicit-any */
import type { DataSourceParams, DataSourceResult } from '../types';
import { dayText, Fields, getPath, toDate, toNumber, type ResolvedField } from './fields';
import { requestFilter } from './filterTree';
import { AdapterError, Http } from './http';
import type { AdapterOptions, AdapterSource, FieldType, FilterLeaf, FilterNode } from './types';

/** `odataSource` options. */
export interface ODataSourceOptions<T> extends AdapterOptions<T> {
  /** The entity set's URL: `https://host/odata/Orders`. */
  url: string;
  /** Asks for `$count=true`, so the grid knows the row count. Default true. */
  count?: boolean;
  /** Writes an `in` list as `in (…)` (OData 4.01) rather than `eq … or eq …`. Default false. */
  useIn?: boolean;
  /** `$select`: column ids (or server names) to ask for. */
  select?: string[];
  /** `$expand`, as written. */
  expand?: string;
  /** Other query options sent with every read (`{ 'sap-client': '100' }`). */
  query?: Record<string, string>;
  /** Also asks for the footer totals of the aggregate columns (`$apply=aggregate(…)`). Default false. */
  totals?: boolean;
  /** Where a group row carries its row count (`$count as …`), for `getChildCount`. Default `'__count'`. */
  countField?: string;
}

// ------------------------------------------------------------------ literals and names

const SEGMENT = /^[\p{L}_][\p{L}\p{N}_]*$/u;
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A property path for OData: `customer.name` becomes `customer/name`; anything else throws. */
export function odataName(name: string): string {
  const path = name.replace(/\./g, '/');
  if (!path.split('/').every((s) => SEGMENT.test(s)))
    throw new AdapterError(`[gridnova] not an OData property name: ${JSON.stringify(name)}`);
  return path;
}

/**
 * A value as an OData literal: text quoted with `'` doubled, numbers checked finite, dates as
 * `2026-03-05` (`date`) or ISO 8601 in UTC (`datetime`), GUIDs checked and unquoted. A value
 * that is not of its type throws, so nothing typed by a user ends up in the URL unchecked.
 */
export function odataLiteral(value: unknown, type: FieldType = 'string'): string {
  if (value === null || value === undefined) return 'null';
  switch (type) {
    case 'number': {
      const n = toNumber(value);
      if (n == null) throw new AdapterError(`[gridnova] not a number: ${JSON.stringify(value)}`);
      return String(n);
    }
    case 'boolean':
      if (typeof value !== 'boolean')
        throw new AdapterError(`[gridnova] not a boolean: ${JSON.stringify(value)}`);
      return String(value);
    case 'date':
    case 'datetime': {
      const d =
        type === 'date' && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
          ? value
          : toDate(value);
      if (!d) throw new AdapterError(`[gridnova] not a date: ${JSON.stringify(value)}`);
      if (typeof d === 'string') return d;
      return type === 'date' ? dayText(d) : d.toISOString();
    }
    case 'guid': {
      const s = String(value);
      if (!GUID.test(s)) throw new AdapterError(`[gridnova] not a GUID: ${JSON.stringify(value)}`);
      return s;
    }
    default:
      return `'${String(value).replace(/'/g, "''")}'`;
  }
}

/** `$search` text: one phrase, its quotes and backslashes escaped. */
function searchPhrase(q: string): string {
  return `"${q.replace(/["\\]/g, '\\$&')}"`;
}

// ------------------------------------------------------------------ $filter

function isLeaf(node: FilterNode): node is FilterLeaf {
  return 'field' in node;
}

/** A filter tree as an OData `$filter` expression; `'true'` / `'false'` for the empty ones. */
export function odataFilter(node: FilterNode, options: { useIn?: boolean } = {}): string {
  return compile(node, options)[0];
}

/** How an expression is joined at its top: parentheses go where the joiner changes. */
type Joined = 'atom' | 'and' | 'or';

function compile(node: FilterNode, options: { useIn?: boolean }): [string, Joined] {
  if (!isLeaf(node)) {
    const and = 'and' in node;
    const items = and ? node.and : node.or;
    if (!items.length) return [and ? 'true' : 'false', 'atom'];
    if (items.length === 1) return compile(items[0], options);
    const text = items
      .map((n) => {
        const [s, joined] = compile(n, options);
        // `and` binds first; an `and` inside an `or` gets parentheses for the reader too
        return joined === 'atom' || (and && joined === 'and') ? s : `(${s})`;
      })
      .join(and ? ' and ' : ' or ');
    return [text, and ? 'and' : 'or'];
  }
  const text = leafText(node, options);
  const textual = node.type === 'string' || !!node.asText;
  const joined: Joined =
    (node.op === 'blank' && textual) ||
    (node.op === 'in' && !options.useIn && (node.values?.length ?? 0) > 1)
      ? 'or'
      : node.op === 'notBlank' && textual
        ? 'and'
        : 'atom';
  return [text, joined];
}

function leafText(node: FilterLeaf, options: { useIn?: boolean }): string {
  const name = odataName(node.field);
  const text = node.type === 'string';
  let prop = node.asText ? `cast(${name},Edm.String)` : name;
  let value = node.value;
  if (text && node.ignoreCase) {
    prop = `tolower(${prop})`;
    value = String(value ?? '').toLowerCase();
  }
  const lit = () => odataLiteral(value, node.type);
  switch (node.op) {
    case 'blank':
      return text || node.asText ? `${name} eq null or ${name} eq ''` : `${name} eq null`;
    case 'notBlank':
      return text || node.asText ? `${name} ne null and ${name} ne ''` : `${name} ne null`;
    case 'in': {
      const values = node.values ?? [];
      if (!values.length) return 'false';
      const lits = values.map((v) => odataLiteral(v, node.type));
      if (lits.length === 1) return `${prop} eq ${lits[0]}`;
      return options.useIn
        ? `${prop} in (${lits.join(',')})`
        : lits.map((l) => `${prop} eq ${l}`).join(' or ');
    }
    case 'contains':
      return `contains(${prop},${lit()})`;
    case 'notContains':
      return `not contains(${prop},${lit()})`;
    case 'startsWith':
      return `startswith(${prop},${lit()})`;
    case 'endsWith':
      return `endswith(${prop},${lit()})`;
    default:
      return `${prop} ${node.op} ${lit()}`;
  }
}

// ------------------------------------------------------------------ reads

const OD_AGG = { sum: 'sum', avg: 'average', min: 'min', max: 'max' } as const;

/** An alias for `$apply` results: the column id when OData takes it as one. */
function alias(colId: string): string {
  return SEGMENT.test(colId) ? colId : `c_${colId.replace(/[^\p{L}\p{N}_]/gu, '_')}`;
}

/** `aggregate(…)` items for the aggregate columns (and the row count). */
function aggregateItems(list: ResolvedField[], countField?: string): string[] {
  const items = list.map((f) =>
    f.aggregate === 'count'
      ? `$count as ${alias(f.colId)}`
      : `${odataName(f.name)} with ${OD_AGG[f.aggregate as keyof typeof OD_AGG]} as ${alias(f.colId)}`,
  );
  if (countField) items.push(`$count as ${countField}`);
  return items;
}

/** A query string: names as given (`$filter`), values encoded. */
function queryString(entries: Array<[string, string]>): string {
  return entries.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
}

/** What a request asks for, as OData query options (also used by the tests and servers). */
export function odataQuery<T>(
  params: DataSourceParams,
  options: ODataSourceOptions<T>,
  fields = new Fields(options),
): { query: string; groupField?: ResolvedField; aliases: Map<string, string> } {
  if (params.pivot) throw new AdapterError('[gridnova] odataSource does not answer pivot requests');
  if (params.parentId !== undefined && !options.parentField)
    throw new AdapterError('[gridnova] odataSource needs `parentField` for tree levels');
  const { node, search } = requestFilter(params, fields, options);
  const filter = node && odataFilter(node, options);
  const entries: Array<[string, string]> = [];
  const aliases = new Map<string, string>();
  const level = params.groupKeys?.length ?? 0;
  const groupId = params.groupBy?.[level];
  const groupField = groupId !== undefined ? fields.get(groupId) : undefined;

  let orderby = params.sort;
  if (groupField) {
    const aggs = fields.aggregates().filter((f) => f.colId !== groupField.colId);
    for (const f of aggs) aliases.set(alias(f.colId), f.colId);
    const countField = options.countField ?? '__count';
    const apply = [
      ...(filter ? [`filter(${filter})`] : []),
      `groupby((${odataName(groupField.name)}),aggregate(${aggregateItems(aggs, countField).join(',')}))`,
    ];
    entries.push(['$apply', apply.join('/')]);
    // groups sort by their column or their totals only
    orderby = params.sort.filter(
      (s) => s.colId === groupField.colId || aggs.some((f) => f.colId === s.colId),
    );
  } else {
    if (filter) entries.push(['$filter', filter]);
    if (search) entries.push(['$search', searchPhrase(search)]);
    if (options.select?.length)
      entries.push(['$select', options.select.map((s) => odataName(fields.name(s))).join(',')]);
    if (options.expand) entries.push(['$expand', options.expand]);
  }
  if (orderby.length)
    entries.push([
      '$orderby',
      orderby
        .map((s) => {
          const f = fields.get(s.colId);
          const target =
            groupField && f.colId !== groupField.colId ? alias(f.colId) : odataName(f.name);
          return `${target} ${s.dir === 'desc' ? 'desc' : 'asc'}`;
        })
        .join(','),
    ]);
  entries.push(['$skip', String(params.startRow)]);
  entries.push(['$top', String(Math.max(0, params.endRow - params.startRow))]);
  if (options.count !== false) entries.push(['$count', 'true']);
  for (const [k, v] of Object.entries(options.query ?? {})) entries.push([k, v]);
  return { query: queryString(entries), groupField, aliases };
}

/** The URL without a trailing slash or query. */
function baseUrl(url: string): string {
  return url.replace(/[?#].*$/, '').replace(/\/+$/, '');
}

/** The URL with more query options. */
function withQuery(url: string, query: string): string {
  if (!query) return url;
  return `${url}${url.includes('?') ? '&' : '?'}${query}`;
}

/** Annotations (`@odata.context`, …) left out of a row; the ETag kept. */
function cleanRow(row: any): any {
  if (!row || typeof row !== 'object') return row;
  const out: any = {};
  for (const [k, v] of Object.entries(row)) {
    if (k.startsWith('@') && k !== '@odata.etag') continue;
    if (k.indexOf('@') > 0) continue; // property annotations: name@odata.type
    out[k] = v;
  }
  return out;
}

// ------------------------------------------------------------------ the source

/**
 * A `dataSource` over an OData v4 entity set: sort, filters, the filter builder, paging,
 * counts, group rows (`$apply`) and tree levels are sent as OData query options.
 *
 * ```ts
 * const orders = odataSource({ url: '/odata/Orders', columns });
 * createGrid(el, { columns, dataSource: orders, getRowId: (r) => r.Id });
 * ```
 */
export function odataSource<T = any>(options: ODataSourceOptions<T>): AdapterSource<T> {
  const fields = new Fields(options);
  const http = new Http(options);
  const url = baseUrl(options.url);
  const accept = { Accept: 'application/json' };

  async function getRows(params: DataSourceParams): Promise<DataSourceResult<T>> {
    const { query, groupField, aliases } = odataQuery(params, options, fields);
    const signal = params.signal;
    const totalsWanted =
      options.totals && !params.groupKeys?.length && params.parentId === undefined;
    const [body, totals] = await Promise.all([
      http.json(withQuery(url, query), { headers: accept, signal }),
      totalsWanted ? readTotals(params, signal) : undefined,
    ]);
    const list: any[] = Array.isArray(body?.value) ? body.value : [];
    const rows = list.map((r) => {
      let row = cleanRow(r);
      if (groupField) {
        for (const [a, colId] of aliases)
          if (a !== colId && a in row) {
            row[colId] = row[a];
            delete row[a];
          }
      }
      row = fields.fromServer(row);
      return row as T;
    });
    const result: DataSourceResult<T> = { rows };
    const count = body?.['@odata.count'];
    if (typeof count === 'number') result.rowCount = count;
    else if (typeof count === 'string' && count.trim() !== '' && Number.isFinite(Number(count)))
      result.rowCount = Number(count);
    if (totals) result.totals = totals;
    return result;
  }

  async function readTotals(params: DataSourceParams, signal: AbortSignal) {
    const aggs = fields.aggregates();
    if (!aggs.length) return undefined;
    const { node } = requestFilter({ ...params, groupBy: [], groupKeys: [] }, fields, options);
    const filter = node && odataFilter(node, options);
    const apply = [
      ...(filter ? [`filter(${filter})`] : []),
      `aggregate(${aggregateItems(aggs).join(',')})`,
    ];
    const body = await http.json(withQuery(url, queryString([['$apply', apply.join('/')]])), {
      headers: accept,
      signal,
    });
    const row = Array.isArray(body?.value) ? body.value[0] : undefined;
    if (!row) return undefined;
    const totals: Record<string, unknown> = {};
    for (const f of aggs) totals[f.colId] = row[alias(f.colId)];
    return totals;
  }

  async function getFilterValues(colId: string, opts: { signal?: AbortSignal } = {}) {
    const f = fields.get(colId);
    const name = odataName(f.name);
    const query = queryString([
      ['$apply', `groupby((${name}))`],
      ['$orderby', name],
      ...Object.entries(options.query ?? {}),
    ]);
    const body = await http.json(withQuery(url, query), { headers: accept, signal: opts.signal });
    const list: any[] = Array.isArray(body?.value) ? body.value : [];
    return list.map((r) => getPath(r, f.name));
  }

  return { getRows, getFilterValues };
}
