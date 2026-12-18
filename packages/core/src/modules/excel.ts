// gridnova/modules/excel: Excel export and import, and the workbook functions.
import type { GridModule } from '../core/modules';
import { buildWorkbook, buildXlsx } from '../export/xlsx';
import { loadImages } from '../export/images';
import { sheetLayout, toExcelFormula } from '../export/excelFormula';
import { readXlsxSheet } from '../import/readXlsx';
import { fromExcelFormula, fromExcelName, importedPlaces } from '../import/fromExcelFormula';

/**
 * Excel export (`exportExcel`, `getExcelBytes`, `getExcelSheet`, the workbook functions) and
 * import of .xlsx files (`importFile`, `importWorkbook`). Needed with `gridnova/lite` only.
 */
export const excelModule: GridModule<'excel'> = {
  name: 'excel',
  parts: {
    buildXlsx,
    buildWorkbook,
    loadImages,
    sheetLayout,
    toExcelFormula,
    readXlsxSheet,
    fromExcelFormula,
    fromExcelName,
    importedPlaces,
  },
};

export { buildXlsx, buildWorkbook } from '../export/xlsx';
export { readXlsx, readXlsxSheet, readXlsxSheetNames } from '../import/readXlsx';
export type {
  ImportCell,
  XlsxReadFormula,
  XlsxReadName,
  XlsxReadOptions,
  XlsxReadSheet,
} from '../import/readXlsx';
export { importWorkbook } from '../api/importWorkbook';
export type {
  WorkbookImportResult,
  WorkbookImportSheet,
  WorkbookImportTarget,
} from '../api/importWorkbook';
export { loadImages, fetchImage } from '../export/images';
export type { ImageLoader } from '../export/images';
export type {
  XlsxSheet,
  XlsxColumn,
  XlsxCell,
  XlsxFormulaCell,
  XlsxImage,
  XlsxConditionalFormat,
  XlsxConditionalRule,
  XlsxCellIsOperator,
  XlsxDefinedName,
  XlsxChart,
  XlsxChartRange,
  XlsxChartSeries,
} from '../export/xlsx';
