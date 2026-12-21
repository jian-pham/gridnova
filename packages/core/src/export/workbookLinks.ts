import type { ColumnModel } from '../model/ColumnModel';
import type { SheetLayout } from './excelFormula';

/**
 * The other sheets of a workbook export, for formulas that read them (`Sheet2!B3`): a linked
 * sheet's name in the file and where its cells went, or null when it is not in the file.
 */
export type WorkbookFormulaLinks = <R>(
  model: ColumnModel<R>,
) => { name: string; layout: SheetLayout } | null;
