/* eslint-disable @typescript-eslint/no-explicit-any */
// Feature modules: the heavy parts of the grid (file writers and readers, charts, pivot,
// formula functions, AI hooks, rich clipboard) that `gridnova/lite` leaves out. Services
// keep their place in the core and ask for a module's code when they need it, so that only
// type imports point at the heavy files from here. The `gridnova` entry registers every
// module; `gridnova/lite` registers none.
import type { GridCore } from './GridCore';
import type { RowData } from '../types';
import type { FormulaFunction } from '../formula/formula';
import type { LazyContext } from '../formula/functions';

/** Names of the feature modules. */
export type GridModuleName =
  'excel' | 'pdf' | 'word' | 'charts' | 'pivot' | 'formulas' | 'clipboardHtml' | 'ai';

/** The services the AI module adds to a grid. */
export interface AiServices<T = RowData> {
  ai: GridCore<T>['ai'];
  smartPaste: GridCore<T>['smartPaste'];
  agentTools: GridCore<T>['agentTools'];
  query: GridCore<T>['query'];
}

/** What each module brings: the functions the core calls into. @internal */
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
    openRangeChart: typeof import('../ui/RangeChart').openRangeChart;
    openPivotChart: typeof import('../ui/RangeChart').openPivotChart;
    rangeChartData: typeof import('../ui/RangeChart').rangeChartData;
  };
  pivot: { buildPivot: typeof import('../model/pivot').buildPivot };
  formulas: {
    functions: Record<string, FormulaFunction>;
    lazy: Record<string, (ctx: LazyContext) => any>;
  };
  clipboardHtml: {
    toClipboardHtml: typeof import('../export/clipboardHtml').toClipboardHtml;
    parseClipboardHtml: typeof import('../export/clipboardHtml').parseClipboardHtml;
    alignRuns: typeof import('../export/clipboardHtml').alignRuns;
  };
  ai: { create<T>(core: GridCore<T>): AiServices<T> };
}

/**
 * A feature module, from `gridnova/modules/<name>` (all of them: `gridnova/modules`): pass it in `modules` (one grid) or to
 * `registerModules` (every grid made afterwards). Only `gridnova/lite` needs them; the
 * `gridnova` entry registers them all.
 */
export interface GridModule<N extends GridModuleName = GridModuleName> {
  readonly name: N;
  /** @internal */
  readonly parts: GridModuleParts[N];
  /** @internal Runs once, the first time the module is registered or passed to a grid. */
  readonly setup?: () => void;
}

/** The export name and entry point (`gridnova/modules/<path>`) of each module. */
const IMPORT: Record<GridModuleName, [string, string]> = {
  excel: ['excelModule', 'excel'],
  pdf: ['pdfModule', 'pdf'],
  word: ['wordModule', 'word'],
  charts: ['chartsModule', 'charts'],
  pivot: ['pivotModule', 'pivot'],
  formulas: ['formulaModule', 'formulas'],
  clipboardHtml: ['clipboardHtmlModule', 'clipboard-html'],
  ai: ['aiModule', 'ai'],
};

/** What each module does, for error messages. */
const FEATURE: Record<GridModuleName, string> = {
  excel: 'Excel export and import',
  pdf: 'PDF export',
  word: 'Word export',
  charts: 'charts',
  pivot: 'pivot mode',
  formulas: 'the built-in formula functions',
  clipboardHtml: 'the rich (HTML) clipboard',
  ai: 'AI columns, smart paste, the query assistant and agent tools',
};

/** The error thrown when a feature's module is not registered. It names the import to add. */
export function missingModule(name: GridModuleName): Error {
  const [id, path] = IMPORT[name];
  return new Error(
    `gridnova: the ${name} module (${FEATURE[name]}) is not registered for this grid. Add ` +
      `\`import { ${id} } from 'gridnova/modules/${path}'\` and pass \`modules: [${id}]\` to ` +
      `createGrid (or call registerModules(${id}) once). The 'gridnova' entry registers every module.`,
  );
}

const registered = new Map<GridModuleName, GridModule>();
const setUp = new WeakSet<GridModule>();

/** Runs a module's one-time setup (the formula functions fill the shared library). */
export function setupModule(module: GridModule): void {
  if (setUp.has(module)) return;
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
export function registeredModule<N extends GridModuleName>(name: N): GridModuleParts[N] {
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
  return out;
}

/**
 * A stand-in for a service whose module is missing: the members in `safe` answer (the core
 * reads them on every render), any other member is a function that throws `missingModule`.
 */
export function absentService<S>(name: GridModuleName, safe: Record<string, unknown> = {}): S {
  return new Proxy(safe, {
    get(target, key) {
      if (typeof key === 'symbol' || key in target) return (target as any)[key];
      return () => {
        throw missingModule(name);
      };
    },
  }) as S;
}
