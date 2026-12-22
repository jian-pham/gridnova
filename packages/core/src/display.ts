// The display grid: everything `gridnova/lite` exports, with no feature module registered.
// Not published yet: it becomes the `gridnova/core` entry once the features left in it are
// modules too (docs/MODULES.md). Until then it is measured (size-budget.json) and checked
// (test/boundaries.test.ts) so that each feature moved out shows. Keep this list in step with
// index.ts: test/lite.test.ts checks every export of the full entry is here or in
// gridnova/modules.

export { createGrid } from './api/createGrid';
export { Grid } from './api/Grid';
export type { AnyGrid, GridApi, GridElements } from './api/Grid';

// extension points
export type { GridPlugin } from './core/plugin';
export type { CellHook, HeaderHook, CellRendererFn } from './core/Registry';
export { DEFAULT_LOCALE_TEXT } from './core/locale';
export type { LocaleText } from './core/locale';
export type {
  RangeChartData,
  RangeChartHandle,
  RangeChartOptions,
  RangeChartType,
  RangeChartSeriesOptions,
  ChartFormat,
  PivotChartOptions,
  PivotChartHandle,
} from './ui/RangeChart';
export { Column } from './model/ColumnModel';
export { builtinEditors } from './editing/editors';

// the grid's own controls, to use with options of your own
export { attachNumberInput, formatNumberForEdit, numberEditor } from './editing/numberInput';
export type { NumberInputOptions, NumberInputHandle } from './editing/numberInput';
export {
  dateEditor,
  dateTimeEditor,
  dateRangeEditor,
  parseDateText,
  parseDateTimeText,
  formatDateText,
} from './editing/dateEditors';
export type { DateEditorOptions } from './editing/dateEditors';
export { timeEditor, parseTimeText } from './editing/timeEditor';
export type { TimeEditorOptions } from './editing/timeEditor';
export { Calendar } from './ui/Calendar';
export type { CalendarOptions } from './ui/Calendar';
export { multiSelectEditor } from './editing/multiSelect';
export type { MultiSelectEditorOptions } from './editing/multiSelect';
export { tagsRenderer, tagValues } from './ui/renderers/tags';
export type { TagsRendererOptions, TagOption } from './ui/renderers/tags';
export {
  treeSelectEditor,
  treeSelectRenderer,
  treeFormatter,
  treeLabel,
  treePath,
} from './editing/treeSelect';
export type { TreeOption, TreeSelectOptions, TreeLabelOptions } from './editing/treeSelect';
export {
  fileEditor,
  fileRenderer,
  fileText,
  filesOf,
  fileOf,
  formatFileSize,
} from './editing/fileInput';
export type {
  FileValue,
  FileUploadContext,
  FileEditorOptions,
  FileRendererOptions,
} from './editing/fileInput';
export { ratingRenderer, ratingEditor } from './ui/renderers/rating';
export type { RatingOptions } from './ui/renderers/rating';
export { sliderEditor, progressRenderer } from './ui/renderers/slider';
export type { SliderOptions, ProgressOptions } from './ui/renderers/slider';
export { imageRenderer, avatarRenderer } from './ui/renderers/media';
export type { ImageOptions, AvatarOptions } from './ui/renderers/media';
export { DEFAULT_KEY_BINDINGS } from './interaction/keys';
export { aggregates } from './model/aggregate';
export {
  BUILTIN_FUNCTIONS,
  isErrorCode,
  rewriteReferences,
  shiftReferences,
  formatReference,
  isValidName,
} from './formula/formula';
export { columnLetter, columnIndex } from './formula/a1';
export type { FormulaFunction, FormulaErrorCode, FormulaReference } from './formula/formula';

// utilities
export { parseFilterText } from './model/filter';
export { parseDelimited, toDelimited } from './export/delimited';
export { editRichText, isRichText, richTextString, richValue } from './utils/richText';
export { exportWorkbook, getWorkbookBytes, getWorkbookBytesAsync } from './api/workbook';
export type { WorkbookSheet } from './api/workbook';
export { createWorkbook, linkSheets, Workbook, SheetLinker } from './api/workbookView';
export type {
  WorkbookOptions,
  WorkbookSheetSpec,
  WorkbookSheetInfo,
  WorkbookEvents,
} from './api/workbookView';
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
} from './export/xlsx';

// feature modules
export { registerModules } from './core/modules';
export type { GridModule, GridModuleName } from './core/modules';

export * from './types';
