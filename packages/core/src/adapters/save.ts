import { DEFAULT_LOCALE_TEXT, fillText } from '../core/locale';
import type { SaveHandler, SaveResponse, SaveRow } from '../types';
import { dayText, getPath, setPath, typeOfValue, type Fields } from './fields';
import { errorMessage, isRecord } from './http';
import type { AdapterOptions, SaveOperation, SaveOutcome } from './types';

const KIND = { I: 'insert', U: 'update', D: 'delete' } as const;

/** The key field ids of the options. */
export function keyFields<T>(options: AdapterOptions<T>): string[] {
  const k = options.key ?? 'id';
  return Array.isArray(k) ? k : [k];
}

/** Texts of the save errors an adapter writes itself. */
export function saveTexts<T>(options: AdapterOptions<T>) {
  const t = options.localeText ?? {};
  return {
    failed: (status: number | string) =>
      fillText(t.saveRequestFailed ?? DEFAULT_LOCALE_TEXT.saveRequestFailed, {
        status: String(status),
      }),
    network: () => t.saveNetworkFailed ?? DEFAULT_LOCALE_TEXT.saveNetworkFailed,
    notApplied: () => t.saveNotApplied ?? DEFAULT_LOCALE_TEXT.saveNotApplied,
  };
}

/** A value as a body carries it: dates as ISO text, a `date` field's dates as their day. */
function bodyValue(value: unknown, type: string | undefined): unknown {
  if (value instanceof Date) return type === 'date' ? dayText(value) : value.toISOString();
  return value;
}

/** The operation for one changed row: its id, key and the body to send. */
export function operation<T>(
  row: SaveRow<T>,
  fields: Fields,
  options: AdapterOptions<T>,
): SaveOperation<T> {
  const kind = KIND[row._status];
  const keys = keyFields(options);
  const key: Record<string, unknown> = {};
  for (const k of keys) key[fields.name(k)] = getPath(row, fields.get(k).path);
  const rowId = String(
    options.getRowId
      ? options.getRowId(row)
      : keys.map((k) => String(getPath(row, fields.get(k).path))).join('|'),
  );
  const skip = new Set<string>(['_status', ...(options.readOnlyFields ?? [])]);
  if (kind === 'insert' && options.keyFromServer) keys.forEach((k) => skip.add(k));
  const body: Record<string, unknown> = {};
  const renamed = new Map(
    fields
      .all()
      .filter((f) => f.renamed)
      .map((f) => [f.path, f]),
  );
  for (const [prop, value] of Object.entries(row as object)) {
    if (value === undefined || prop.startsWith('@') || skip.has(prop)) continue;
    const f = renamed.get(prop) ?? fields.get(prop);
    if (skip.has(f.colId)) continue;
    setPath(body, renamed.has(prop) ? f.name : prop, bodyValue(value, f.type));
  }
  return { kind, row, rowId, key, body };
}

/** The type a key field's literal is written as. */
export function keyType(fields: Fields, name: string, value: unknown) {
  const colId = fields.colIdOf(name) ?? name;
  return fields.get(colId).type ?? typeOfValue(value);
}

/**
 * Errors of a failed request, on the row's cells where the body names fields: OData
 * (`error.details[].target`), validation problem details (`errors: { Field: [msg] }`), a list
 * of `{ field | path | property | target, message }`, GraphQL `extensions.field`. Otherwise
 * one error on the row, with the server's message or `fallback`.
 */
export function rowErrors(
  body: unknown,
  fields: Fields,
  fallback: string,
): Array<{ colId?: string; message: string }> {
  const out: Array<{ colId?: string; message: string }> = [];
  const colOf = (target: unknown): string | undefined => {
    if (typeof target !== 'string' || !target) return undefined;
    const direct = fields.colIdOf(target);
    if (direct) return direct;
    const last = target
      .split(/[./[\]]/)
      .filter(Boolean)
      .pop();
    return last ? fields.colIdOf(last) : undefined;
  };
  const push = (target: unknown, message: unknown) => {
    if (typeof message !== 'string' || !message) return;
    const colId = colOf(target);
    out.push(colId ? { colId, message } : { message });
  };
  /** A field of a part of the body that may be anything. */
  const at = (x: unknown, key: string): unknown => (isRecord(x) ? x[key] : undefined);
  if (isRecord(body)) {
    const e = body.error;
    if (isRecord(e)) {
      for (const d of Array.isArray(e.details) ? (e.details as unknown[]) : [])
        push(at(d, 'target'), at(d, 'message'));
      if (!out.length)
        push(e.target, typeof e.message === 'string' ? e.message : at(e.message, 'value'));
    }
    const errors = body.errors;
    if (!out.length && errors && typeof errors === 'object' && !Array.isArray(errors)) {
      for (const [target, list] of Object.entries(errors))
        for (const m of Array.isArray(list) ? list : [list]) push(target, m);
    }
    if (!out.length && Array.isArray(errors)) {
      for (const x of errors as unknown[]) {
        const path = at(x, 'path');
        const target =
          at(at(x, 'extensions'), 'field') ??
          at(x, 'field') ??
          at(x, 'property') ??
          at(x, 'target') ??
          (typeof path === 'string' ? path : undefined);
        push(target, at(x, 'message'));
      }
    }
  }
  if (!out.length) out.push({ message: errorMessage(body) ?? fallback });
  return out;
}

/** Runs `fn` over the operations, deletes first, then updates, then inserts, `limit` at a time. */
export async function runOps<T, R>(
  ops: SaveOperation<T>[],
  limit: number,
  fn: (op: SaveOperation<T>) => Promise<R>,
): Promise<Map<SaveOperation<T>, R>> {
  const out = new Map<SaveOperation<T>, R>();
  for (const kind of ['delete', 'update', 'insert'] as const) {
    const queue = ops.filter((o) => o.kind === kind);
    const workers = Array.from({ length: Math.max(1, Math.min(limit, queue.length)) }, async () => {
      for (let op = queue.shift(); op; op = queue.shift()) out.set(op, await fn(op));
    });
    await Promise.all(workers);
  }
  return out;
}

interface Applied<T> {
  kind: SaveOperation<T>['kind'];
  /** What was sent: the same body again is not sent again. */
  sent: string;
  values?: Partial<T>;
}

/**
 * A save handler around `send`, which sends the operations and says how each went. When some
 * fail and others went through (REST and GraphQL calls, OData without an atomic batch), the
 * grid keeps every change, so the next save would send the ones that went through again.
 * The handler remembers them instead: a row sent again unchanged is not sent, an insert that
 * went through is sent as an update (by the key the server gave), and a delete that went
 * through is not sent again. A save where everything went through forgets them all.
 */
export function saveHandler<T>(
  fields: Fields,
  options: AdapterOptions<T>,
  send: (ops: SaveOperation<T>[]) => Promise<Map<SaveOperation<T>, SaveOutcome<T>>>,
): SaveHandler<T> {
  const applied = new Map<string, Applied<T>>();
  const keys = keyFields(options);
  /**
   * The values of an answer the row can take: its own fields, the columns', the key and the
   * ETag, so an answer like `{ ok: true }` does not add fields to the row.
   */
  const known = (values: Partial<T>, op: SaveOperation<T>): Partial<T> | undefined => {
    const allowed = new Set<string>(['@odata.etag', ...Object.keys(op.row as object)]);
    for (const f of fields.all()) allowed.add(f.path.split('.')[0]);
    for (const k of keys) allowed.add(fields.get(k).path.split('.')[0]);
    allowed.delete('_status');
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(values as object)) if (allowed.has(k)) out[k] = v;
    return Object.keys(out).length ? (out as Partial<T>) : undefined;
  };
  return async ({ rows }) => {
    const all = rows.map((r) => operation(r, fields, options));
    const toSend: SaveOperation<T>[] = [];
    const done = new Map<string, Partial<T> | undefined>();
    for (const op of all) {
      const before = applied.get(op.rowId);
      const sent = op.kind === 'delete' ? '' : JSON.stringify(op.body);
      if (!before) {
        toSend.push(op);
        continue;
      }
      if (
        op.kind === 'delete'
          ? before.kind === 'delete'
          : before.kind !== 'delete' && before.sent === sent
      ) {
        done.set(op.rowId, before.values);
        continue;
      }
      // it went through before: it exists on the server now, under the key it gave
      const key = { ...op.key };
      for (const k of keys) {
        const v = before.values && getPath(before.values, fields.get(k).path);
        if (v !== undefined) key[fields.name(k)] = v;
      }
      const body = { ...op.body };
      if (op.kind !== 'delete') for (const [n, v] of Object.entries(key)) body[n] ??= v;
      toSend.push({ ...op, kind: op.kind === 'delete' ? 'delete' : 'update', key, body });
    }
    const outcomes = toSend.length ? await send(toSend) : new Map();
    const response: Required<SaveResponse<T>> = { updates: [], errors: [] };
    let failed = false;
    const fresh = new Map<string, Applied<T>>();
    for (const op of toSend) {
      const r = outcomes.get(op) as SaveOutcome<T> | undefined;
      if (r?.ok) {
        const before = applied.get(op.rowId);
        const own = r.values && known(r.values, op);
        const values = own || before?.values ? { ...before?.values, ...own } : undefined;
        fresh.set(op.rowId, {
          kind: op.kind,
          sent: op.kind === 'delete' ? '' : JSON.stringify(op.body),
          values: values as Partial<T> | undefined,
        });
        continue;
      }
      failed = true;
      if (r && 'errors' in r)
        for (const e of r.errors) response.errors.push({ rowId: op.rowId, ...e });
    }
    if (failed) {
      for (const [id, a] of fresh) applied.set(id, a);
      // an atomic batch can fail without naming a row: say so on every row sent
      if (!response.errors.length)
        for (const op of toSend)
          response.errors.push({ rowId: op.rowId, message: saveTexts(options).notApplied() });
      return { errors: response.errors };
    }
    for (const [id, a] of fresh) done.set(id, a.values);
    applied.clear();
    for (const [rowId, values] of done)
      if (values && Object.keys(values).length) response.updates.push({ rowId, values });
    return response.updates.length ? { updates: response.updates } : {};
  };
}
