import type { CellFormat, RichTextRun } from '../../types';
import { toArgb } from '../xlsx';
import type { TimelineBar } from '../timelineCells';

/** Horizontal alignment of a column's cells. */
export type PrintAlign = 'left' | 'right' | 'center';

/** One cell as text. `indent` (px) is the tree level indent, set only in the tree column. */
export interface PrintCell {
  text: string;
  indent?: number;
  /** Rows this cell covers (`column.rowSpan`), when more than one. */
  rowSpan?: number;
  /** True for a cell under a row span from a row above: it is drawn by that cell. */
  spanned?: boolean;
  /** The cell's format (`setCellFormat`), only when the export asks for formats. */
  format?: CellFormat;
  /** The address the cell links to (`renderer: 'link'`, HYPERLINK), already checked as safe. */
  link?: string;
  /** A rich text value's runs (checked), whose texts joined are `text`. */
  runs?: RichTextRun[];
  /** A timeline cell's bar, drawn in place of `text` where the file can draw. */
  bar?: TimelineBar;
}

/** A body row: plain data, a group row (bold) or the totals row (bold, rule above). */
export interface PrintRow {
  kind: 'data' | 'group' | 'total';
  cells: PrintCell[];
}

/** The table that `print()` and the PDF export render, already formatted. */
export interface PrintTable {
  /** Width in px as in the grid, and alignment, per column. */
  columns: Array<{ width: number; align: PrintAlign }>;
  /** Header rows, top first; group headers span their columns. */
  header: Array<Array<{ text: string; span?: number }>>;
  rows: PrintRow[];
}

/** A CSS border (`1px solid #000`, `2px dashed red`) as width in px, line and `#rrggbb`. */
export interface PrintBorder {
  width: number;
  style: 'solid' | 'dashed' | 'dotted' | 'double';
  /** `#rrggbb`, or null when the color is not hex or `rgb()` (black is drawn). */
  color: string | null;
}

/** Reads a CSS border shorthand; null for none, hidden or a zero width. */
export function cssBorder(css: string | undefined): PrintBorder | null {
  if (!css) return null;
  let width = 1;
  let style: PrintBorder['style'] = 'solid';
  const rest: string[] = [];
  for (const part of css.trim().split(/\s+(?![^(]*\))/)) {
    const w = /^(\d*\.?\d+)px$/.exec(part);
    if (w) width = Number(w[1]);
    else if (part === 'thin' || part === 'medium' || part === 'thick')
      width = { thin: 1, medium: 2, thick: 3 }[part];
    else if (part === 'none' || part === 'hidden') return null;
    else if (part === 'dashed' || part === 'dotted' || part === 'double') style = part;
    else if (/^(solid|groove|ridge|inset|outset)$/.test(part)) style = 'solid';
    else rest.push(part);
  }
  if (!(width > 0)) return null;
  const argb = toArgb(rest.join(' '));
  return { width, style, color: argb ? `#${argb.slice(2).toLowerCase()}` : null };
}
