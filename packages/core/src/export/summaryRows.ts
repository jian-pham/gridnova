// The rows of an exported sheet that are not data (group rows, group total rows, the footer
// totals), marked in the file so that importing it leaves them out. The mark is a hidden
// defined name per sheet listing the rows; Excel keeps it through a save and shows nothing.
// Kept apart from the writer so that the reader does not pull the writer in.

/** The name of the mark; a sheet with many such rows has `…2`, `…3` as well. */
export const SUMMARY_ROWS_NAME = '_GridNova_SummaryRows';

/** Excel's longest formula, which a defined name's text must keep under. */
const MAX_FORMULA = 8000;

/**
 * The definitions of the mark for rows `rows` (1-based file rows) of the sheet `sheet`:
 * runs of rows (`'Sheet 1'!$5:$7`), as many names as the length of a formula allows.
 */
export function summaryRowsFormulas(sheet: string, rows: number[]): string[] {
  const quoted = `'${sheet.replace(/'/g, "''")}'`;
  const sorted = [...new Set(rows)].filter((r) => r > 0).sort((a, b) => a - b);
  const runs: string[] = [];
  for (let i = 0; i < sorted.length;) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    runs.push(`${quoted}!$${sorted[i]}:$${sorted[j]}`);
    i = j + 1;
  }
  const out: string[] = [];
  let current = '';
  for (const run of runs) {
    if (current && current.length + 1 + run.length > MAX_FORMULA) {
      out.push(current);
      current = '';
    }
    current = current ? `${current},${run}` : run;
  }
  if (current) out.push(current);
  return out;
}

/** Whether `name` is one of the mark's names (`SUMMARY_ROWS_NAME`, then `…2`, `…3`). */
export function isSummaryRowsName(name: string): boolean {
  return (
    name.toUpperCase().startsWith(SUMMARY_ROWS_NAME.toUpperCase()) &&
    /^\d*$/.test(name.slice(SUMMARY_ROWS_NAME.length))
  );
}

/** The rows (0-based) a definition of the mark lists: `'S'!$5:$7,'S'!$9:$9` → 4, 5, 6, 8. */
export function summaryRowsOf(formula: string): number[] {
  const out: number[] = [];
  for (const m of formula.matchAll(/!\$?(\d+):\$?(\d+)/g)) {
    const from = Number(m[1]);
    const to = Number(m[2]);
    if (!(from > 0) || to < from || to - from > 1_048_576) continue;
    for (let r = from; r <= to; r++) out.push(r - 1);
  }
  return out;
}
