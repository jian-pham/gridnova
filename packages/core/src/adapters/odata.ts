import type { DataSourceParams, DataSourceResult, RowData } from '../types';
import { dayText, Fields, getPath, toDate, toNumber, type ResolvedField } from './fields';
import { requestFilter } from './filterTree';
import { AdapterError, Http, httpText, isRecord, readBody } from './http';
import { keyType, rowErrors, runOps, saveHandler, saveTexts } from './save';
import type {
  AdapterOptions,
  AdapterSource,
  FieldType,
  FilterLeaf,
  FilterNode,
  SaveOperation,
  SaveOutcome,
} from './types';

/** `odataSource` options. */
export interface ODataSourceOptions<T> extends AdapterOptions<T> {
  /** The entity set's URL: `https://host/odata/Orders`. */
  url: string;
  /**
   * Asks for `$count=true`, so the grid knows the row count.
   * @defaultValue true
   */
  count?: boolean;
  /**
   * Writes an `in` list as `in (…)` (OData 4.01) rather than `eq … or eq …`.
   * @defaultValue false
   */
  useIn?: boolean;
  /** `$select`: column ids (or server names) to ask for. */
  select?: string[];
  /** `$expand`, as written. */
  expand?: string;
  /** Other query options sent with every read (`{ 'sap-client': '100' }`). */
  query?: Record<string, string>;
  /**
   * Also asks for the footer totals of the aggregate columns (`$apply=aggregate(…)`).
   * @defaultValue false
   */
  totals?: boolean;
  /**
   * Where a group row carries its row count (`$count as …`), for `getChildCount`.
   * @defaultValue '__count'
   */
  countField?: string;
  /** Saves in one `$batch` request: `'json'` (OData 4.01; also `true`) or `'multipart'` (4.0). Default: one request per row. */
  batch?: boolean | 'json' | 'multipart';
  /** The `$batch` URL. Default: the service root (the URL without its entity set) and `/$batch`. */
  batchUrl?: string;
  /**
   * A batch is one change set: all of it is applied or none.
   * @defaultValue true
   */
  atomic?: boolean;
  /**
   * How an update is sent (`PATCH`: the changed row's fields).
   * @defaultValue 'PATCH'
   */
  updateMethod?: 'PATCH' | 'PUT';
  /**
   * Requests sent at once when saving without a batch.
   * @defaultValue 4
   */
  concurrency?: number;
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

/** The `value` list of an OData answer, or none. */
function listOf(body: unknown): unknown[] {
  return isRecord(body) && Array.isArray(body.value) ? (body.value as unknown[]) : [];
}

/** Annotations (`@odata.context`, …) left out of a row; the ETag kept. */
function cleanRow(row: unknown): unknown {
  if (!row || typeof row !== 'object') return row;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (k.startsWith('@') && k !== '@odata.etag') continue;
    if (k.indexOf('@') > 0) continue; // property annotations: name@odata.type
    out[k] = v;
  }
  return out;
}

// ------------------------------------------------------------------ saves

/** `(5)`, `('a''b')` or `(OrderId=5,Line=2)`. */
function keySegment(op: SaveOperation<unknown>, fields: Fields): string {
  const entries = Object.entries(op.key);
  const lit = (name: string, v: unknown) => {
    if (v === undefined || v === null || v === '')
      throw new AdapterError(`[gridnova] the row ${op.rowId} has no key ${name}`);
    return encodeURIComponent(odataLiteral(v, keyType(fields, name, v))).replace(/%27/g, "'");
  };
  if (entries.length === 1) return `(${lit(entries[0][0], entries[0][1])})`;
  return `(${entries.map(([n, v]) => `${odataName(n)}=${lit(n, v)}`).join(',')})`;
}

interface PlannedRequest {
  method: string;
  /** Relative to the entity set's URL: `''` or `(5)`. */
  path: string;
  headers: Record<string, string>;
  body?: unknown;
}

function plan(
  op: SaveOperation<unknown>,
  fields: Fields,
  options: Pick<ODataSourceOptions<unknown>, 'updateMethod'>,
) {
  const etag = (op.row as RowData)['@odata.etag'];
  const headers: Record<string, string> = {};
  if (etag && op.kind !== 'insert') headers['If-Match'] = String(etag);
  if (op.kind === 'insert')
    return {
      method: 'POST',
      path: '',
      headers: { ...headers, 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: op.body,
    };
  const path = keySegment(op, fields);
  if (op.kind === 'delete') return { method: 'DELETE', path, headers };
  return {
    method: options.updateMethod ?? 'PATCH',
    path,
    headers: { ...headers, 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: op.body,
  };
}

/** How one response of a save went. */
function outcome<T>(
  status: number,
  body: unknown,
  fields: Fields,
  options: AdapterOptions<T>,
  statusText = '',
): SaveOutcome<T> {
  if (status >= 200 && status < 300) {
    const values =
      body && typeof body === 'object' ? fields.fromServer<T>(cleanRow(body)) : undefined;
    return values && Object.keys(values).length ? { ok: true, values } : { ok: true };
  }
  if (status === 424) return { ok: false, skipped: true };
  const fallback = saveTexts(options).failed(httpText({ status, statusText }));
  return { ok: false, errors: rowErrors(body, fields, fallback) };
}

const CRLF = '\r\n';

/** A multipart/mixed `$batch` body: one change set when atomic, else one part per request. */
function multipartBody(requests: PlannedRequest[], entitySet: string, atomic: boolean) {
  const id = Math.random().toString(36).slice(2);
  const batch = `batch_${id}`;
  const changeset = `changeset_${id}`;
  const part = (r: PlannedRequest, i: number) =>
    [
      'Content-Type: application/http',
      'Content-Transfer-Encoding: binary',
      `Content-ID: ${i + 1}`,
      '',
      `${r.method} ${entitySet}${r.path} HTTP/1.1`,
      ...Object.entries(r.headers).map(([k, v]) => `${k}: ${v}`),
      '',
      r.body === undefined ? '' : JSON.stringify(r.body),
    ].join(CRLF);
  let body: string;
  if (atomic) {
    const inner = requests.map((r, i) => `--${changeset}${CRLF}${part(r, i)}`).join(CRLF);
    body =
      `--${batch}${CRLF}Content-Type: multipart/mixed; boundary=${changeset}${CRLF}${CRLF}` +
      `${inner}${CRLF}--${changeset}--${CRLF}--${batch}--${CRLF}`;
  } else {
    body =
      requests.map((r, i) => `--${batch}${CRLF}${part(r, i)}`).join(CRLF) +
      `${CRLF}--${batch}--${CRLF}`;
  }
  return { body, contentType: `multipart/mixed; boundary=${batch}` };
}

interface BatchResponse {
  id?: string;
  status: number;
  statusText?: string;
  body: unknown;
}

function boundaryOf(contentType: string | null): string | undefined {
  const m = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType ?? '');
  return m ? (m[1] ?? m[2]) : undefined;
}

/** Splits a head (header lines) from what follows the first empty line. */
function splitHead(text: string): [Record<string, string>, string, string] {
  const m = /\r?\n\r?\n/.exec(text);
  const head = m ? text.slice(0, m.index) : text;
  const rest = m ? text.slice(m.index + m[0].length) : '';
  const lines = head.split(/\r?\n/);
  const headers: Record<string, string> = {};
  let first = '';
  lines.forEach((line, i) => {
    const c = line.indexOf(':');
    if (c > 0 && !/^HTTP\//i.test(line))
      headers[line.slice(0, c).trim().toLowerCase()] = line.slice(c + 1).trim();
    else if (i === 0) first = line;
  });
  return [headers, rest, first];
}

/** The responses in a multipart `$batch` answer, change sets opened. */
export function parseMultipart(text: string, boundary: string): BatchResponse[] {
  const out: BatchResponse[] = [];
  const parts = text.split(
    new RegExp(`--${boundary.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:--)?`),
  );
  for (const raw of parts) {
    const part = raw.replace(/^\r?\n/, '');
    if (!part.trim()) continue;
    const [mime, content] = splitHead(part);
    const type = mime['content-type'] ?? '';
    if (/^multipart\/mixed/i.test(type)) {
      const inner = boundaryOf(type);
      if (inner) out.push(...parseMultipart(content, inner));
      continue;
    }
    const [, body, statusLine] = splitHead(content);
    const m = /^HTTP\/[\d.]+\s+(\d{3})\s*(.*)$/i.exec(statusLine.trim());
    if (!m) continue;
    const trimmed = body.trim();
    let parsed: unknown = trimmed || undefined;
    try {
      parsed = trimmed ? JSON.parse(trimmed) : undefined;
    } catch {
      // text body
    }
    out.push({ id: mime['content-id'], status: Number(m[1]), statusText: m[2], body: parsed });
  }
  return out;
}

// ------------------------------------------------------------------ the source

/**
 * A `dataSource` over an OData v4 entity set: sort, filters, the filter builder, paging,
 * counts, group rows (`$apply`) and tree levels are sent as OData query options. `save`
 * sends the changes as OData requests or one `$batch`.
 *
 * ```ts
 * const orders = odataSource({ url: '/odata/Orders', columns, key: 'Id' });
 * createGrid(el, { columns, dataSource: orders, onSave: orders.save, getRowId: (r) => r.Id });
 * ```
 */
export function odataSource<T = RowData>(options: ODataSourceOptions<T>): AdapterSource<T> {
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
    const rows = listOf(body).map((r) => {
      const row = cleanRow(r);
      if (groupField) {
        // a grouped answer's rows are objects (`in` throws for anything else, as it did)
        const grouped = row as Record<string, unknown>;
        for (const [a, colId] of aliases)
          if (a !== colId && a in grouped) {
            grouped[colId] = grouped[a];
            delete grouped[a];
          }
      }
      return fields.fromServer<T>(row);
    });
    const result: DataSourceResult<T> = { rows };
    const count = isRecord(body) ? body['@odata.count'] : undefined;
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
    const row = listOf(body)[0];
    if (!isRecord(row)) return undefined;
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
    return listOf(body).map((r) => getPath(r, f.name));
  }

  async function sendEach(ops: SaveOperation<T>[]) {
    const texts = saveTexts(options);
    return runOps(ops, options.concurrency ?? 4, async (op): Promise<SaveOutcome<T>> => {
      let r: PlannedRequest;
      try {
        r = plan(op as SaveOperation<unknown>, fields, options);
      } catch (error) {
        return { ok: false, errors: [{ message: (error as Error).message }] };
      }
      let res: Response;
      try {
        res = await http.send(url + r.path, {
          method: r.method,
          headers: { ...accept, ...r.headers },
          body: r.body === undefined ? undefined : JSON.stringify(r.body),
        });
      } catch {
        return { ok: false, errors: [{ message: texts.network() }] };
      }
      return outcome(res.status, await readBody(res), fields, options, res.statusText);
    });
  }

  async function sendBatch(ops: SaveOperation<T>[]) {
    const out = new Map<SaveOperation<T>, SaveOutcome<T>>();
    const texts = saveTexts(options);
    const planned: Array<[SaveOperation<T>, PlannedRequest]> = [];
    for (const op of ops) {
      try {
        planned.push([op, plan(op as SaveOperation<unknown>, fields, options)]);
      } catch (error) {
        out.set(op, { ok: false, errors: [{ message: (error as Error).message }] });
      }
    }
    if (out.size || !planned.length) {
      // a row that cannot be sent stops an atomic batch before it goes
      for (const [op] of planned) out.set(op, { ok: false, skipped: true });
      return out;
    }
    // deletes, then updates, then inserts, as without a batch
    const order = { delete: 0, update: 1, insert: 2 };
    planned.sort((a, b) => order[a[0].kind] - order[b[0].kind]);
    const atomic = options.atomic !== false;
    const entitySet = url.slice(url.lastIndexOf('/') + 1);
    const batchUrl = options.batchUrl ?? `${url.slice(0, url.lastIndexOf('/'))}/$batch`;
    const multipart = options.batch === 'multipart';
    let res: Response;
    try {
      if (multipart) {
        const { body, contentType } = multipartBody(
          planned.map((p) => p[1]),
          entitySet,
          atomic,
        );
        res = await http.send(batchUrl, {
          method: 'POST',
          headers: { 'Content-Type': contentType, Accept: 'multipart/mixed' },
          body,
        });
      } else {
        const requests = planned.map(([, r], i) => ({
          id: String(i + 1),
          method: r.method,
          url: `${entitySet}${r.path}`,
          headers: r.headers,
          ...(r.body === undefined ? {} : { body: r.body }),
          ...(atomic ? { atomicityGroup: 'changes' } : {}),
        }));
        res = await http.send(batchUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...accept },
          body: JSON.stringify({ requests }),
        });
      }
    } catch {
      for (const [op] of planned)
        out.set(op, { ok: false, errors: [{ message: texts.network() }] });
      return out;
    }
    let responses: BatchResponse[] = [];
    if (multipart && res.ok) {
      const boundary = boundaryOf(res.headers.get('Content-Type'));
      responses = boundary ? parseMultipart(await res.text(), boundary) : [];
    } else {
      const body = await readBody(res);
      if (!res.ok) {
        // the batch as a whole was refused
        for (const [op] of planned)
          out.set(op, outcome(res.status, body, fields, options, res.statusText));
        return out;
      }
      // a JSON batch answer: `{ responses: [{ id, status, headers, body }] }`
      responses =
        isRecord(body) && Array.isArray(body.responses) ? (body.responses as BatchResponse[]) : [];
    }
    const byId = new Map(responses.filter((r) => r.id != null).map((r) => [String(r.id), r]));
    const failedAll =
      responses.length < planned.length ? responses.find((r) => r.status >= 400) : undefined;
    planned.forEach(([op], i) => {
      const r = byId.get(String(i + 1)) ?? (failedAll ? undefined : responses[i]);
      if (r) out.set(op, outcome(r.status, r.body, fields, options, r.statusText));
      else if (failedAll && failedAll.id != null) out.set(op, { ok: false, skipped: true });
      else if (failedAll)
        // a change set that failed answers once for all its requests, naming none
        out.set(
          op,
          outcome(failedAll.status, failedAll.body, fields, options, failedAll.statusText),
        );
      else out.set(op, { ok: false, errors: [{ message: texts.notApplied() }] });
    });
    return out;
  }

  const save = saveHandler<T>(fields, options, (ops) =>
    options.batch ? sendBatch(ops) : sendEach(ops),
  );
  return { getRows, save, getFilterValues };
}
