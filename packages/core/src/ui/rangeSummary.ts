import type { CellRange, RangeSummary } from '../types';
import type { GridCore } from '../core/GridCore';
import { isBlank } from '../utils/value';

/** Count, sum, average, min and max of the cells in a range of the current page. */
export function summarize<T>(g: GridCore<T>, range: CellRange | null): RangeSummary {
  const out: RangeSummary = {
    cells: 0,
    count: 0,
    numbers: 0,
    sum: 0,
    avg: null,
    min: null,
    max: null,
  };
  if (!range) return out;
  const cols = g.columns.displayed
    .slice(range.startCol, range.endCol + 1)
    .filter((c) => c.isData && !c.special);
  for (let r = range.startRow; r <= range.endRow; r++) {
    const node = g.display.rows[r];
    if (!node || node.group || node.loading) continue;
    for (const col of cols) {
      out.cells++;
      const v = col.valueOf(node);
      if (isBlank(v)) continue;
      out.count++;
      if (typeof v !== 'number' || !Number.isFinite(v)) continue;
      out.numbers++;
      out.sum += v;
      out.min = out.min === null ? v : Math.min(out.min, v);
      out.max = out.max === null ? v : Math.max(out.max, v);
    }
  }
  if (out.numbers) out.avg = out.sum / out.numbers;
  return out;
}
