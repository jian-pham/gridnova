// Feature modules (docs/MODULES.md). Two kinds, which a module can combine:
// - parts: code a service of the core calls into (file writers and readers, charts, pivot,
//   formula functions, rich clipboard). The core asks for it with `need(name)`.
// - a feature: a service of its own (`create`), made only for grids that have the module,
//   reached with `feature(name)`. Its files live in src/features/<name>/, which the core
//   never imports: the service's type reaches the core through `FeatureServices`, which
//   the feature fills in with a `declare module` of this file. The timeline and the
//   scheduler live in a package of their own (packages/planner), so theirs are written here.
// The `gridnova` entry registers every module of this package; `gridnova/lite` registers those
// it has always held (the row form); the display grid (src/display.ts) registers none.
import type { GridCore } from './GridCore';
import type { DateFactory, EditorFactory, RowData, RowNode } from '../types';
import type { NamedRenderer } from '../ui/sparkline';
import type { Column } from '../model/ColumnModel';
import type { CellRendererResult } from '../types/column';
import type { DrawnCell } from '../export/drawnCells';
import type {
  CellRange,
  PivotChartHandle,
  PivotChartOptions,
  RangeChartData,
  RangeChartHandle,
  RangeChartOptions,
  SchedulerEvent,
  SchedulerOptions,
} from '../types';
import type { FormulaFunction } from '../formula/formula';
import type { LazyContext } from '../formula/functions';

/** Names of the feature modules. */
export type GridModuleName =
  | 'excel'
  | 'pdf'
  | 'word'
  | 'charts'
  | 'pivot'
  | 'formulas'
  | 'formulaEngine'
  | 'clipboardHtml'
  | 'ai'
  | 'rowForm'
  | 'import'
  | 'find'
  | 'export'
  | 'sheet'
  | 'serverRows'
  | 'lazyTree'
  | 'responsive'
  | 'alignedGrids'
  | 'flash'
  | 'filterBuilder'
  | 'columnWidth'
  | 'noteEditor'
  | 'sidePanel'
  | 'toolbar'
  | 'groupPanel'
  | 'statusBar'
  | 'liveViewport'
  | 'filterMenu'
  | 'editors'
  | 'renderers'
  | 'timeline'
  | 'scheduler';

/** The version of the module contract this core speaks. A module of another one is refused. */
export const MODULE_CONTRACT = 1;

/** What the core asks of every feature's service. */
/**
 * What the core asks of every feature's service: the grid's lifecycle, as hooks the core runs
 * for each service that has them. A feature never needs the core to name it.
 */
export interface FeatureService {
  /** The grid is in the page and its handlers listen; the first render comes next. */
  attach?(): void;
  /** After the first render, once a saved state is back. */
  ready?(): void;
  /** Before a full redraw lays the grid out: bars and panels around the body draw themselves. */
  beforeLayout?(): void;
  /** The frame laid itself out: the sizes of the grid's parts are known. */
  laidOut?(): void;
  /** After a redraw of the rows (full or not): the columns have their widths. */
  redrawn?(): void;
  /** After the rows in view were painted, scrolling included. */
  painted?(): void;
  /** `setOptions` is about to apply these options; the grid redraws next. */
  optionsChanging?(options: Readonly<Record<string, unknown>>): void;
  /** `setOptions` applied these options and the grid redrew. */
  optionsChanged?(options: Readonly<Record<string, unknown>>): void;
  /** Runs when the grid is destroyed. */
  destroy?(): void;
}

/** What a module adds to the registries of the grids that have it, by name. */
export interface ModuleContributions {
  /** Cell editors (`editor: 'datetime'`). */
  editors?: Readonly<Record<string, EditorFactory<RowData>>>;
  /** Renderers by name (`renderer: 'rating'`). */
  renderers?: Readonly<Record<string, NamedRenderer>>;
  /**
   * Headers by renderer name: a column whose `renderer` names one, and that has no
   * `headerRenderer` of its own, shows it in its header (the timeline's date scale).
   */
  headers?: Readonly<Record<string, NamedHeader>>;
  /** The grid's own controls, used where the app gives none (`components`). */
  controls?: Readonly<{ date?: DateFactory }>;
  /**
   * Row heights by renderer name: a row is at least as tall as each displayed column of one
   * of these renderers asks (the scheduler's stacked events). Call `heights.invalidate()`
   * when what they read changes.
   */
  rowHeights?: Readonly<Record<string, NamedRowHeight>>;
  /**
   * What exports write for the columns of these renderers, which have no value of their own:
   * a text, and a bar where the file can draw.
   */
  exportCells?: Readonly<Record<string, NamedExportCell>>;
}

/**
 * The height a module's column asks for a row, in pixels, or undefined for the grid's own.
 * Called for every displayed row whenever the grid works out the row positions.
 */
export type NamedRowHeight = <T>(
  g: GridCore<T>,
  col: Column<T>,
  node: RowNode<T>,
) => number | undefined;

/** Gives a column's cell in an export, for each of the rows exported (`rows`). */
export type NamedExportCell = <T>(
  g: GridCore<T>,
  col: Column<T>,
  rows: readonly RowNode<T>[],
) => ((node: RowNode<T>) => DrawnCell) | undefined;

/** A header that a module draws for the columns of one of its renderers. */
export type NamedHeader = <T>(g: GridCore<T>, col: Column<T>) => CellRendererResult;

/** The lifecycle hooks of a feature's service (`GridCore.notify`). */
export type FeatureHook = keyof FeatureService;

/**
 * The service of each feature module, by module name. Each feature of this package adds itself
 * with `declare module '../../core/modules' { interface FeatureServices<T> { … } }`, so the
 * core knows the type without importing the feature's files.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export interface FeatureServices<T = RowData> {
  /** Of the package `gridnova-planner`: what the grid's own methods call. */
  scheduler: SchedulerFeature;
  timeline: FeatureService;
}

/** What `getSchedulerEvents`, `setSchedulerEvents` and `updateSchedulerEvent` ask of the module. */
export interface SchedulerFeature extends FeatureService {
  getEvents(colId: string): readonly SchedulerEvent[];
  setEvents(colId: string, events: SchedulerOptions['events']): void;
  update(
    colId: string,
    event: SchedulerEvent,
    changes: {
      start?: Date | string | number;
      end?: Date | string | number;
      resourceId?: string | number;
    },
  ): boolean;
}

/** The services the AI module adds to a grid. */
export interface AiServices<T = RowData> {
  ai: GridCore<T>['ai'];
  smartPaste: GridCore<T>['smartPaste'];
  agentTools: GridCore<T>['agentTools'];
  query: GridCore<T>['query'];
}

/** What each module brings: the functions the core calls into. Not part of the public API. */
export interface GridModuleParts {
  excel: {
    buildXlsx: typeof import('../export/xlsx').buildXlsx;
    buildWorkbook: typeof import('../export/xlsx').buildWorkbook;
    loadImages: typeof import('../export/images').loadImages;
    sheetLayout: typeof import('../export/excelFormula').sheetLayout;
    toExcelFormula: typeof import('../export/excelFormula').toExcelFormula;
    readXlsxSheet: typeof import('../import/readXlsx').readXlsxSheet;
    fromExcelFormula: typeof import('../import/fromExcelFormula').fromExcelFormula;
    fromExcelName: typeof import('../import/fromExcelFormula').fromExcelName;
    importedPlaces: typeof import('../import/fromExcelFormula').importedPlaces;
  };
  pdf: {
    buildPdf: typeof import('../export/pdf/pdf').buildPdf;
    loadFonts: typeof import('../export/pdf/pdf').loadFonts;
  };
  word: { buildDocx: typeof import('../export/docx').buildDocx };
  charts: {
    openRangeChart<T>(g: GridCore<T>, options?: RangeChartOptions): RangeChartHandle | null;
    openPivotChart<T>(g: GridCore<T>, options?: PivotChartOptions<T>): PivotChartHandle<T> | null;
    rangeChartData<T>(g: GridCore<T>, range: CellRange): RangeChartData;
  };
  pivot: {
    buildPivot: typeof import('../model/pivot').buildPivot;
    create<T>(core: GridCore<T>): import('../services/PivotService').PivotService<T>;
  };
  formulas: {
    functions: Record<string, FormulaFunction>;
    lazy: Record<string, (ctx: LazyContext) => unknown>;
  };
  clipboardHtml: {
    toClipboardHtml: typeof import('../export/clipboardHtml').toClipboardHtml;
    parseClipboardHtml: typeof import('../export/clipboardHtml').parseClipboardHtml;
    alignRuns: typeof import('../export/clipboardHtml').alignRuns;
  };
  ai: { create<T>(core: GridCore<T>): AiServices<T> };
  flash: {
    create<T>(core: GridCore<T>): import('../ui/CellFlash').CellFlash<T>;
  };
  alignedGrids: {
    create<T>(core: GridCore<T>): import('../services/AlignService').AlignService<T>;
  };
  responsive: {
    create<T>(core: GridCore<T>): import('../ui/Adaptive').Adaptive<T>;
  };
  lazyTree: {
    create<T>(core: GridCore<T>): import('../services/TreeLoader').TreeLoader<T>;
  };
  serverRows: {
    create<T>(core: GridCore<T>): import('../services/ServerRows').ServerRows<T>;
  };
}

/**
 * A feature module, from `gridnova/modules/<name>` (all of them: `gridnova/modules`): pass
 * it in `modules` (one grid) or to `registerModules` (every grid made afterwards). Only
 * `gridnova/lite` needs those of this package, the `gridnova` entry registers them all. The
 * charts come from `gridnova-charts`, the timeline and the scheduler from `gridnova-planner`, for
 * either entry.
 */
export interface GridModule<N extends GridModuleName = GridModuleName> {
  /** The module's name (`excel`, `pdf`…); registering a module of the same name replaces it. */
  readonly name: N;
  /** @internal The module contract it was written for (default 1, see `MODULE_CONTRACT`). */
  readonly contract?: number;
  /** @internal Modules it builds on: a grid without them refuses it, naming their imports. */
  readonly requires?: readonly GridModuleName[];
  /** @internal */
  readonly parts?: N extends keyof GridModuleParts ? GridModuleParts[N] : never;
  /** @internal Makes the module's service for one grid (`GridCore.feature(name)`). */
  readonly create?: <T>(core: GridCore<T>) => object;
  /** @internal What it adds to the core's registries, by name. */
  readonly contributes?: ModuleContributions;
  /** @internal Runs once, the first time the module is registered or passed to a grid. */
  readonly setup?: () => void;
}

/** The export name and entry point of each module: `gridnova/modules/<path>`, or a package's. */
const IMPORT: Record<GridModuleName, [string, string]> = {
  excel: ['excelModule', 'excel'],
  pdf: ['pdfModule', 'pdf'],
  word: ['wordModule', 'word'],
  charts: ['chartsModule', 'gridnova-charts'],
  pivot: ['pivotModule', 'pivot'],
  formulas: ['formulaModule', 'formulas'],
  formulaEngine: ['formulaEngineModule', 'formula-engine'],
  clipboardHtml: ['clipboardHtmlModule', 'clipboard-html'],
  ai: ['aiModule', 'ai'],
  rowForm: ['rowFormModule', 'row-form'],
  import: ['importModule', 'import'],
  find: ['findModule', 'find'],
  export: ['exportModule', 'export'],
  sheet: ['sheetModule', 'sheet'],
  serverRows: ['serverRowsModule', 'server-rows'],
  lazyTree: ['lazyTreeModule', 'lazy-tree'],
  responsive: ['responsiveModule', 'responsive'],
  alignedGrids: ['alignedGridsModule', 'aligned-grids'],
  flash: ['flashModule', 'flash'],
  filterBuilder: ['filterBuilderModule', 'filter-builder'],
  columnWidth: ['columnWidthModule', 'column-width'],
  noteEditor: ['noteEditorModule', 'note-editor'],
  sidePanel: ['sidePanelModule', 'side-panel'],
  toolbar: ['toolbarModule', 'toolbar'],
  groupPanel: ['groupPanelModule', 'group-panel'],
  statusBar: ['statusBarModule', 'status-bar'],
  liveViewport: ['liveViewportModule', 'live-viewport'],
  filterMenu: ['filterMenuModule', 'filter-menu'],
  editors: ['editorsModule', 'editors'],
  renderers: ['renderersModule', 'renderers'],
  timeline: ['timelineModule', 'gridnova-planner/timeline'],
  scheduler: ['schedulerModule', 'gridnova-planner/scheduler'],
};

/** What each module does, for error messages. */
const FEATURE: Record<GridModuleName, string> = {
  excel: 'Excel export and import',
  pdf: 'PDF export',
  word: 'Word export',
  charts: 'charts',
  pivot: 'pivot mode',
  formulas: 'the built-in formula functions',
  formulaEngine: 'working out formulas (formula, formulas, spreadsheet)',
  clipboardHtml: 'the rich (HTML) clipboard',
  ai: 'AI columns, smart paste, the query assistant and agent tools',
  rowForm: "the row form (openRowForm, editType: 'form')",
  import: 'importing files and rows (importFile, importRows, openImportDialog)',
  find: 'the find bar (openFind, find, findNext)',
  export: 'CSV, Excel, PDF and Word export and print (exportCsv, print)',
  sheet: 'inserting and deleting sheet columns and rows (spreadsheet, insertColumn, insertRow)',
  serverRows: 'rows loaded from a dataSource (dataSource, refreshServerRows)',
  lazyTree: 'tree children loaded when a row opens (treeData.getChildren)',
  responsive: 'columns that hide on narrow screens (responsive)',
  alignedGrids: 'grids aligned with this one (alignedGrids, setAlignedGrids)',
  flash: 'flashing changed cells (flashChanges, flashCells)',
  filterBuilder: 'the filter builder (openFilterBuilder)',
  columnWidth: "the header menu's column width dialog",
  noteEditor: 'the cell note editor (openNoteEditor)',
  sidePanel: 'the side panel (sidePanel, openSidePanel)',
  toolbar: 'the toolbar (toolbar)',
  groupPanel: 'the group panel (groupPanel)',
  statusBar: 'the status bar (statusBar)',
  liveViewport: 'live values for the rows in view (viewportSource)',
  filterMenu: 'the filter popup (filterMenu, openFilterMenu)',
  editors:
    'the calendar and the rich editors (datetime, daterange, time, multiselect, treeselect, file, rating, slider)',
  renderers: 'the renderers by name (rating, progress, image, avatar, tags, file, treeselect)',
  timeline: "the Gantt timeline column (renderer: 'timeline')",
  scheduler: "the resource scheduler column (renderer: 'scheduler')",
};

const entryOf = (path: string) =>
  path.startsWith('gridnova-') ? path : `gridnova/modules/${path}`;

/** The error thrown when a feature's module is not registered. It names the import to add. */
export function missingModule(name: GridModuleName): Error {
  const [id, path] = IMPORT[name];
  return new Error(
    `gridnova: the ${name} module (${FEATURE[name]}) is not registered for this grid. Add ` +
      `\`import { ${id} } from '${entryOf(path)}'\` and pass \`modules: [${id}]\` to ` +
      `createGrid (or call registerModules(${id}) once). ` +
      (path.startsWith('gridnova-')
        ? 'It is a package of its own.'
        : "The 'gridnova' entry registers every module."),
  );
}

const registered = new Map<GridModuleName, GridModule>();
const setUp = new WeakSet<GridModule>();

/** Runs a module's one-time setup (the formula functions fill the shared library). */
export function setupModule(module: GridModule): void {
  if (setUp.has(module)) return;
  const contract = module.contract ?? 1;
  if (contract !== MODULE_CONTRACT)
    throw new Error(
      `gridnova: the ${module.name} module was written for module contract ${contract}; this ` +
        `grid speaks contract ${MODULE_CONTRACT}. Use versions of the grid and the module that match.`,
    );
  setUp.add(module);
  module.setup?.();
}

/**
 * Registers modules for every grid created afterwards (`gridnova/lite`). Grids also take
 * `modules` of their own. The `gridnova` entry calls this with every module.
 */
export function registerModules(...modules: GridModule[]): void {
  for (const m of modules) {
    registered.set(m.name, m);
    setupModule(m);
  }
}

/** A registered module's code (no grid at hand); throws an error naming its import without it. */
export function registeredModule<N extends keyof GridModuleParts>(name: N): GridModuleParts[N] {
  const module = registered.get(name);
  if (!module) throw missingModule(name);
  return module.parts as GridModuleParts[N];
}

/** The modules a grid gets: the registered ones, then its own `modules` option. */
export function resolveModules(
  own: readonly GridModule[] | undefined,
): Map<GridModuleName, GridModule> {
  const out = new Map(registered);
  for (const m of own ?? []) {
    setupModule(m);
    out.set(m.name, m);
  }
  for (const m of out.values())
    for (const need of m.requires ?? [])
      if (!out.has(need)) {
        const [id, path] = IMPORT[need];
        throw new Error(
          `gridnova: the ${m.name} module needs the ${need} module (${FEATURE[need]}). Add ` +
            `\`import { ${id} } from '${entryOf(path)}'\` and pass it with the other.`,
        );
      }
  return out;
}

/**
 * A stand-in for a service whose module is missing: the members in `safe` answer (the core
 * reads them on every render), any other member is a function that throws `missingModule`.
 */
export function absentService<S>(name: GridModuleName, safe: Record<string, unknown> = {}): S {
  return new Proxy(safe, {
    get(target, key) {
      if (typeof key === 'symbol' || key in target)
        return (target as Record<PropertyKey, unknown>)[key];
      return () => {
        throw missingModule(name);
      };
    },
  }) as S;
}
