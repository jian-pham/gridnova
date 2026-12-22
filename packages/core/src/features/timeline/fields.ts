// What the timeline reads from rows and writes back through their columns.
import type { GridCore } from '../../core/GridCore';
import type { Column } from '../../model/ColumnModel';
import type { RowNode, TimelineOptions } from '../../types';
import { getPath, isBlank } from '../../utils/value';

/** The ids of the tasks a row waits for (see `parseLinks`). */
export function predecessorIds(value: unknown): string[] {
  return parseLinks(value).map((l) => l.id);
}

/** The text of a bar: a property of the row, or a function of it. */
export function labelOf<T>(o: TimelineOptions<T>, row: T): string {
  if (typeof o.label === 'function') return o.label(row) ?? '';
  if (!o.label) return '';
  const v = getPath(row, o.label);
  return isBlank(v) ? '' : String(v);
}

/** A task's name for people: its label, else its id. */
export function nameOf<T>(o: TimelineOptions<T>, node: RowNode<T>): string {
  return labelOf(o, node.data) || node.id;
}

/** The column that a field is written through, as `updateRow` finds it. */
export function columnOf<T>(g: GridCore<T>, field: string): Column<T> | undefined {
  return g.dataColumn(field) ?? g.columns.all.find((c) => c.field === field);
}

/** Whether a row's field may be written: a column of it, editable for that row. */
export function writable<T>(g: GridCore<T>, node: RowNode<T>, field: string): boolean {
  const col = columnOf(g, field);
  return !!col && g.isEditable(node, col, -1);
}

/** How a task waits for another: finish to start (the default), start to start, finish to finish, start to finish. */
export type LinkType = 'FS' | 'SS' | 'FF' | 'SF';

/** One task a row waits for, as its `dependsOn` gives it. */
export interface LinkSpec {
  id: string;
  type: LinkType;
  /** Days added to the wait (negative: an overlap). */
  lag: number;
  /** The entry as the row holds it, written back as it was when it is kept. */
  raw: unknown;
}

const TYPES: ReadonlySet<string> = new Set(['FS', 'SS', 'FF', 'SF']);
/** `3`, `3SS`, `3FS+2`, `3FF-1.5d`: a lag needs a type before it, so ids with dashes stay whole. */
const TEXT = /^(.+?)(?:(FS|SS|FF|SF)(?:\s*([+-]\s*\d+(?:\.\d+)?)\s*d?)?)?$/;

/** One entry of `dependsOn`: an id, text with a type and lag, or `{ id, type?, lag? }`. */
export function parseLink(raw: unknown): LinkSpec | null {
  if (raw && typeof raw === 'object' && !Array.isArray(raw) && 'id' in raw) {
    const r = raw as { id: unknown; type?: unknown; lag?: unknown };
    if (isBlank(r.id)) return null;
    const type = String(r.type ?? 'FS').toUpperCase();
    return {
      id: String(r.id).trim(),
      type: (TYPES.has(type) ? type : 'FS') as LinkType,
      lag: Number(r.lag) || 0,
      raw,
    };
  }
  if (isBlank(raw)) return null;
  const m = TEXT.exec(String(raw).trim());
  if (!m) return null;
  return {
    id: m[1].trim(),
    type: (m[2] as LinkType | undefined) ?? 'FS',
    lag: m[3] ? Number(m[3].replace(/\s/g, '')) : 0,
    raw,
  };
}

/** The tasks a row waits for: an array of entries, or text with commas or semicolons (or spaces between ids). */
export function parseLinks(value: unknown): LinkSpec[] {
  if (isBlank(value)) return [];
  const list = Array.isArray(value)
    ? value
    : String(value)
        // a lag written with spaces (`3FS + 2 d`) is one entry
        .replace(/(FS|SS|FF|SF)\s*([+-])\s*(\d)/g, '$1$2$3')
        .replace(/(\d)\s+d\b/g, '$1d')
        .split(/[,;\s]+/);
  const out: LinkSpec[] = [];
  for (const item of list) {
    const spec = parseLink(item);
    if (spec) out.push(spec);
  }
  return out;
}

/** An entry as text: `3`, `3SS`, `3FS+2`. */
export function linkText(spec: Pick<LinkSpec, 'id' | 'type' | 'lag'>): string {
  if (spec.type === 'FS' && !spec.lag) return spec.id;
  return `${spec.id}${spec.type}${spec.lag ? (spec.lag > 0 ? '+' : '') + spec.lag : ''}`;
}
