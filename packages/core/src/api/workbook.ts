import type { ExportOptions, RowData } from '../types';
import type { AnyGrid, Grid } from './Grid';
import type { GridCore } from '../core/GridCore';
import { sheetNames, XLSX_MIME } from '../export/xlsx';
import { registeredModule } from '../core/modules';
import type { SheetLayout } from '../export/excelFormula';
import type { WorkbookFormulaLinks } from '../export/workbookLinks';
import { downloadBlob } from '../ui/elements';

/** One sheet of `exportWorkbook`: a grid, the sheet's name and the grid's export options. */
export interface WorkbookSheet {
  /** The grid whose data goes in this sheet. */
  grid: AnyGrid;
  /** Default `Sheet1`, `Sheet2`, ... Names are made unique and cut to Excel's 31 characters. */
  sheetName?: string;
  /** What to export from this grid, as for `exportExcel` (`fileName` is ignored). */
  options?: ExportOptions;
}

const optionsOf = (s: WorkbookSheet, i: number): ExportOptions => ({
  ...s.options,
  sheetName: s.sheetName ?? s.options?.sheetName ?? `Sheet${i + 1}`,
});

/** The grid's core, for its exporter (the class keeps it private to apps). */
const coreOf = (grid: AnyGrid): GridCore<RowData> => (grid as Grid<RowData>)['core'];

/** The Excel module's workbook writer, of the first sheet's grid; throws without the module. */
const writerOf = (sheets: WorkbookSheet[]) =>
  (sheets.length ? coreOf(sheets[0].grid).need('excel') : registeredModule('excel')).buildWorkbook;

/**
 * The sheets of the file to each other, for formulas that read another sheet (`Sheet2!B3`):
 * a linked grid's name in the file and where its cells went, worked out when first needed.
 */
function linksOf(sheets: WorkbookSheet[]): WorkbookFormulaLinks {
  const names = sheetNames(sheets.map((s, i) => optionsOf(s, i).sheetName!));
  const layouts = new Map<number, SheetLayout>();
  return (model) => {
    const i = sheets.findIndex((s) => coreOf(s.grid).columns === model);
    if (i < 0) return null;
    let layout = layouts.get(i);
    if (!layout) {
      layout = coreOf(sheets[i].grid).feature('export').formulaLayout(optionsOf(sheets[i], i));
      layouts.set(i, layout);
    }
    return { name: names[i], layout };
  };
}

/**
 * .xlsx bytes with each grid as a sheet, in order. Image cells keep their address: see
 * `getWorkbookBytesAsync` for `includeImages`. A formula that reads another sheet of the file
 * points to that sheet's cells there. Needs the `export` and `excel` modules on the grids.
 */
export function getWorkbookBytes(sheets: WorkbookSheet[]): Uint8Array {
  const links = linksOf(sheets);
  return writerOf(sheets)(
    sheets.map((s, i) => coreOf(s.grid).feature('export').sheet(optionsOf(s, i), links)),
  );
}

/**
 * `getWorkbookBytes`, with the pictures of each sheet's `includeImages` loaded and placed.
 * Needs the `export` and `excel` modules on the grids.
 */
export async function getWorkbookBytesAsync(sheets: WorkbookSheet[]): Promise<Uint8Array> {
  const links = linksOf(sheets);
  return writerOf(sheets)(
    await Promise.all(
      sheets.map((s, i) => coreOf(s.grid).feature('export').sheetAsync(optionsOf(s, i), links)),
    ),
  );
}

/**
 * Downloads one .xlsx file with each grid as a sheet, in order: at once, unless a sheet's
 * `includeImages` (or `charts`) has pictures to load first. The promise settles when the
 * download started. `options.fileName` (`.xlsx` added) defaults to `'export'`. Needs the
 * `export` and `excel` modules on the grids.
 */
export async function exportWorkbook(
  sheets: WorkbookSheet[],
  options: { fileName?: string } = {},
): Promise<void> {
  // pictures (cells' or charts') load first; native charts need nothing loaded
  const images = sheets.some((s) => s.options?.includeImages || s.options?.charts?.length);
  const bytes = images ? await getWorkbookBytesAsync(sheets) : getWorkbookBytes(sheets);
  const blob = new Blob([bytes as BlobPart], { type: XLSX_MIME });
  const name = options.fileName ?? 'export';
  downloadBlob(blob, name.toLowerCase().endsWith('.xlsx') ? name : `${name}.xlsx`);
}
