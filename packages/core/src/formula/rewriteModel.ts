import type { Column, ColumnModel } from '../model/ColumnModel';
import { rewriteReferences, type FormulaReference } from './formula';

/** Moves a reference, makes it `#REF!`, or leaves it (null). */
export type Rewrite = (ref: FormulaReference) => FormulaReference | '#REF!' | null;

/** A formula without its leading `=`. */
export function strip(formula: string): string {
  const t = String(formula).trim();
  return t.startsWith('=') ? t.slice(1) : t;
}

/** A name's formula (with or without `=`) with its references rewritten; unchanged text kept. */
export function rewriteText(text: string, fn: Rewrite): string {
  const eq = text.trim().startsWith('=') ? '=' : '';
  const body = strip(text);
  const moved = rewriteReferences(body, fn);
  return moved === body ? text : `${eq}${moved}`;
}

/**
 * Rewrites the cell references of a sheet's typed formulas, in its row data. `write` puts a
 * rewritten formula in (default: straight into the row).
 */
export function rewriteModel<R>(
  model: ColumnModel<R>,
  fn: (ref: FormulaReference) => FormulaReference | '#REF!' | null,
  write: (row: R, col: Column<R>, value: string) => void = (row, col, value) =>
    col.setValue(row, value),
): void {
  const cols = model.sheetColumns.filter((c) => c.def.formulas);
  if (!cols.length || !model.sheet) return;
  for (const row of model.sheet.rows()) {
    for (const col of cols) {
      const raw = col.getRaw(row);
      if (!col.isFormulaText(raw)) continue;
      const next = rewriteReferences(raw.slice(1), fn, model.isFieldName);
      if (next !== raw.slice(1)) write(row, col, `=${next}`);
    }
  }
  model.clearFormulaResults();
}
