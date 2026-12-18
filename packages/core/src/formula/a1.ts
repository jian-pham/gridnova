/** A cell address of the sheet, 0-based. `row: -1` stands for a whole column (`B:B`). */
export interface CellAddress {
  col: number;
  row: number;
  /** `$` before the column / row: kept when the formula is copied (fill, paste). */
  absCol?: boolean;
  absRow?: boolean;
}

/** Columns go up to XFD (16384), as in Excel. */
export const MAX_COLUMNS = 16384;
const ADDRESS = /^(\$?)([A-Za-z]{1,3})(\$?)(\d+)$/;
const COLUMN = /^(\$?)([A-Za-z]{1,3})$/;

/** Column letters of a 0-based index: 0 → A, 25 → Z, 26 → AA. */
export function columnLetter(index: number): string {
  let n = index + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** 0-based index of column letters (`A` → 0, `AA` → 26), or -1. */
export function columnIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) {
    const c = ch.charCodeAt(0) - 64;
    if (c < 1 || c > 26) return -1;
    n = n * 26 + c;
  }
  return n - 1;
}

/**
 * Reads `B3`, `$B$3`, `b3` (and `B` alone when `columnOnly`) as an address. Null when the text
 * is not one, or past the last column.
 */
export function parseAddress(src: string, columnOnly: boolean): CellAddress | null {
  const m = ADDRESS.exec(src);
  if (m) {
    const col = columnIndex(m[2]);
    const row = Number(m[4]) - 1;
    if (col < 0 || col >= MAX_COLUMNS || row < 0) return null;
    return { col, row, absCol: !!m[1], absRow: !!m[3] };
  }
  if (!columnOnly) return null;
  const c = COLUMN.exec(src);
  if (!c) return null;
  const col = columnIndex(c[2]);
  if (col < 0 || col >= MAX_COLUMNS) return null;
  return { col, row: -1, absCol: !!c[1] };
}

/** `B3` of a 0-based column and row. */
export function formatAddress(col: number, row: number): string {
  return `${columnLetter(col)}${row + 1}`;
}

/**
 * Reads a name box entry: `B3` or a range `A1:C4` (without `$`). Null when it is neither.
 */
export function parseReference(src: string): { from: CellAddress; to: CellAddress } | null {
  const parts = src.trim().replace(/\$/g, '').split(':');
  if (parts.length > 2) return null;
  const from = parseAddress(parts[0], false);
  const to = parts.length === 2 ? parseAddress(parts[1], false) : from;
  if (!from || !to) return null;
  return {
    from: { col: Math.min(from.col, to.col), row: Math.min(from.row, to.row) },
    to: { col: Math.max(from.col, to.col), row: Math.max(from.row, to.row) },
  };
}
