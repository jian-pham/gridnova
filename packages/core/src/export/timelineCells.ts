// Timeline columns (`renderer: 'timeline'`) in exports: their cells have no value of their
// own, so a file gets each row's dates as text (CSV, Excel, Word) and, where it can draw
// (PDF, print), the bar, placed on an axis over the rows exported.
import type { Column } from '../model/ColumnModel';
import type { RowNode } from '../types';
import { spanOf, spanRange, spanText } from '../utils/days';
import { schedulerCells } from './schedulerCells';

/** Where a row's bar lies in its cell, as shares of the cell's width (0 to 1). */
export interface TimelineBar {
  from: number;
  to: number;
  /** The bar's colour (`timeline.color`), when it is a safe CSS colour; else the default. */
  color: string | null;
  milestone: boolean;
  /** A tree parent's bar, from its children's dates. */
  summary: boolean;
}

/** A timeline cell in an export: its dates for people, and its bar (none out of range). */
export interface TimelineCell {
  text: string;
  bar: TimelineBar | null;
}

/** The colour exports draw a bar in when the column sets none: the theme's accent. */
export const TIMELINE_COLOR = '#4f46e5';

/** Colours a print page or a PDF can take as they are: hex, `rgb()`, or a name. */
const SAFE_COLOR = /^(#[0-9a-f]{3,8}|rgba?\(\s*[\d.%\s,/]+\)|[a-z]{3,20})$/i;

/**
 * The timeline columns among `cols`, each with a function from a row to its cell. The axis
 * runs over `rows` (or the column's `from` and `to`), as on screen. Scheduler columns
 * (`renderer: 'scheduler'`) come too, as their events' text without a bar.
 */
export function timelineCells<T>(
  cols: readonly Column<T>[],
  rows: readonly RowNode<T>[],
  locale: string | undefined,
): Map<Column<T>, (node: RowNode<T>) => TimelineCell> {
  const out = new Map<Column<T>, (node: RowNode<T>) => TimelineCell>();
  for (const c of cols) {
    const o = c.def.timeline;
    if (c.def.renderer !== 'timeline' || !o) continue;
    const range = spanRange(o, rows);
    const days = range.to - range.from;
    const share = (n: number) => Math.max(0, Math.min(1, (n - range.from) / days));
    out.set(c, (node) => {
      const span = node.group || node.total ? null : spanOf(o, node);
      if (!span) return { text: '', bar: null };
      const text = spanText(span, locale);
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
    });
  }
  for (const [c, text] of schedulerCells(cols, locale))
    out.set(c, (node) => ({ text: text(node), bar: null }));
  return out;
}
