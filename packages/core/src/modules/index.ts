// gridnova/modules: every feature module, for `gridnova/lite`. Each one also has an entry
// point of its own (`gridnova/modules/excel`, …), which loads only that module.
import type { GridModule } from '../core/modules';
import { excelModule } from './excel';
import { pdfModule } from './pdf';
import { wordModule } from './word';
import { chartsModule } from './charts';
import { pivotModule } from './pivot';
import { formulaModule } from './formulas';
import { formulaEngineModule } from './formula-engine';
import { clipboardHtmlModule } from './clipboard-html';
import { aiModule } from './ai';
import { rowFormModule } from './row-form';
import { importModule } from './import';
import { findModule } from './find';
import { exportModule } from './export';
import { sheetModule } from './sheet';
import { serverRowsModule } from './server-rows';
import { lazyTreeModule } from './lazy-tree';
import { responsiveModule } from './responsive';
import { alignedGridsModule } from './aligned-grids';
import { flashModule } from './flash';
import { filterBuilderModule } from './filter-builder';
import { columnWidthModule } from './column-width';
import { noteEditorModule } from './note-editor';
import { sidePanelModule } from './side-panel';
import { toolbarModule } from './toolbar';
import { groupPanelModule } from './group-panel';
import { statusBarModule } from './status-bar';
import { liveViewportModule } from './live-viewport';
import { filterMenuModule } from './filter-menu';
import { editorsModule } from './editors';
import { renderersModule } from './renderers';
import { timelineModule } from './timeline';
import { schedulerModule } from './scheduler';

export * from './excel';
export * from './pdf';
export * from './word';
export * from './charts';
export * from './pivot';
export * from './formulas';
export * from './formula-engine';
export * from './clipboard-html';
export * from './ai';
export * from './row-form';
export * from './import';
export * from './find';
export * from './export';
export * from './sheet';
export * from './server-rows';
export * from './lazy-tree';
export * from './responsive';
export * from './aligned-grids';
export * from './flash';
export * from './filter-builder';
export * from './column-width';
export * from './note-editor';
export * from './side-panel';
export * from './toolbar';
export * from './group-panel';
export * from './status-bar';
export * from './live-viewport';
export * from './filter-menu';
export * from './editors';
export * from './renderers';
export * from './timeline';
// not a grid module: an event calendar of its own (createCalendar)
export * from './calendar';
export * from './scheduler';
// a Kanban board without a grid (no module to register)
export * from './kanban';

/** Every feature module: what the `gridnova` entry registers. */
export const allModules: readonly GridModule[] = [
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
  timelineModule,
  schedulerModule,
];
