/** Parses tab- or comma-separated text, including quoted cells with line breaks (Excel clipboard format). */
export function parseDelimited(text: string, sep = '\t'): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let i = 0;
  // Excel adds a trailing line break to copied ranges
  const src = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  while (i < src.length) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        quoted = false;
      } else cell += ch;
      i++;
      continue;
    }
    if (ch === '"' && cell === '') {
      quoted = true;
    } else if (ch === sep) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
    i++;
  }
  row.push(cell);
  rows.push(row);
  return rows;
}

function quote(value: string, sep: string): string {
  return /["\n\r]/.test(value) || value.includes(sep) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function toDelimited(rows: string[][], sep = '\t', eol = '\n'): string {
  return rows.map((r) => r.map((c) => quote(c, sep)).join(sep)).join(eol);
}
