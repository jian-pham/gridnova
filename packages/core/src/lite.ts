// gridnova/lite: the grid without the heavy features (Excel, PDF and Word files, charts,
// pivot, the formula functions, AI hooks, rich clipboard). Those are modules from
// `gridnova/modules`, passed in `modules` or to `registerModules`.
//
// The exports are the display grid's (display.ts). The features that lite has always held
// and that have since become modules (the row form, the bars and panels around the body,
// find, import, …) are registered here, so that apps on lite keep them.
import { registerModules } from './core/modules';
import { rowFormModule } from './modules/row-form';
import { sidePanelModule } from './modules/side-panel';
import { toolbarModule } from './modules/toolbar';
import { groupPanelModule } from './modules/group-panel';
import { statusBarModule } from './modules/status-bar';
import { filterBuilderModule } from './modules/filter-builder';
import { columnWidthModule } from './modules/column-width';
import { noteEditorModule } from './modules/note-editor';
import { findModule } from './modules/find';
import { exportModule } from './modules/export';
import { sheetModule } from './modules/sheet';
import { serverRowsModule } from './modules/server-rows';
import { lazyTreeModule } from './modules/lazy-tree';
import { responsiveModule } from './modules/responsive';
import { alignedGridsModule } from './modules/aligned-grids';
import { flashModule } from './modules/flash';
import { importModule } from './modules/import';
import { liveViewportModule } from './modules/live-viewport';
import { filterMenuModule } from './modules/filter-menu';
import { editorsModule } from './modules/editors';
import { renderersModule } from './modules/renderers';
import { formulaEngineModule } from './modules/formula-engine';

registerModules(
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
  formulaEngineModule,
);

export * from './display';
