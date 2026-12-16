import type { ColumnType } from '../types';

/** Rows looked at by `inferTypes: true`. */
export const INFER_SAMPLE = 20;

/** `2024-05-01`, `2024-05-01T10:30`, `2024-05-01 10:30:00Z`, `2024-05-01T10:30:00.000+07:00`. */
const ISO_DATE =
  /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

/**
 * The column type that fits every non-blank value: number (finite numbers), boolean, date
 * (`Date` objects or ISO date strings that parse), else text. Strings of digits stay text:
 * the data is never converted. Undefined when every value is blank.
 */
export function inferType(values: Iterable<unknown>): ColumnType | undefined {
  let found: ColumnType | undefined;
  for (const v of values) {
    if (v === null || v === undefined || v === '') continue;
    let t: ColumnType;
    if (typeof v === 'number') t = Number.isFinite(v) ? 'number' : 'text';
    else if (typeof v === 'boolean') t = 'boolean';
    else if (v instanceof Date) t = Number.isNaN(v.getTime()) ? 'text' : 'date';
    else if (typeof v === 'string' && ISO_DATE.test(v) && !Number.isNaN(Date.parse(v))) t = 'date';
    else t = 'text';
    if (t === 'text') return 'text';
    if (found && found !== t) return 'text';
    found = t;
  }
  return found;
}
