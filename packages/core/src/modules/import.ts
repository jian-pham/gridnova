// gridnova/modules/import: importing CSV, TSV and .xlsx files and tables of rows.
import type { GridModule } from '../core/modules';
import { ImportService } from '../features/import/ImportService';

/**
 * Importing CSV, TSV and .xlsx files and tables of rows (`importFile`, `importRows`, `openImportDialog`). Reading .xlsx needs the excel module too. `gridnova` and `gridnova/lite` register it.
 */
export const importModule: GridModule<'import'> = {
  name: 'import',
  create: (core) => new ImportService(core),
};
