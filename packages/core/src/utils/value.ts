import type { ColumnType } from '../types';
import { plainValue } from './richText';

/** An object read by key: what `getPath` / `setPath` see of a row. */
type Bag = Record<string, unknown>;

export function getPath(obj: unknown, path: string): unknown {
  if (obj == null) return undefined;
  if (!path.includes('.')) return (obj as Bag)[path];
  let cur: unknown = obj;
  for (const key of path.split('.')) {
    if (cur == null) return undefined;
    cur = (cur as Bag)[key];
  }
  return cur;
}

export function setPath(obj: object, path: string, value: unknown): void {
  if (!path.includes('.')) {
    (obj as Bag)[path] = value;
    return;
  }
  const keys = path.split('.');
  let cur = obj as Bag;
  for (let i = 0; i < keys.length - 1; i++) {
    if (cur[keys[i]] == null || typeof cur[keys[i]] !== 'object') cur[keys[i]] = {};
    cur = cur[keys[i]] as Bag;
  }
  cur[keys[keys.length - 1]] = value;
}

/** Copy deep enough that nested `field` paths keep their old values after an edit. */
export function cloneRow<T>(row: T): T {
  if (row == null || typeof row !== 'object') return row;
  const out = (Array.isArray(row) ? [] : {}) as Bag;
  for (const [k, v] of Object.entries(row)) {
    out[k] =
      v && typeof v === 'object' && !(v instanceof Date) && !Array.isArray(v) ? cloneRow(v) : v;
  }
  return out as T;
}

export function isBlank(v: unknown): boolean {
  return v === null || v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v));
}

export function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  if (isBlank(a) && isBlank(b)) return true;
  return false;
}

export function toDate(v: unknown): Date | null {
  if (v == null || v === '') return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  if (typeof v === 'number') return new Date(v);
  const s = String(v).trim();
  // yyyy-mm-dd is read as a local date, not UTC midnight
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Days between 1899-12-30 and 1970-01-01: day 0 of Excel's 1900 date system. */
const SERIAL_EPOCH = 25569;

/** Excel serial date (1900 date system) of a date, read in local time. */
export function toSerial(d: Date): number {
  const utc = Date.UTC(
    d.getFullYear(),
    d.getMonth(),
    d.getDate(),
    d.getHours(),
    d.getMinutes(),
    d.getSeconds(),
  );
  return utc / 86_400_000 + SERIAL_EPOCH;
}

/** The local date of an Excel serial date (1900 date system). */
export function fromSerial(n: number): Date {
  const utc = new Date(Math.round((n - SERIAL_EPOCH) * 86_400_000));
  return new Date(
    utc.getUTCFullYear(),
    utc.getUTCMonth(),
    utc.getUTCDate(),
    utc.getUTCHours(),
    utc.getUTCMinutes(),
    utc.getUTCSeconds(),
  );
}

export function toNumber(v: unknown): number | null {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isNaN(v) ? null : v;
  const s = String(v).trim().replace(/[\s,]/g, '');
  if (s === '') return null;
  const n = Number(s);
  return Number.isNaN(n) ? null : n;
}

/** Shared collator: creating one per comparison (what `localeCompare` with options does) is very slow. */
export const textCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function compareValues(a: unknown, b: unknown, type: ColumnType | undefined): number {
  // rich text compares by its text
  a = plainValue(a);
  b = plainValue(b);
  const aBlank = isBlank(a);
  const bBlank = isBlank(b);
  if (aBlank || bBlank) return aBlank === bBlank ? 0 : aBlank ? 1 : -1;
  if (type === 'number') return (toNumber(a) ?? 0) - (toNumber(b) ?? 0);
  if (type === 'date') return (toDate(a)?.getTime() ?? 0) - (toDate(b)?.getTime() ?? 0);
  if (type === 'boolean') return (a ? 1 : 0) - (b ? 1 : 0);
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
  return textCollator.compare(String(a), String(b));
}

export function toDateInputValue(v: unknown): string {
  const d = toDate(v);
  if (!d) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Equal for editing purposes: same value, same date, or both blank. */
export function isSame(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  return isBlank(a) && isBlank(b);
}

/** `CSS.escape` where the browser has it; a quoted-attribute-safe fallback elsewhere. */
export function cssEscape(s: string): string {
  return typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(s) : s.replace(/["\\]/g, '\\$&');
}
