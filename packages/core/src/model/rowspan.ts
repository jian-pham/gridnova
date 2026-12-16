/** For each row of a list: the first and last row of the cell that shows it in one column. */
export interface SpanRuns {
  start: Int32Array;
  end: Int32Array;
}

/**
 * Row spans of one column over `n` rows (`column.rowSpan`). `spanOf(i)` asks how many rows the
 * cell of row `i` covers; `open(i)` says whether row `i` can hold or join a span (data rows,
 * not under a column span). A span is cut at the first row that cannot join it.
 */
export function rowSpanRuns(
  n: number,
  spanOf: (i: number) => number,
  open: (i: number) => boolean,
): SpanRuns {
  const start = new Int32Array(n);
  const end = new Int32Array(n);
  for (let i = 0; i < n;) {
    let last = i;
    if (open(i)) {
      const asked = Math.floor(Number(spanOf(i)) || 1);
      const limit = Math.min(n - 1, i + asked - 1);
      while (last < limit && open(last + 1)) last++;
    }
    for (let j = i; j <= last; j++) {
      start[j] = i;
      end[j] = last;
    }
    i = last + 1;
  }
  return { start, end };
}
