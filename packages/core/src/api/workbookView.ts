import type { ExportOptions, GridOptions, RowData } from '../types';
import type { GridCore } from '../core/GridCore';
import type { ColumnModel } from '../model/ColumnModel';
import type { History } from '../model/History';
import { Grid, type AnyGrid } from './Grid';
import { exportWorkbook, getWorkbookBytes } from './workbook';
import { isValidName, rewriteReferences, type FormulaReference } from '../formula/formula';
import { rewriteModel } from '../formula/rewriteModel';
import { DEFAULT_LOCALE_TEXT, fillText, type LocaleText } from '../core/locale';
import { el } from '../ui/elements';

/** One sheet of `createWorkbook`: its name and the options of its grid. */
export interface WorkbookSheetSpec {
  /** Default `Sheet1`, `Sheet2`, … Names are unique, without case. */
  name?: string;
  options: GridOptions;
}

export interface WorkbookOptions {
  sheets: WorkbookSheetSpec[];
  /** The sheet shown first, by name or index. Default the first. */
  activeSheet?: string | number;
  /** Named ranges and constants every sheet's formulas can use (a sheet's own names win). */
  names?: Record<string, string>;
  /** The tab strip under the sheets. Default true. */
  tabs?: boolean;
  /**
   * The options of a sheet the user adds with the + tab; return null to hide the + tab.
   * Default: no + tab.
   */
  newSheet?: (name: string) => GridOptions | null;
  /** Texts of the tab strip (`workbookTabs`, `workbookAddSheet`, `workbookSheetName`). */
  localeText?: Partial<LocaleText>;
}

/** A sheet of a workbook. */
export interface WorkbookSheetInfo {
  name: string;
  grid: AnyGrid;
}

/** Workbook events: the active sheet changed, a sheet was added, removed or renamed. */
export interface WorkbookEvents {
  sheetActivated: { name: string };
  sheetAdded: { name: string };
  sheetRemoved: { name: string };
  sheetRenamed: { from: string; to: string };
}

/** The grid's core, for linking its formulas (the class keeps it private to apps). */
const coreOf = (grid: AnyGrid): GridCore<RowData> => (grid as Grid<RowData>)['core'];

/** Data changes after which the other sheets work their formulas out again. */
const DATA_EVENTS = [
  'cellValueChanged',
  'cellValuesChanged',
  'rowDataChanged',
  'rowsAdded',
  'rowsDeleted',
  'rowsRemoved',
  'rowsRestored',
  'transactionApplied',
  'columnInserted',
  'columnRemoved',
] as const;

/**
 * Grids linked as the sheets of one workbook: a formula in one reads another's cells as
 * `Sheet2!B3` or `'Q1 sales'!A1:C4`, names defined on the workbook are shared, and a change in
 * one sheet works out the formulas of the others again. `createWorkbook` makes the grids and a
 * tab strip; `linkSheets` links grids made elsewhere.
 */
export class SheetLinker {
  protected list: WorkbookSheetInfo[] = [];
  /** Workbook names: upper-case name → formula without `=`. */
  protected shared = new Map<string, string>();
  private names: Record<string, string> = {};
  private offs = new Map<AnyGrid, () => void>();
  private bumps = 0;
  private refreshing = false;

  /** @internal */
  resolve(name: string): ColumnModel<RowData> | undefined {
    const hit = this.find(name);
    return hit ? coreOf(hit.grid).columns : undefined;
  }

  /** @internal */
  version(): number {
    let v = this.bumps;
    for (const s of this.list) v += coreOf(s.grid).rows.dataVersion;
    return v;
  }

  /** @internal */
  nameOf<R>(model: ColumnModel<R>): string | undefined {
    return this.list.find((s) => coreOf(s.grid).columns === model)?.name;
  }

  /** @internal */
  models(): ColumnModel<RowData>[] {
    return this.list.map((s) => coreOf(s.grid).columns);
  }

  /** @internal */
  rewriteNames(fn: (ref: FormulaReference) => FormulaReference | '#REF!' | null): void {
    for (const [key, formula] of this.shared) this.shared.set(key, rewriteReferences(formula, fn));
    for (const key of Object.keys(this.names))
      this.names[key] = rewriteReferences(this.names[key], fn);
  }

  /**
   * @internal Keeps the workbook names as they are now; the function returned puts them
   * back.
   */
  saveNames(): () => void {
    const shared = new Map(this.shared);
    const names = { ...this.names };
    return () => {
      this.shared = new Map(shared);
      this.names = { ...names };
      this.changed(null);
    };
  }

  /** @internal */
  historyOf<R>(model: ColumnModel<R>): History | undefined {
    const hit = this.list.find((s) => coreOf(s.grid).columns === model);
    return hit ? coreOf(hit.grid).history : undefined;
  }

  /** @internal */
  namesOf<R>(model: ColumnModel<R>):
    | {
        get(): Record<string, string> | undefined;
        set(names: Record<string, string> | undefined): void;
      }
    | undefined {
    const hit = this.list.find((s) => coreOf(s.grid).columns === model);
    if (!hit) return undefined;
    const core = coreOf(hit.grid);
    return {
      get: () => core.opts.names,
      set: (names) => {
        if (names) core.opts.names = names;
        else delete core.opts.names;
        core.sheetSvc.applyFormulaOptions();
        // its formulas, and those of the sheets reading them, show the new results
        this.changed(null);
      },
    };
  }

  /** Works out the formulas of every sheet again. */
  recalculate(): void {
    this.changed(null);
  }

  /** The sheets, in order. */
  sheets(): WorkbookSheetInfo[] {
    return this.list.map((s) => ({ ...s }));
  }

  /** A sheet's grid by name (any case). */
  getSheet(name: string): AnyGrid | undefined {
    return this.find(name)?.grid;
  }

  /** Links a grid as a sheet. Throws when the name is taken. */
  link(name: string, grid: AnyGrid): void {
    if (this.find(name)) throw new Error(`gridnova: there is already a sheet "${name}"`);
    if (!name.trim()) throw new Error('gridnova: a sheet needs a name');
    this.list.push({ name, grid });
    const core = coreOf(grid);
    core.columns.links = this;
    core.columns.formulas.sharedNames = () => this.shared;
    const handler = () => this.changed(grid);
    for (const e of DATA_EVENTS) grid.on(e, handler);
    this.offs.set(grid, () => {
      for (const e of DATA_EVENTS) grid.off(e, handler);
    });
    this.changed(grid);
  }

  /** Unlinks a sheet; its references from other sheets give `#REF!`. Returns its grid. */
  unlink(name: string): AnyGrid | undefined {
    const hit = this.find(name);
    if (!hit) return undefined;
    this.list = this.list.filter((s) => s !== hit);
    this.offs.get(hit.grid)?.();
    this.offs.delete(hit.grid);
    const core = coreOf(hit.grid);
    if (core.columns.links === this) core.columns.links = undefined;
    core.columns.formulas.sharedNames = undefined;
    this.changed(null);
    return hit.grid;
  }

  /**
   * Renames a sheet and rewrites the references to it in every sheet's formulas and in the
   * workbook's names. Returns false when the name is taken or the sheet unknown.
   */
  rename(from: string, to: string): boolean {
    const hit = this.find(from);
    const taken = this.find(to);
    if (!hit || !to.trim() || (taken && taken !== hit)) return false;
    const old = hit.name;
    hit.name = to;
    const fn = (ref: FormulaReference) =>
      ref.sheet !== undefined && ref.sheet.toLowerCase() === old.toLowerCase()
        ? { ...ref, sheet: to }
        : null;
    for (const s of this.list) {
      const model = coreOf(s.grid).columns;
      rewriteModel(model, fn);
      for (const [key, formula] of model.formulas.names)
        model.formulas.names.set(key, rewriteReferences(formula, fn));
    }
    this.rewriteNames(fn);
    this.changed(null);
    return true;
  }

  /** Defines (or with null removes) a name every sheet can use. Throws for an invalid name. */
  defineName(name: string, formula: string | null): void {
    if (!isValidName(name)) throw new Error(`gridnova: "${name}" is not a valid name`);
    for (const key of Object.keys(this.names))
      if (key.toUpperCase() === name.toUpperCase()) delete this.names[key];
    if (formula !== null) this.names[name] = formula;
    this.shared.clear();
    for (const [key, f] of Object.entries(this.names)) {
      const t = String(f).trim();
      this.shared.set(key.toUpperCase(), t.startsWith('=') ? t.slice(1) : t);
    }
    this.changed(null);
  }

  /** The workbook's names. */
  getNames(): Record<string, string> {
    return { ...this.names };
  }

  /** The workbook as .xlsx bytes, a sheet per grid. Formulas are written as their results. */
  getExcelBytes(options: Record<string, ExportOptions> = {}): Uint8Array {
    return getWorkbookBytes(
      this.list.map((s) => ({ grid: s.grid, sheetName: s.name, options: options[s.name] })),
    );
  }

  /** Downloads the workbook as one .xlsx file. */
  exportExcel(fileName = 'workbook', options: Record<string, ExportOptions> = {}): Promise<void> {
    return exportWorkbook(
      this.list.map((s) => ({ grid: s.grid, sheetName: s.name, options: options[s.name] })),
      { fileName },
    );
  }

  /** Unlinks every sheet (the grids stay). */
  dispose(): void {
    for (const s of [...this.list]) this.unlink(s.name);
  }

  protected find(name: string): WorkbookSheetInfo | undefined {
    const key = name.toLowerCase();
    return this.list.find((s) => s.name.toLowerCase() === key);
  }

  /** Data of a sheet changed: the other sheets' formulas may read it. */
  private changed(source: AnyGrid | null): void {
    this.bumps++;
    if (this.refreshing) return;
    this.refreshing = true;
    try {
      for (const s of this.list) {
        if (s.grid === source) continue;
        const core = coreOf(s.grid);
        core.columns.clearFormulaResults();
        if (core.started && !core.destroyed && core.columns.formulas.usesCells)
          s.grid.refreshCells();
      }
    } finally {
      this.refreshing = false;
    }
  }
}

/** Links grids made elsewhere as the sheets of a workbook, by name. */
export function linkSheets(sheets: Record<string, AnyGrid>): SheetLinker {
  const links = new SheetLinker();
  for (const [name, grid] of Object.entries(sheets)) links.link(name, grid);
  return links;
}

/**
 * Several grids as the sheets of a workbook in one container, with a tab strip under them
 * as in Excel: click a tab to show its sheet, double-click to rename it. Formulas read other
 * sheets as `Sheet2!B3`.
 *
 * ```ts
 * const book = createWorkbook(el, {
 *   sheets: [
 *     { name: 'Orders', options: { columns, rowData, spreadsheet: true, editable: true } },
 *     { name: 'Rates', options: { columns: rateColumns, rowData: rates } },
 *   ],
 * });
 * // in Orders: total: '=B1 * Rates!B2'
 * ```
 */
export class Workbook extends SheetLinker {
  readonly el: HTMLElement;
  private readonly body: HTMLElement;
  private readonly tabs: HTMLElement;
  private hosts = new Map<AnyGrid, HTMLElement>();
  private active = '';
  private listeners: { [K in keyof WorkbookEvents]?: Array<(p: WorkbookEvents[K]) => void> } = {};
  private readonly texts: LocaleText;

  constructor(
    container: HTMLElement,
    private readonly options: WorkbookOptions,
  ) {
    super();
    this.texts = { ...DEFAULT_LOCALE_TEXT, ...options.localeText };
    this.el = el('div', 'gn-workbook', container);
    this.body = el('div', 'gn-workbook-body', this.el);
    this.tabs = el('div', 'gn-workbook-tabs', this.el);
    this.tabs.setAttribute('role', 'tablist');
    this.tabs.setAttribute('aria-label', this.texts.workbookTabs);
    this.tabs.hidden = options.tabs === false;
    for (const [key, f] of Object.entries(options.names ?? {})) this.defineName(key, f);
    options.sheets.forEach((s) => this.addSheet(s.name, s.options, false));
    const first = options.activeSheet;
    const start =
      typeof first === 'number'
        ? this.list[first]?.name
        : first !== undefined
          ? this.find(first)?.name
          : undefined;
    this.setActiveSheet(start ?? this.list[0]?.name ?? '');
  }

  /** The name of the sheet shown. */
  get activeSheet(): string {
    return this.active;
  }

  /** The grid of the sheet shown. */
  get activeGrid(): AnyGrid | undefined {
    return this.getSheet(this.active);
  }

  /** Shows a sheet. Returns false for an unknown name. */
  setActiveSheet(name: string): boolean {
    const hit = this.find(name);
    if (!hit) return false;
    const changed = hit.name !== this.active;
    this.active = hit.name;
    for (const s of this.list) this.hosts.get(s.grid)!.hidden = s !== hit;
    // a grid that was hidden has no size yet: lay it out now that it shows
    hit.grid.refresh();
    // mark the tabs in place: redrawing them would replace the tab under a double click
    this.markTabs();
    if (changed) this.emit('sheetActivated', { name: hit.name });
    return true;
  }

  /** Adds a sheet with a grid of these options, and returns the grid. */
  addSheet(name: string | undefined, options: GridOptions, activate = true): Grid {
    let sheetName = name?.trim() || '';
    for (let n = this.list.length + 1; !sheetName || this.find(sheetName); n++)
      sheetName = fillText(this.texts.workbookSheetName, { n });
    const host = el('div', 'gn-workbook-sheet', this.body);
    host.hidden = true;
    const grid = new Grid(host, options);
    this.hosts.set(grid, host);
    this.link(sheetName, grid);
    this.emit('sheetAdded', { name: sheetName });
    this.drawTabs();
    if (activate) this.setActiveSheet(sheetName);
    return grid;
  }

  /** Removes a sheet and destroys its grid. The last sheet cannot be removed. */
  removeSheet(name: string): boolean {
    const hit = this.find(name);
    if (!hit || this.list.length < 2) return false;
    const index = this.list.indexOf(hit);
    this.unlink(hit.name);
    hit.grid.destroy();
    this.hosts.get(hit.grid)?.remove();
    this.hosts.delete(hit.grid);
    this.emit('sheetRemoved', { name: hit.name });
    this.drawTabs();
    if (this.active === hit.name)
      this.setActiveSheet(this.list[Math.min(index, this.list.length - 1)].name);
    return true;
  }

  /** Renames a sheet; references to it in formulas follow. */
  renameSheet(from: string, to: string): boolean {
    const old = this.find(from)?.name;
    if (old === undefined || !this.rename(from, to)) return false;
    if (this.active === old) this.active = to;
    this.drawTabs();
    this.emit('sheetRenamed', { from: old, to });
    return true;
  }

  on<K extends keyof WorkbookEvents>(name: K, fn: (p: WorkbookEvents[K]) => void): () => void {
    const list = (this.listeners[name] ??= []) as Array<(p: WorkbookEvents[K]) => void>;
    list.push(fn);
    return () => {
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    };
  }

  /** Destroys every grid and the workbook's elements. */
  destroy(): void {
    for (const s of [...this.list]) s.grid.destroy();
    this.dispose();
    this.el.remove();
  }

  private emit<K extends keyof WorkbookEvents>(name: K, payload: WorkbookEvents[K]): void {
    for (const fn of [...((this.listeners[name] ?? []) as Array<(p: WorkbookEvents[K]) => void>)])
      fn(payload);
  }

  private drawTabs(): void {
    const strip = this.tabs;
    strip.replaceChildren();
    for (const s of this.list) {
      const tab = el('button', 'gn-workbook-tab', strip);
      tab.type = 'button';
      tab.textContent = s.name;
      tab.title = s.name;
      tab.dataset.sheet = s.name;
      tab.setAttribute('role', 'tab');
      tab.addEventListener('click', () => this.setActiveSheet(s.name));
      tab.addEventListener('dblclick', () => this.editName(tab, s.name));
      tab.addEventListener('keydown', (e) => this.onTabKey(e, s.name));
    }
    const make = this.options.newSheet;
    if (make) {
      const add = el('button', 'gn-workbook-add', strip);
      add.type = 'button';
      add.textContent = '+';
      add.title = this.texts.workbookAddSheet;
      add.setAttribute('aria-label', this.texts.workbookAddSheet);
      add.addEventListener('click', () => {
        let name = '';
        for (let n = this.list.length + 1; !name || this.find(name); n++)
          name = fillText(this.texts.workbookSheetName, { n });
        const opts = make(name);
        if (opts) this.addSheet(name, opts);
      });
    }
    this.markTabs();
  }

  /** Marks the active sheet's tab as selected, and only it. */
  private markTabs(): void {
    for (const tab of this.tabs.querySelectorAll<HTMLElement>('.gn-workbook-tab')) {
      const on = tab.dataset.sheet === this.active;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      tab.classList.toggle('gn-workbook-tab-active', on);
    }
  }

  /** Arrow keys move between tabs, F2 renames, as a tab list does. */
  private onTabKey(e: KeyboardEvent, name: string): void {
    const i = this.list.findIndex((s) => s.name === name);
    let next = -1;
    if (e.key === 'ArrowRight') next = Math.min(this.list.length - 1, i + 1);
    else if (e.key === 'ArrowLeft') next = Math.max(0, i - 1);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = this.list.length - 1;
    else if (e.key === 'F2') {
      e.preventDefault();
      this.editName(e.currentTarget as HTMLElement, name);
      return;
    }
    if (next < 0) return;
    e.preventDefault();
    this.setActiveSheet(this.list[next].name);
    this.tabs.querySelector<HTMLElement>('.gn-workbook-tab-active')?.focus();
  }

  /** Turns a tab into a text field to rename its sheet: Enter keeps, Escape cancels. */
  private editName(tab: HTMLElement, name: string): void {
    const input = document.createElement('input');
    input.className = 'gn-workbook-rename';
    input.value = name;
    input.setAttribute('aria-label', this.texts.workbookRenameSheet);
    tab.replaceWith(input);
    input.focus();
    input.select();
    let done = false;
    const finish = (keep: boolean) => {
      if (done) return;
      done = true;
      const to = input.value.trim();
      if (!keep || !to || to === name || !this.renameSheet(name, to)) this.drawTabs();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') finish(true);
      else if (e.key === 'Escape') finish(false);
      e.stopPropagation();
    });
    input.addEventListener('blur', () => finish(true));
  }
}

/** Creates a workbook of grids in `container`, with a tab strip. The container needs a height. */
export function createWorkbook(container: HTMLElement, options: WorkbookOptions): Workbook {
  return new Workbook(container, options);
}
