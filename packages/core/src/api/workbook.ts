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

const optionsOf = (s: WorkbookSheet, i: number): ExportOptions => ({
  ...s.options,
  sheetName: s.sheetName ?? s.options?.sheetName ?? `Sheet${i + 1}`,
});

/**
 * .xlsx bytes with each grid as a sheet, in order. Image cells keep their address: see
 * `getWorkbookBytesAsync` for `includeImages`.
 */
export function getWorkbookBytes(sheets: WorkbookSheet[]): Uint8Array {
  return buildWorkbook(sheets.map((s, i) => s.grid.getExcelSheet(optionsOf(s, i))));
}

/** `getWorkbookBytes`, with the pictures of each sheet's `includeImages` loaded and placed. */
export async function getWorkbookBytesAsync(sheets: WorkbookSheet[]): Promise<Uint8Array> {
  return buildWorkbook(
    await Promise.all(sheets.map((s, i) => s.grid.getExcelSheetAsync(optionsOf(s, i)))),
  );
}

/**
 * Downloads one .xlsx file with each grid as a sheet, in order: at once, unless a sheet's
 * `includeImages` has pictures to load first. The promise settles when the download started.
 */
export async function exportWorkbook(
  sheets: WorkbookSheet[],
  options: { fileName?: string } = {},
): Promise<void> {
  const images = sheets.some((s) => s.options?.includeImages);
  const bytes = images ? await getWorkbookBytesAsync(sheets) : getWorkbookBytes(sheets);
  const blob = new Blob([bytes as BlobPart], { type: XLSX_MIME });
  const name = options.fileName ?? 'export';
  downloadBlob(blob, name.toLowerCase().endsWith('.xlsx') ? name : `${name}.xlsx`);
}
