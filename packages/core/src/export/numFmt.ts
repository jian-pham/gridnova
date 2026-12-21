import type { Column } from '../model/ColumnModel';

/**
 * The Excel number format of a column's cells: its `numberFormat` for numbers, ISO for dates.
 * Also used for the copied HTML (`mso-number-format`).
 */
export function columnNumFmt<R>(c: Column<R>): string | undefined {
  return c.type === 'number' ? excelNumFmt(c) : c.type === 'date' ? 'yyyy-mm-dd' : undefined;
}

/** Excel number format matching the column's `numberFormat`. */
function excelNumFmt<R>(col: Column<R>): string | undefined {
  const f = col.def.numberFormat;
  if (!f) return undefined;
  const min = f.minimumFractionDigits ?? 0;
  const max = f.maximumFractionDigits ?? min;
  const decimals = Math.max(min, Math.min(max, 6));
  const base = f.useGrouping === false ? '0' : '#,##0';
  const frac = decimals ? `.${'0'.repeat(decimals)}` : '';
  return f.style === 'percent' ? `0${frac}%` : `${base}${frac}`;
}
