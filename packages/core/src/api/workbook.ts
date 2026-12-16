/* eslint-disable @typescript-eslint/no-explicit-any */
import type { ExportOptions } from '../types';
import type { Grid } from './Grid';
import { buildWorkbook, XLSX_MIME } from '../export/xlsx';
import { downloadBlob } from '../ui/elements';

/** One sheet of `exportWorkbook`: a grid, the sheet's name and the grid's export options. */
export interface WorkbookSheet {
  grid: Grid<any>;
  /** Default `Sheet1`, `Sheet2`, ... Names are made unique and cut to Excel's 31 characters. */
  sheetName?: string;
  /** What to export from this grid, as for `exportExcel` (`fileName` is ignored). */
  options?: ExportOptions;
}

/** .xlsx bytes with each grid as a sheet, in order. */
export function getWorkbookBytes(sheets: WorkbookSheet[]): Uint8Array {
  return buildWorkbook(
    sheets.map((s, i) =>
      s.grid.getExcelSheet({
        ...s.options,
        sheetName: s.sheetName ?? s.options?.sheetName ?? `Sheet${i + 1}`,
      }),
    ),
  );
}

/** Downloads one .xlsx file with each grid as a sheet, in order. */
export function exportWorkbook(sheets: WorkbookSheet[], options: { fileName?: string } = {}): void {
  const blob = new Blob([getWorkbookBytes(sheets) as BlobPart], { type: XLSX_MIME });
  const name = options.fileName ?? 'export';
  downloadBlob(blob, name.toLowerCase().endsWith('.xlsx') ? name : `${name}.xlsx`);
}
