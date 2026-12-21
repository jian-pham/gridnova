// gridnova/modules/sheet: the spreadsheet's changes to the sheet itself.
import type { GridModule } from '../core/modules';
import { SheetEditing } from '../features/sheet/SheetEditing';

/**
 * Spreadsheet editing of the sheet: `insertColumn`, `removeColumn`, `insertRow`,
 * `insertRows` and their menu items, with formulas following the cells (also when rows are
 * added or deleted, here or by the server, and for cells cut from another workbook sheet).
 * `spreadsheet` mode needs it. `gridnova` and `gridnova/lite` register it.
 */
export const sheetModule: GridModule<'sheet'> = {
  name: 'sheet',
  create: (core) => new SheetEditing(core),
};
