// Timeline columns (`renderer: 'timeline'`) in exports: their cells have no value of their
// own, so a file gets each row's dates as text (CSV, Excel, Word) and, where it can draw
// (Excel, PDF, print), the bar, placed on an axis over the rows exported.
import type { Column, DrawnCell, GridCore, RowNode } from 'gridnova/internal';
import { spanOf, spanRange, spanText } from '../days';

/** Colours a print page or a PDF can take as they are: hex, `rgb()`, or a name. */
const SAFE_COLOR = /^(#[0-9a-f]{3,8}|rgba?\(\s*[\d.%\s,/]+\)|[a-z]{3,20})$/i;

/** A row's cell; the axis runs over `rows` (or the column's `from` and `to`), as on screen. */
export function timelineExportCells<T>(
  g: GridCore<T>,
  col: Column<T>,
  rows: readonly RowNode<T>[],
): ((node: RowNode<T>) => DrawnCell) | undefined {
  const o = col.def.timeline;
  if (!o) return undefined;
  const range = spanRange(o, rows);
  const days = range.to - range.from;
  const share = (n: number) => Math.max(0, Math.min(1, (n - range.from) / days));
  return (node) => {
    const span = node.group || node.total ? null : spanOf(o, node);
    if (!span) return { text: '', bar: null };
    const text = spanText(span, g.opts.locale);
    if (span.end < range.from || span.start > range.to) return { text, bar: null };
    const raw = typeof o.color === 'function' ? o.color(node.data) : o.color;
    const color = raw && SAFE_COLOR.test(raw.trim()) ? raw.trim() : null;
    return {
      text,
      bar: {
        from: share(span.start),
        to: share(span.end),
        color,
        milestone: span.milestone,
        summary: span.summary,
      },
    };
  };
}
