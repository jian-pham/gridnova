import type { DataSourceParams, DataSourceResult, RowData } from '../types';
import { Fields, getPath } from './fields';
import { AdapterError, Http, errorMessage, httpText, isRecord, readBody } from './http';
import { restParts, type RestRequestParts } from './rest';
import { rowErrors, runOps, saveHandler, saveTexts } from './save';
import type { AdapterOptions, AdapterSource, SaveOperation, SaveOutcome } from './types';

/** The variables a GraphQL read sends, before `variables` changes them. */
export type GraphQLReadVariables = Omit<RestRequestParts, 'sort' | 'page' | 'pageSize'> & {
  sort: Array<{ field: string; dir: 'ASC' | 'DESC' }>;
};

/** `graphqlSource` options. */
export interface GraphQLSourceOptions<T> extends AdapterOptions<T> {
  /** The GraphQL endpoint. */
  url: string;
  /**
   * The query that reads rows. It gets the variables `offset`, `limit`, `sort`
   * (`[{ field, dir: 'ASC' | 'DESC' }]`), `filter` (every filter as one tree), `search`,
   * `groupBy`, `aggregates` and `parentId`; declare the ones it uses (or map them with `variables`).
   */
  query: string;
  operationName?: string;
  /** Turns the variables into what the schema takes (a Hasura `where`, a Prisma `orderBy`, …). */
  variables?: (
    variables: GraphQLReadVariables,
    params: DataSourceParams,
  ) => Record<string, unknown>;
  /** Where the rows are in `data` (`'orders.nodes'`). Default: the first field, or its `nodes` / `items` / `rows` / `edges`. */
  rowsPath?: string;
  /** Where the row count is in `data` (`'orders.totalCount'`). Default: next to the rows, `totalCount` / `total` / `count`. */
  countPath?: string;
  /** Where the footer totals are in `data`. */
  totalsPath?: string;
  /** Reads `data` yourself instead. */
  parse?(data: unknown, params: DataSourceParams): DataSourceResult<T>;
  /** The query that lists a column's distinct values: it gets `field`; the answer is its first field, a list. */
  valuesQuery?: string;
  /**
   * The mutations a save sends, one per row. Each gets `input` (the row) for an insert, `key`
   * and `input` for an update, `key` for a delete (`key` is the key value, or an object of
   * them for several keys), unless `variables` says otherwise. The mutation's first field
   * answers with the saved row (its values go back into the grid's row) or nothing.
   */
  mutations?: {
    insert?: string;
    update?: string;
    delete?: string;
    variables?: (op: SaveOperation<T>) => Record<string, unknown>;
  };
  /**
   * Mutations sent at once when saving.
   * @defaultValue 4
   */
  concurrency?: number;
}

/** The value at `a.b.c` of `data`. */
function at(data: unknown, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>(
      (cur, k) => (cur == null ? undefined : (cur as Record<string, unknown>)[k]),
      data,
    );
}

function firstField(data: unknown): unknown {
  if (!isRecord(data)) return undefined;
  const k = Object.keys(data)[0];
  return k === undefined ? undefined : data[k];
}

function parseDefault<T>(data: unknown, options: GraphQLSourceOptions<T>): DataSourceResult<T> {
  let container: unknown;
  let rows: unknown;
  if (options.rowsPath) rows = at(data, options.rowsPath);
  else {
    container = firstField(data);
    if (Array.isArray(container)) rows = container;
    else if (isRecord(container)) {
      rows = container.nodes ?? container.items ?? container.rows;
      if (!rows && Array.isArray(container.edges))
        rows = (container.edges as unknown[]).map((e) => (isRecord(e) ? e.node : undefined));
    }
  }
  if (!Array.isArray(rows))
    throw new AdapterError('[gridnova] graphqlSource: no rows in the answer', 200, data);
  // the server's rows, taken as the grid's (renamed fields are moved by the caller)
  const result: DataSourceResult<T> = { rows: rows as T[] };
  const box = isRecord(container) && !Array.isArray(container) ? container : undefined;
  const count = options.countPath
    ? at(data, options.countPath)
    : box
      ? (box.totalCount ?? box.total ?? box.count)
      : undefined;
  if (typeof count === 'number') result.rowCount = count;
  const totals = options.totalsPath ? at(data, options.totalsPath) : box?.totals;
  if (isRecord(totals)) result.totals = totals;
  return result;
}

/** Whether a GraphQL answer has `errors` (a non-empty list, or anything with a length). */
function hasErrors(body: unknown): boolean {
  const errors = isRecord(body) ? body.errors : undefined;
  return !!(errors as { length?: unknown } | null | undefined)?.length;
}

/**
 * A `dataSource` over a GraphQL endpoint: the app gives the query and where the rows are; the
 * grid's request goes as variables. `save` sends one mutation per changed row.
 */
export function graphqlSource<T = RowData>(options: GraphQLSourceOptions<T>): AdapterSource<T> {
  const fields = new Fields(options);
  const http = new Http(options);

  /** Posts a GraphQL request; `errors` in the answer throw. */
  async function post(
    query: string,
    variables: Record<string, unknown>,
    signal: AbortSignal | undefined,
    read: boolean,
    operationName?: string,
  ): Promise<{ res: Response; body: unknown }> {
    const res = await http.send(
      options.url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ query, variables, ...(operationName ? { operationName } : {}) }),
        signal,
      },
      read,
    );
    return { res, body: await readBody(res) };
  }

  async function read(
    query: string,
    variables: Record<string, unknown>,
    signal?: AbortSignal,
    name?: string,
  ) {
    const { res, body } = await post(query, variables, signal, true, name);
    if (!res.ok || hasErrors(body))
      throw new AdapterError(errorMessage(body) ?? httpText(res), res.status, body);
    return isRecord(body) ? body.data : undefined;
  }

  async function getRows(params: DataSourceParams): Promise<DataSourceResult<T>> {
    const parts = restParts(params, options, fields);
    const built: GraphQLReadVariables = {
      offset: parts.offset,
      limit: parts.limit,
      sort: parts.sort.map((s) => ({ field: s.field, dir: s.dir === 'desc' ? 'DESC' : 'ASC' })),
      filter: parts.filter,
      search: parts.search,
      groupBy: parts.groupBy,
      aggregates: parts.aggregates,
      parentId: parts.parentId,
      pivot: parts.pivot,
    };
    const variables = options.variables ? options.variables(built, params) : { ...built };
    const data = await read(options.query, variables, params.signal, options.operationName);
    const result = options.parse ? options.parse(data, params) : parseDefault(data, options);
    return { ...result, rows: result.rows.map((r) => fields.fromServer<T>(r)) };
  }

  async function getFilterValues(colId: string, opts: { signal?: AbortSignal } = {}) {
    if (!options.valuesQuery)
      throw new AdapterError('[gridnova] graphqlSource needs `valuesQuery` for filter values');
    const f = fields.get(colId);
    const data = await read(options.valuesQuery, { field: f.name }, opts.signal);
    const list = firstField(data);
    return Array.isArray(list)
      ? list.map((v: unknown) => (isRecord(v) ? (v.value ?? getPath(v, f.name)) : v))
      : [];
  }

  function variablesOf(op: SaveOperation<T>): Record<string, unknown> {
    if (options.mutations?.variables) return options.mutations.variables(op);
    const values = Object.values(op.key);
    const key = values.length === 1 ? values[0] : op.key;
    if (op.kind === 'insert') return { input: op.body };
    if (op.kind === 'delete') return { key };
    return { key, input: op.body };
  }

  async function send(ops: SaveOperation<T>[]) {
    const texts = saveTexts(options);
    return runOps(ops, options.concurrency ?? 4, async (op): Promise<SaveOutcome<T>> => {
      const mutation = options.mutations?.[op.kind];
      if (!mutation)
        throw new Error(`[gridnova] graphqlSource needs \`mutations.${op.kind}\` to save`);
      let answer: { res: Response; body: unknown };
      try {
        answer = await post(mutation, variablesOf(op), undefined, false);
      } catch {
        return { ok: false, errors: [{ message: texts.network() }] };
      }
      const { res, body } = answer;
      if (!res.ok || hasErrors(body))
        return { ok: false, errors: rowErrors(body, fields, texts.failed(httpText(res))) };
      const saved = firstField(isRecord(body) ? body.data : undefined);
      const values =
        saved && typeof saved === 'object' && !Array.isArray(saved)
          ? fields.fromServer<T>(saved)
          : undefined;
      return values ? { ok: true, values } : { ok: true };
    });
  }

  return { getRows, getFilterValues, save: saveHandler<T>(fields, options, send) };
}
