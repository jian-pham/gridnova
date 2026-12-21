// gridnova/modules/export: CSV export and print, and the base of Excel, PDF and Word export.
import type { GridModule } from '../core/modules';
import { ExportService } from '../features/export/ExportService';

/**
 * Export and print: `exportCsv`, `downloadCsv`, `print`, `printHtml`, and the sheet the
 * Excel, PDF and Word modules write (`exportExcel`, `exportPdf`, `exportWord` need it too).
 * `gridnova` and `gridnova/lite` register it.
 */
export const exportModule: GridModule<'export'> = {
  name: 'export',
  create: (core) => new ExportService(core),
};
