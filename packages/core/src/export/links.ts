import { Column, type ColumnModel } from '../model/ColumnModel';
import { formulaRuntime } from '../formula/host';
import { isBlank } from '../utils/value';
import type { GridCore } from '../core/GridCore';
import { safeUrl } from '../utils/url';

export { safeUrl };

/** A cell that links somewhere: the checked address and the text the cell shows. */
export interface CellLink {
  url: string;
  label: string;
}

const HEAD = /^\s*HYPERLINK\s*\(/i;
/** Whether a formula (without `=`) is a HYPERLINK call as a whole, by its text. */
const isLinkFormula = new Map<string, boolean>();

/** Whether `formula` (without the `=`) is one HYPERLINK call, not a part of a larger formula. */
export function isHyperlinkFormula(formula: string): boolean {
  if (!HEAD.test(formula)) return false;
  let known = isLinkFormula.get(formula);
  if (known === undefined) {
    try {
      const node = formulaRuntime().parseFormula(formula);
      known = node.t === 'call' && node.name.toUpperCase() === 'HYPERLINK' && node.args.length > 0;
    } catch {
      known = false;
    }
    if (isLinkFormula.size > 2000) isLinkFormula.clear();
    isLinkFormula.set(formula, known);
  }
  return known;
}

/** The formula (without `=`) of a cell, from the column's `formula` or one typed in. */
export function formulaOf<T>(col: Column<T>, row: T): string | undefined {
  if (col.def.formula !== undefined) return col.def.formula;
  const raw = col.getRaw(row);
  return col.isFormulaText(raw) ? raw.slice(1) : undefined;
}

/**
 * The link of a cell: a `renderer: 'link'` column's value, or a cell whose formula is a
 * `HYPERLINK(url, label)` call. Null when there is none or the address is not safe.
 */
export function cellLink<T>(
  columns: ColumnModel<T>,
  col: Column<T>,
  row: T,
  value: unknown = col.getValue(row),
): CellLink | null {
  const formula = formulaOf(col, row);
  if (formula !== undefined && isHyperlinkFormula(formula)) {
    // the first argument, worked out on a scratch column: the cell's own result stays cached
    const text = 'CHOOSE(1,' + formula.replace(HEAD, '');
    let url: unknown;
    try {
      url = columns.evaluate(new Column<T>({}, '__link', []), text, row);
    } catch {
      return null;
    }
    const safe = safeUrl(url);
    return safe ? { url: safe, label: isBlank(value) ? safe : String(value) } : null;
  }
  if (col.def.renderer !== 'link') return null;
  const safe = safeUrl(value);
  if (!safe) return null;
  const label = col.def.link?.label;
  const text = typeof label === 'function' ? label(value as string, row) : label;
  return { url: safe, label: isBlank(text) ? safe : String(text) };
}

/**
 * Whether the grid shows a column's cells as links: `renderer: 'link'` (unless a renderer is
 * registered under that name), or a formula column with no renderer of its own.
 */
export function linkable<T>(g: GridCore<T>, col: Column<T>): boolean {
  const own = col.def.renderer;
  if (own === 'link') return !g.registry.renderers.has('link');
  return own === undefined && (col.def.formula !== undefined || !!col.def.formulas);
}

/**
 * Opens the link of a cell in a new tab, after `beforeLinkOpen` (cancelable). False when the
 * cell has no safe link, so the key or click that asked keeps its usual meaning.
 */
export function openCellLink<T>(g: GridCore<T>, rowIndex: number, colIndex: number): boolean {
  const node = g.display.rows[rowIndex];
  const col = g.columns.displayed[colIndex];
  if (!node || node.group || !col || !col.isData) return false;
  if (!linkable(g, col)) return false;
  const link = cellLink(g.columns, col, node.data);
  if (!link) return false;
  if (!g.events.ask('beforeLinkOpen', { url: link.url, rowId: node.id, colId: col.colId }))
    return true;
  window.open(link.url, '_blank', 'noopener,noreferrer');
  return true;
}
