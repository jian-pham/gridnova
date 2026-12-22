// Public entry point. Everything exported here is the supported API. It registers every
// feature module, so grids made from here have all features; gridnova/lite (lite.ts) is the
// same grid without them.
import { registerModules } from './core/modules';
import { allModules } from './modules';

registerModules(...allModules);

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
export { pivotChartData } from './ui/RangeChart';
export { createChart } from './ui/Chart';
export type { ChartOptions, ChartHandle, ChartSeries, ChartPoint } from './ui/Chart';
// an event calendar without a grid
export { createCalendar } from './modules/calendar';
export type {
  CalendarDateInput,
  CalendarEvent,
  CalendarEventChange,
  CalendarRange,
  CalendarRangeInfo,
  CalendarSelection,
  CalendarView,
  EventCalendarHandle,
  EventCalendarOptions,
} from './modules/calendar';
export { createKanban } from './features/kanban/Kanban';
export type {
  KanbanOptions,
  KanbanHandle,
  KanbanLane,
  KanbanSwimlane,
  KanbanField,
  KanbanKey,
  KanbanMove,
  KanbanLaneState,
  KanbanCardContext,
} from './features/kanban/types';
export { agentToolsAs } from './services/AgentTools';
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
export { functionNames as formulaFunctionNames } from './formula/functions';
export { columnLetter, columnIndex } from './formula/a1';
export { serverPivot, serverPivotDrillDown, pivotCellId, PivotCache } from './model/pivot';
export type { PivotCacheOptions, ServerPivotOptions } from './model/pivot';
export type { FormulaFunction, FormulaErrorCode, FormulaReference } from './formula/formula';

// utilities
export { parseFilterText } from './model/filter';
export { parseDelimited, toDelimited } from './export/delimited';
export { parseClipboardHtml, toClipboardHtml } from './export/clipboardHtml';
export type { ClipboardHtml, ClipboardHtmlCell } from './export/clipboardHtml';
export type { RunLook } from './utils/richText';
export { editRichText, isRichText, richTextString, richValue } from './utils/richText';
export { buildXlsx, buildWorkbook } from './export/xlsx';
export { exportWorkbook, getWorkbookBytes, getWorkbookBytesAsync } from './api/workbook';
export type { WorkbookSheet } from './api/workbook';
export { createWorkbook, linkSheets, Workbook, SheetLinker } from './api/workbookView';
export type {
  WorkbookOptions,
  WorkbookSheetSpec,
  WorkbookSheetInfo,
  WorkbookEvents,
} from './api/workbookView';
export { readXlsx, readXlsxSheet, readXlsxSheetNames } from './import/readXlsx';
export type {
  ImportCell,
  XlsxReadFormula,
  XlsxReadName,
  XlsxReadOptions,
  XlsxReadSheet,
} from './import/readXlsx';
export { importWorkbook } from './api/importWorkbook';
export type {
  WorkbookImportResult,
  WorkbookImportSheet,
  WorkbookImportTarget,
} from './api/importWorkbook';
export { loadImages, fetchImage } from './export/images';
export type { ImageLoader } from './export/images';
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

// feature modules (registered above; gridnova/lite takes them in `modules`)
export { registerModules } from './core/modules';
export type { GridModule, GridModuleName } from './core/modules';
export {
  allModules,
  excelModule,
  pdfModule,
  wordModule,
  chartsModule,
  pivotModule,
  formulaEngineModule,
  formulaModule,
  clipboardHtmlModule,
  aiModule,
  rowFormModule,
  sidePanelModule,
  toolbarModule,
  groupPanelModule,
  statusBarModule,
  filterBuilderModule,
  columnWidthModule,
  noteEditorModule,
  findModule,
  exportModule,
  sheetModule,
  serverRowsModule,
  lazyTreeModule,
  responsiveModule,
  alignedGridsModule,
  flashModule,
  importModule,
  liveViewportModule,
  filterMenuModule,
  editorsModule,
  renderersModule,
} from './modules';

export * from './types';
