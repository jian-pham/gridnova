import type { DataSourceParams, DataSourceResult, RowData } from '../types';
import { Fields, getPath, type ResolvedField } from './fields';
import { requestFilter } from './filterTree';
import { AdapterError, Http, httpText, isRecord, readBody } from './http';
import { rowErrors, runOps, saveHandler, saveTexts } from './save';
import type {
  AdapterOptions,
  AdapterSource,
  FilterNode,
  SaveOperation,
  SaveOutcome,
} from './types';

/** What a REST read sends, before `query` or `request` change it. */
export interface RestRequestParts {
  /** First row wanted (from 0) and how many. */
  offset: number;
  limit: number;
  /** Page number from 1 and its size (`paging: 'page'`). */
  page: number;
  pageSize: number;
  /** Server names and directions. */
  sort: Array<{ field: string; dir: 'asc' | 'desc' }>;
  /** Every filter as one tree (see `FilterNode`), or null. */
  filter: FilterNode | null;
  /** The quick filter, when `quickFilterFields` does not take it. */
  search: string | null;
  /** At a group level: the field the server groups by, and the totals it gives each group. */
  groupBy: string | null;
  aggregates: Array<{ field: string; aggregate: string }> | null;
  /** A tree level's parent id, when `parentField` does not filter on it. */
  parentId: string | null;
  /** Pivot mode: the grid's pivot request, as it is. */
  pivot: DataSourceParams['pivot'] | null;
}

/** A save request for one row. */
export interface RestCall<T> {
  /** Default: POST for inserts, `updateMethod` for updates, DELETE. */
  method?: string;
  /** Default: the URL for inserts, the URL and `/<key>` (several keys: `/<k1>/<k2>`) for the others. */
  url?: (op: SaveOperation<T>) => string;
  /** Default: the row as JSON (none for a delete). */
  body?: (op: SaveOperation<T>) => unknown;
}

/** `restSource` options. */
export interface RestSourceOptions<T> extends AdapterOptions<T> {
  /** The collection's URL: `/api/orders`. */
  url: string;
  /**
   * `'GET'` (default) sends the request as query parameters; `'POST'` sends the
   * {@link RestRequestParts} as a JSON body, for filters too long for a URL.
   */
  method?: 'GET' | 'POST';
  /** `'offset'` (default) sends `offset` and `limit`; `'page'` sends `page` (from 1) and `pageSize`. */
  paging?: 'offset' | 'page';
  /**
   * Query parameter names for GET, by part: `{ offset: 'skip', limit: 'take' }`. `false` leaves
   * one out. The filter goes as JSON, the sort as `name,-qty`.
   */
  params?: Partial<Record<keyof RestRequestParts, string | false>>;
  /** Changes the query parameters of a GET before it goes (rename, add, turn the tree into your syntax). */
  query?: (
    query: Record<string, string>,
    parts: RestRequestParts,
    params: DataSourceParams,
  ) => Record<string, string>;
  /** The whole request, for anything the other options cannot say. The signal is added. */
  request?: (
    parts: RestRequestParts,
    params: DataSourceParams,
  ) => { url: string; init?: RequestInit };
  /**
   * Reads the answer. Default: an array of rows, or an object with `rows` / `items` / `data` /
   * `value` / `results` and `total` / `totalCount` / `count` / `rowCount` (else the
   * `X-Total-Count` header) and `totals`.
   */
  parse?(body: unknown, response: Response, params: DataSourceParams): DataSourceResult<T>;
  /** Save requests per kind of change; `false` refuses that kind. */
  saveRequests?: {
    insert?: RestCall<T> | false;
    update?: RestCall<T> | false;
    delete?: RestCall<T> | false;
  };
  /**
   * How an update is sent by default.
   * @defaultValue 'PATCH'
   */
  updateMethod?: 'PATCH' | 'PUT';
  /**
   * Requests sent at once when saving.
   * @defaultValue 4
   */
  concurrency?: number;
  /** The URL that lists a column's distinct values. Default: the URL with `?distinct=<field>`. */
  valuesUrl?: (field: string, colId: string) => string;
}

const ROW_KEYS = ['rows', 'items', 'data', 'value', 'results'];
const COUNT_KEYS = ['total', 'totalCount', 'count', 'rowCount', '@odata.count'];

/** The parts of a REST read. */
export function restParts<T>(
  params: DataSourceParams,
  options: Pick<RestSourceOptions<T>, 'quickFilterFields' | 'parentField'>,
  fields: Fields,
): RestRequestParts {
  const { node, search } = requestFilter(params, fields, options);
  const limit = Math.max(0, params.endRow - params.startRow);
  const level = params.groupKeys?.length ?? 0;
  const groupId = params.groupBy?.[level];
  const group: ResolvedField | undefined = groupId !== undefined ? fields.get(groupId) : undefined;
  const aggs = group ? fields.aggregates().filter((f) => f.colId !== group.colId) : [];
  return {
    offset: params.startRow,
    limit,
    page: limit ? Math.floor(params.startRow / limit) + 1 : 1,
    pageSize: limit,
    sort: params.sort.map((s) => ({ field: fields.name(s.colId), dir: s.dir })),
    filter: node,
    search: search ?? null,
    groupBy: group ? group.name : null,
    aggregates: aggs.length
      ? aggs.map((f) => ({ field: f.name, aggregate: f.aggregate as string }))
      : null,
    parentId: options.parentField ? null : (params.parentId ?? null),
    pivot: params.pivot ?? null,
  };
}

/** The query parameters of a GET. */
function queryOf<T>(
  parts: RestRequestParts,
  options: RestSourceOptions<T>,
): Record<string, string> {
  const names = options.params ?? {};
  const out: Record<string, string> = {};
  const put = (part: keyof RestRequestParts, value: string | null | undefined) => {
    const name = names[part] === undefined ? part : names[part];
    if (name === false || value == null || value === '') return;
    out[name] = value;
  };
  if (options.paging === 'page') {
    put('page', String(parts.page));
    put('pageSize', String(parts.pageSize));
  } else {
    put('offset', String(parts.offset));
    put('limit', String(parts.limit));
  }
  put('sort', parts.sort.map((s) => (s.dir === 'desc' ? `-${s.field}` : s.field)).join(','));
  put('filter', parts.filter && JSON.stringify(parts.filter));
  put('search', parts.search);
  put('groupBy', parts.groupBy);
  put('aggregates', parts.aggregates?.map((a) => `${a.field}:${a.aggregate}`).join(','));
  put('parentId', parts.parentId);
  put('pivot', parts.pivot && JSON.stringify(parts.pivot));
  return out;
}

function withParams(url: string, query: Record<string, string>): string {
  const s = new URLSearchParams(query).toString();
  return s ? `${url}${url.includes('?') ? '&' : '?'}${s}` : url;
}

/** The default reading of an answer. */
function parseDefault<T>(body: unknown, res: Response): DataSourceResult<T> {
  let rows: unknown[] | undefined;
  let count: unknown;
  let totals: Record<string, unknown> | undefined;
  if (Array.isArray(body)) rows = body;
  else if (isRecord(body)) {
    const k = ROW_KEYS.find((key) => Array.isArray(body[key]));
    rows = k ? (body[k] as unknown[]) : undefined;
    count = COUNT_KEYS.map((key) => body[key]).find((v) => v != null);
    if (isRecord(body.totals)) totals = body.totals;
  }
  if (!rows)
    throw new AdapterError('[gridnova] restSource: no rows in the answer', res.status, body);
  count ??= res.headers.get('X-Total-Count');
  // the server's rows, taken as the grid's (renamed fields are moved by the caller)
  const result: DataSourceResult<T> = { rows: rows as T[] };
  const n = typeof count === 'string' && count.trim() !== '' ? Number(count) : count;
  if (typeof n === 'number' && Number.isFinite(n)) result.rowCount = n;
  if (totals) result.totals = totals;
  return result;
}

/**
 * A `dataSource` over a REST collection. A GET carries `offset`, `limit`, `sort` (`name,-qty`),
 * `filter` (every filter as a JSON tree), `search`, and at group levels `groupBy` and
 * `aggregates`; `params`, `query`, `request` and `parse` map it to the API. `save` sends
 * POST, PATCH and DELETE per row.
 */
export function restSource<T = RowData>(options: RestSourceOptions<T>): AdapterSource<T> {
  const fields = new Fields(options);
  const http = new Http(options);
  const url = options.url.replace(/\/+$/, '');

  async function getRows(params: DataSourceParams): Promise<DataSourceResult<T>> {
    const parts = restParts(params, options, fields);
    let target: string;
    let init: RequestInit;
    if (options.request) {
      const r = options.request(parts, params);
      target = r.url;
      init = r.init ?? {};
    } else if (options.method === 'POST') {
      target = url;
      init = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parts),
      };
    } else {
      const q = queryOf(parts, options);
      target = withParams(url, options.query ? options.query(q, parts, params) : q);
      init = {};
    }
    const res = await http.send(
      target,
      {
        ...init,
        headers: { Accept: 'application/json', ...(init.headers as Record<string, string>) },
        signal: params.signal,
      },
      true,
    );
    const body = await readBody(res);
    if (!res.ok) throw new AdapterError(httpText(res), res.status, body);
    const result = (options.parse ?? parseDefault)(body, res, params) as DataSourceResult<T>;
    return { ...result, rows: result.rows.map((r) => fields.fromServer<T>(r)) };
  }

  async function getFilterValues(colId: string, opts: { signal?: AbortSignal } = {}) {
    const f = fields.get(colId);
    const target = options.valuesUrl
      ? options.valuesUrl(f.name, colId)
      : withParams(url, { distinct: f.name });
    const body = await http.json(target, {
      headers: { Accept: 'application/json' },
      signal: opts.signal,
    });
    const list: unknown[] = Array.isArray(body)
      ? body
      : isRecord(body) && Array.isArray(body.values)
        ? body.values
        : [];
    return list.map((v) => (v && typeof v === 'object' ? getPath(v, f.name) : v));
  }

  function keyPath(op: SaveOperation<T>): string {
    return Object.values(op.key)
      .map((v) => encodeURIComponent(String(v)))
      .join('/');
  }

  async function send(ops: SaveOperation<T>[]) {
    const texts = saveTexts(options);
    return runOps(ops, options.concurrency ?? 4, async (op): Promise<SaveOutcome<T>> => {
      const custom = options.saveRequests?.[op.kind];
      if (custom === false)
        return { ok: false, errors: [{ message: texts.failed('405 Method Not Allowed') }] };
      const method =
        custom?.method ??
        (op.kind === 'insert'
          ? 'POST'
          : op.kind === 'delete'
            ? 'DELETE'
            : (options.updateMethod ?? 'PATCH'));
      const target = custom?.url
        ? custom.url(op)
        : op.kind === 'insert'
          ? url
          : `${url}/${keyPath(op)}`;
      const body = custom?.body ? custom.body(op) : op.kind === 'delete' ? undefined : op.body;
      let res: Response;
      try {
        res = await http.send(target, {
          method,
          headers: {
            Accept: 'application/json',
            ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      } catch {
        return { ok: false, errors: [{ message: texts.network() }] };
      }
      const answer = await readBody(res);
      if (res.ok) {
        const values =
          answer && typeof answer === 'object' && !Array.isArray(answer)
            ? fields.fromServer<T>(answer)
            : undefined;
        return values ? { ok: true, values } : { ok: true };
      }
      return { ok: false, errors: rowErrors(answer, fields, texts.failed(httpText(res))) };
    });
  }

  return { getRows, getFilterValues, save: saveHandler<T>(fields, options, send) };
}
