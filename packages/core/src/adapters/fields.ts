import type { ColumnDef, FilterPart, RowData } from '../types';
import type { AdapterOptions, FieldInfo, FieldType } from './types';

/** A column as an adapter uses it: its id, where the row keeps it, and its server side. */
export interface ResolvedField {
  colId: string;
  /** Path in the row (the column's `field`, dots for nesting). */
  path: string;
  /** Server name (dots kept; OData turns them into slashes). */
  name: string;
  /** Whether `name` was given and differs from `path`: rows are renamed both ways. */
  renamed: boolean;
  /** Undefined: read from the value. */
  type?: FieldType;
  /** The column's type in the grid. */
  gridType?: string;
  filterParts?: FilterPart[];
  aggregate?: FieldInfo['aggregate'];
}

const AGGREGATES = ['sum', 'avg', 'min', 'max', 'count'];

/** Every leaf column of a column tree. */
function leaves<T>(columns: ColumnDef<T>[] | undefined, out: ColumnDef<T>[] = []): ColumnDef<T>[] {
  for (const c of columns ?? []) {
    if (c.children?.length) leaves(c.children, out);
    else out.push(c);
  }
  return out;
}

function typeOfColumn(type: string | undefined): FieldType | undefined {
  switch (type) {
    case 'number':
      return 'number';
    case 'date':
      return 'datetime';
    case 'boolean':
      return 'boolean';
    case 'text':
      return 'string';
    default:
      return undefined; // select or unset: from the value
  }
}

/**
 * The fields of an adapter's options, by column id, built once. The row type is read only by
 * the constructor: fields made from any options are the same type.
 */
export class Fields<T = RowData> {
  private readonly byId = new Map<string, ResolvedField>();

  constructor(options: Pick<AdapterOptions<T>, 'columns' | 'fields'>) {
    for (const c of leaves(options.columns)) {
      const colId = c.colId ?? c.field;
      if (!colId) continue;
      const path = c.field ?? colId;
      const aggregate =
        typeof c.aggregate === 'string' && AGGREGATES.includes(c.aggregate)
          ? (c.aggregate as FieldInfo['aggregate'])
          : undefined;
      this.byId.set(colId, {
        colId,
        path,
        name: path,
        renamed: false,
        type: typeOfColumn(c.type),
        gridType: c.type,
        filterParts: c.filter === 'multi' ? c.filterParts : undefined,
        aggregate,
      });
    }
    for (const [colId, info] of Object.entries(options.fields ?? {})) {
      const base = this.get(colId);
      const name = info.name ?? base.name;
      this.byId.set(colId, {
        ...base,
        name,
        renamed: name !== base.path,
        type: info.type ?? base.type,
        filterParts: info.filterParts ?? base.filterParts,
        aggregate: info.aggregate ?? base.aggregate,
      });
    }
  }

  /** A column by id; an unknown id is a field of that name, typed by its values. */
  get(colId: string): ResolvedField {
    return this.byId.get(colId) ?? { colId, path: colId, name: colId, renamed: false };
  }

  /** The server name of a column id. */
  name(colId: string): string {
    return this.get(colId).name;
  }

  all(): ResolvedField[] {
    return [...this.byId.values()];
  }

  /** Columns with an aggregate, for group rows and totals. */
  aggregates(): ResolvedField[] {
    return this.all().filter((f) => f.aggregate);
  }

  /** A column id from a server name (errors name fields); case is ignored when nothing matches exactly. */
  colIdOf(serverName: string): string | undefined {
    const all = this.all();
    const exact = all.find((f) => f.name === serverName || f.colId === serverName);
    if (exact) return exact.colId;
    const lower = serverName.toLowerCase();
    return all.find((f) => f.name.toLowerCase() === lower || f.colId.toLowerCase() === lower)
      ?.colId;
  }

  /** A row from the server, with renamed fields moved to where the grid reads them. */
  fromServer<R>(row: unknown): R {
    const renamed = this.all().filter((f) => f.renamed);
    if (!renamed.length || !row || typeof row !== 'object') return row as R;
    const out: Record<string, unknown> = { ...row };
    for (const f of renamed) {
      const value = getPath(row, f.name);
      if (value === undefined) continue;
      if (!f.name.includes('.') && !f.name.includes('/')) delete out[f.name];
      setPath(out, f.path, value);
    }
    return out as R;
  }
}

/** Reads `a.b.c` (or `a/b/c`) from an object. */
export function getPath(obj: unknown, path: string): unknown {
  if (obj == null) return undefined;
  if (path in Object(obj)) return (obj as Record<string, unknown>)[path];
  let cur: unknown = obj;
  for (const part of path.split(/[./]/)) {
    if (cur == null) return undefined;
    // a step may be a primitive too: its properties read as JavaScript reads them
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

/** Writes `a.b.c` (or `a/b/c`) into an object, making the objects on the way. */
export function setPath(obj: object, path: string, value: unknown): void {
  const parts = path.split(/[./]/);
  let cur = obj as Record<string, unknown>;
  for (let i = 0; i < parts.length - 1; i++) {
    const next = cur[parts[i]];
    cur = cur[parts[i]] = next && typeof next === 'object' ? { ...next } : {};
  }
  cur[parts[parts.length - 1]] = value;
}

/** True for null, undefined, '' and NaN: what the grid calls blank. */
export function isBlank(v: unknown): boolean {
  return v === null || v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v));
}

/** A type from a value, for fields nothing types. */
export function typeOfValue(v: unknown): FieldType {
  if (typeof v === 'number' || typeof v === 'bigint') return 'number';
  if (typeof v === 'boolean') return 'boolean';
  if (v instanceof Date) return 'datetime';
  return 'string';
}

/** A date from a Date, a time stamp or text (`yyyy-mm-dd` is a local day, as in the grid). */
export function toDate(v: unknown): Date | null {
  if (v == null || v === '') return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  if (typeof v === 'number') return new Date(v);
  const s = String(v).trim();
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** A number from a number or text; null when it is not one. */
export function toNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'bigint') return Number(v);
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v.trim());
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** `YYYY-MM-DD` of a date's local day. */
export function dayText(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
