// gridnova/modules/pdf: PDF export.
import type { GridModule } from '../core/modules';
import { buildPdf, loadFonts } from '../export/pdf/pdf';

/** PDF export (`exportPdf`, `getPdfBytes`, `getPdfBytesAsync`). Needed with `gridnova/lite` only. */
export const pdfModule: GridModule<'pdf'> = { name: 'pdf', parts: { buildPdf, loadFonts } };
