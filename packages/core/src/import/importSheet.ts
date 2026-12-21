// What importing a sheet needs outside the import module too: `importWorkbook` (excel module)
// reads the headers and options of its sheets the same way.
import type { ImportOptions } from '../types';
import type { ImportCell, XlsxReadSheet } from './readXlsx';
import type { ImportedSheetPlaces } from './fromExcelFormula';

/**
 * The formulas of a sheet imported with `defer`, written once every sheet of the workbook is
 * in its grid (`importWorkbook`): references to other sheets need their places.
 */
export interface PendingFormulas {
  /** Where the file's columns and rows went in this grid's sheet. */
  places: ImportedSheetPlaces;
  /**
   * Writes the sheet's own defined names and its formulas, `sheet` finding the other sheets by
   * their name in the file; `names` are the workbook's names already defined (upper case).
   */
  write(
    sheet: (name: string) => { name: string; places: ImportedSheetPlaces } | null,
    names?: ReadonlySet<string>,
  ): void;
}

/** The options `xlsx: 'full'` stands for, under the ones given beside it. */
export function resolveImportOptions(o: ImportOptions): ImportOptions {
  if (o.xlsx !== 'full') return o;
  return {
    includeNotes: true,
    includeCellFormats: 'full',
    formulas: true,
    merges: true,
    freeze: true,
    names: true,
    protection: true,
    hyperlinks: true,
    richText: true,
    headerRows: 'auto',
    ...o,
  };
}

/**
 * How many lines at the top of `table` are headers: `rows` when it is a number; with
 * `'auto'`, as many as the merged cells at the top take (a cell merged down over the header
 * lines, a group merged across columns has its columns' headers on the line below); else 1.
 */
export function headerLinesOf(
  table: ImportCell[][],
  rows: ImportOptions['headerRows'],
  merges: XlsxReadSheet['merges'] = [],
): number {
  if (typeof rows === 'number') return Math.max(0, Math.min(Math.floor(rows) || 0, table.length));
  if (rows !== 'auto') return 1;
  let lines = 1;
  for (let grew = true; grew;) {
    grew = false;
    for (const m of merges) {
      if (m.row >= lines) continue;
      const group = m.rows === 1 && m.cols > 1 && m.row === lines - 1;
      const end = group ? lines + 1 : m.row + m.rows;
      if (end > lines && end < table.length) {
        lines = end;
        grew = true;
      }
    }
  }
  return lines;
}

/** Each file column's header (the last header line) and the groups above it, outermost first. */
export interface FileHeaders {
  names: ImportCell[];
  groups: string[][];
}

/**
 * The headers of the file's columns over `lines` header lines: a merged cell gives its text
 * to every cell it covers; a group is a merged (or plain) cell above the last line that is
 * not the column's own header merged down.
 */
export function fileHeaders(
  table: ImportCell[][],
  lines: number,
  merges: NonNullable<XlsxReadSheet['merges']>,
): FileHeaders {
  const width = Math.max(0, ...table.slice(0, lines).map((r) => r.length));
  const owner = (r: number, c: number) =>
    merges.find((m) => r >= m.row && r < m.row + m.rows && c >= m.col && c < m.col + m.cols);
  const label = (r: number, c: number): { text: ImportCell; area: unknown } => {
    const m = owner(r, c);
    return m
      ? { text: table[m.row]?.[m.col] ?? null, area: m }
      : { text: table[r]?.[c] ?? null, area: null };
  };
  const names: ImportCell[] = [];
  const groups: string[][] = [];
  for (let c = 0; c < width; c++) {
    const leaf = lines ? label(lines - 1, c) : { text: null, area: null };
    names.push(leaf.text);
    const path: string[] = [];
    const seen = new Set<unknown>([leaf.area]);
    for (let r = 0; r < lines - 1; r++) {
      const l = label(r, c);
      const text = String(l.text ?? '').trim();
      if (!text || (l.area !== null && seen.has(l.area))) continue;
      seen.add(l.area);
      path.push(text);
    }
    groups.push(path);
  }
  return { names, groups };
}
