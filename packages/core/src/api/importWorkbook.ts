import type { ImportOptions, ImportResult, RowData, WorkbookImportOptions } from '../types';
import type { AnyGrid, Grid } from './Grid';
import type { GridCore } from '../core/GridCore';
import { SheetLinker } from './workbookView';
import {
  readXlsxSheet,
  readXlsxSheetList,
  type ImportCell,
  type XlsxReadName,
  type XlsxReadSheet,
} from '../import/readXlsx';
import {
  fileHeaders,
  headerLinesOf,
  resolveImportOptions,
  type PendingFormulas,
} from '../import/importSheet';
import { fromExcelName } from '../import/fromExcelFormula';
import { isValidName } from '../formula/formula';

/** A sheet of the file, as the factory of `importWorkbook` sees it before its grid exists. */
export interface WorkbookImportSheet {
  /** Its name in the file. */
  name: string;
  /** Its place among the file's sheets, from 0. */
  index: number;
  /**
   * The column headers: the cells of its first row, or of the last header line when
   * `headerRows` reads several (none with `header: false`).
   */
  headers: ImportCell[];
  /**
   * The header groups above each column, outermost first, when `headerRows` reads several
   * header lines (`[]` for a column under none): enough to build `children` columns.
   */
  headerGroups: string[][];
  /** The sheet as `readXlsxSheet` read it. */
  sheet: XlsxReadSheet;
}

/**
 * Where `importWorkbook` puts each sheet of the file: the sheets of a workbook (`createWorkbook`
 * or `linkSheets`) by name, grids by sheet name or in the file's order, or a function that
 * gives (or makes) the grid of a sheet, or null to leave the sheet out.
 */
export type WorkbookImportTarget =
  | SheetLinker
  | Record<string, AnyGrid>
  | Array<AnyGrid | null | undefined>
  | ((sheet: WorkbookImportSheet) => AnyGrid | null | undefined);

/** What `importWorkbook` did. */
export interface WorkbookImportResult {
  /** Each sheet of the file in order; `grid` and `result` are null for a sheet left out. */
  sheets: Array<{ name: string; grid: AnyGrid | null; result: ImportResult | null }>;
  /**
   * The link between the grids, when `importWorkbook` made it (grids that were not sheets of
   * a workbook yet are linked by their names in the file). `dispose()` unlinks them.
   */
  links: SheetLinker | null;
}

const coreOf = (grid: AnyGrid): GridCore<RowData> => (grid as Grid<RowData>)['core'];

const bytesOf = async (data: Uint8Array | ArrayBuffer | Blob): Promise<Uint8Array> =>
  data instanceof Uint8Array
    ? data
    : data instanceof ArrayBuffer
      ? new Uint8Array(data)
      : new Uint8Array(await data.arrayBuffer());

/**
 * Imports every sheet of an .xlsx file into a grid, linked as the sheets of one workbook so
 * that formulas reading another sheet (`Rates!B2`) work: each sheet is imported as
 * `importFile` does, then the formulas are written once every sheet's rows are in, with
 * references to other sheets pointing to those sheets' grids under their names there.
 * Defaults to everything the reader can read (`xlsx: 'full'`); options given win, and
 * `sheets` holds options of single sheets by name. `data` is the file's bytes or a `Blob`;
 * `target` says which grid takes each sheet (see `WorkbookImportTarget`). The hidden helper
 * sheets the Excel export writes (dropdown lists, chart data) are left out. Resolves with
 * each sheet's grid and import result. Each grid fires the events of `importFile`, and needs
 * the `import` module.
 */
export async function importWorkbook(
  data: Uint8Array | ArrayBuffer | Blob,
  target: WorkbookImportTarget,
  options: WorkbookImportOptions = {},
): Promise<WorkbookImportResult> {
  const bytes = await bytesOf(data);
  const list = await readXlsxSheetList(bytes);
  const names = list.map((s) => s.name);
  const { sheets: perSheet, ...common } = options;
  const optionsOf = (name: string): ImportOptions => {
    const own = Object.entries(perSheet ?? {}).find(
      ([key]) => key.toLowerCase() === name.toLowerCase(),
    )?.[1];
    return resolveImportOptions({ xlsx: 'full', ...common, ...own });
  };

  // read every sheet first: a factory sees the headers before it makes the grid
  const read = await Promise.all(
    names.map(async (name, index) => {
      const o = optionsOf(name);
      const sheet = await readXlsxSheet(bytes, {
        sheet: index,
        formats: o.includeCellFormats === 'full' ? 'full' : 'basic',
        formulas: !!o.formulas,
        merges: !!o.merges || o.headerRows === 'auto',
        freeze: !!o.freeze,
        names: !!o.names,
        richText: !!o.richText,
      });
      return { name, index, o, sheet };
    }),
  );

  const gridOf = (s: (typeof read)[number]): AnyGrid | null => {
    if (target instanceof SheetLinker) return target.getSheet(s.name) ?? null;
    if (Array.isArray(target)) return target[s.index] ?? null;
    if (typeof target === 'function') {
      const lines =
        s.o.header === false ? 0 : headerLinesOf(s.sheet.cells, s.o.headerRows, s.sheet.merges);
      const heads = fileHeaders(s.sheet.cells, lines, s.sheet.merges ?? []);
      return (
        target({
          name: s.name,
          index: s.index,
          headers: lines ? heads.names : [],
          headerGroups: lines ? heads.groups : [],
          sheet: s.sheet,
        }) ?? null
      );
    }
    const key = Object.keys(target).find((k) => k.toLowerCase() === s.name.toLowerCase());
    return key === undefined ? null : target[key];
  };
  // the hidden sheets the Excel export adds for itself (dropdown lists, chart helpers) hold no
  // data of the app: no grid for them
  const grids = read.map((s) => (isHelperSheet(list[s.index]) ? null : gridOf(s)));

  // grids that are not sheets of a workbook yet: linked by their names in the file, into the
  // workbook the others belong to, else into a new one
  let links: SheetLinker | null = null;
  const loose = grids
    .map((grid, i) => ({ grid, name: read[i].name }))
    .filter((x): x is { grid: AnyGrid; name: string } => !!x.grid && !linkerOf(x.grid));
  if (loose.length) {
    const known = grids.map((g) => (g ? linkerOf(g) : undefined)).find((l) => !!l);
    const into = known instanceof SheetLinker ? known : (links = new SheetLinker());
    for (const { grid, name } of loose) {
      if (into.getSheet(name)) continue; // the name is taken: the grid stays on its own
      into.link(name, grid);
    }
  }

  const sheets: WorkbookImportResult['sheets'] = [];
  const pending = new Map<string, { grid: AnyGrid; formulas: PendingFormulas }>();
  read.forEach((s, i) => {
    const grid = grids[i];
    if (!grid) {
      sheets.push({ name: s.name, grid: null, result: null });
      return;
    }
    // the workbook's names go in below, once every sheet's places are known
    const own = s.sheet.names && { ...s.sheet, names: s.sheet.names.filter((n) => n.local) };
    const { result, pending: formulas } = coreOf(grid)
      .feature('import')
      .sheet(own || s.sheet, s.o, true);
    if (formulas) pending.set(s.name.toLowerCase(), { grid, formulas });
    sheets.push({ name: s.name, grid, result });
  });

  /** Another sheet of the file as the sheets of the workbook `own` name it. */
  const otherOf = (own: ReturnType<typeof linkerOf>) => (name: string) => {
    const hit = pending.get(name.toLowerCase());
    if (!hit || !own || linkerOf(hit.grid) !== own) return null;
    const sheetName = own.nameOf?.(coreOf(hit.grid).columns);
    return sheetName === undefined ? null : { name: sheetName, places: hit.formulas.places };
  };

  // the workbook's own names (a sheet's own name of the same spelling hides one: look at all)
  // into the workbook of the grids, as their definitions may read any sheet
  const shared = new Set<string>();
  const global = new Map<string, XlsxReadName>();
  for (const s of read)
    if (s.o.names)
      for (const n of s.sheet.names ?? [])
        if (!n.local && !global.has(n.name.toUpperCase())) global.set(n.name.toUpperCase(), n);
  const book = grids.map((g) => (g ? linkerOf(g) : undefined)).find((l) => !!l);
  if (global.size && book instanceof SheetLinker) {
    const other = otherOf(book);
    let todo = [...global.values()].filter((n) => isValidName(n.name));
    const known = new Set<string>();
    for (let progress = true; progress && todo.length;) {
      progress = false;
      todo = todo.filter((n) => {
        const formula = fromExcelName(n.formula, {
          sheet: (name) => (name === undefined ? null : other(name)),
          isName: () => false,
          builtin: () => true,
          definedName: (key) => known.has(key.toUpperCase()),
        });
        if (formula === null) return true;
        book.defineName(n.name, formula);
        known.add(n.name.toUpperCase());
        progress = true;
        return false;
      });
    }
    for (const k of known) shared.add(k);
  }

  // the formulas, now that every sheet's rows are in their grids
  for (const { grid, formulas } of pending.values())
    formulas.write(otherOf(linkerOf(grid)), shared);
  for (const l of new Set(grids.map((g) => (g ? linkerOf(g) : undefined))))
    if (l instanceof SheetLinker) l.recalculate();
  return { sheets, links };
}

/** The workbook a grid is a sheet of, if any. */
function linkerOf(grid: AnyGrid) {
  return coreOf(grid).columns.links;
}

/** A hidden sheet the Excel export writes for itself: `Lists`, `Chart data` (with ` (2)`...). */
export function isHelperSheet(sheet: { name: string; hidden: boolean }): boolean {
  return sheet.hidden && /^(Lists|Chart data)( \(\d+\))?$/.test(sheet.name);
}
