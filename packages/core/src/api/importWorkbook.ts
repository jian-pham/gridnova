/* eslint-disable @typescript-eslint/no-explicit-any */
import type { ImportOptions, ImportResult, WorkbookImportOptions } from '../types';
import type { Grid } from './Grid';
import type { GridCore } from '../core/GridCore';
import { SheetLinker } from './workbookView';
import {
  readXlsxSheet,
  readXlsxSheetNames,
  type ImportCell,
  type XlsxReadSheet,
} from '../import/readXlsx';
import { resolveImportOptions, type PendingFormulas } from '../services/ImportService';

/** A sheet of the file, as the factory of `importWorkbook` sees it before its grid exists. */
export interface WorkbookImportSheet {
  /** Its name in the file. */
  name: string;
  /** Its place among the file's sheets, from 0. */
  index: number;
  /** The cells of its first row (the headers, unless `header: false`). */
  headers: ImportCell[];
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
  | Record<string, Grid<any>>
  | Array<Grid<any> | null | undefined>
  | ((sheet: WorkbookImportSheet) => Grid<any> | null | undefined);

/** What `importWorkbook` did. */
export interface WorkbookImportResult {
  /** Each sheet of the file in order; `grid` and `result` are null for a sheet left out. */
  sheets: Array<{ name: string; grid: Grid<any> | null; result: ImportResult | null }>;
  /**
   * The link between the grids, when `importWorkbook` made it (grids that were not sheets of
   * a workbook yet are linked by their names in the file). `dispose()` unlinks them.
   */
  links: SheetLinker | null;
}

const coreOf = (grid: Grid<any>): GridCore<any> =>
  (grid as unknown as { core: GridCore<any> }).core;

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
 * `sheets` holds options of single sheets by name.
 */
export async function importWorkbook(
  data: Uint8Array | ArrayBuffer | Blob,
  target: WorkbookImportTarget,
  options: WorkbookImportOptions = {},
): Promise<WorkbookImportResult> {
  const bytes = await bytesOf(data);
  const names = await readXlsxSheetNames(bytes);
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
        merges: !!o.merges,
        freeze: !!o.freeze,
      });
      return { name, index, o, sheet };
    }),
  );

  const gridOf = (s: (typeof read)[number]): Grid<any> | null => {
    if (target instanceof SheetLinker) return target.getSheet(s.name) ?? null;
    if (Array.isArray(target)) return target[s.index] ?? null;
    if (typeof target === 'function')
      return (
        target({
          name: s.name,
          index: s.index,
          headers: s.o.header === false ? [] : (s.sheet.cells[0] ?? []),
          sheet: s.sheet,
        }) ?? null
      );
    const key = Object.keys(target).find((k) => k.toLowerCase() === s.name.toLowerCase());
    return key === undefined ? null : target[key];
  };
  const grids = read.map(gridOf);

  // grids that are not sheets of a workbook yet: linked by their names in the file, into the
  // workbook the others belong to, else into a new one
  let links: SheetLinker | null = null;
  const loose = grids
    .map((grid, i) => ({ grid, name: read[i].name }))
    .filter((x): x is { grid: Grid<any>; name: string } => !!x.grid && !linkerOf(x.grid));
  if (loose.length) {
    const known = grids.map((g) => (g ? linkerOf(g) : undefined)).find((l) => !!l);
    const into = known instanceof SheetLinker ? known : (links = new SheetLinker());
    for (const { grid, name } of loose) {
      if (into.getSheet(name)) continue; // the name is taken: the grid stays on its own
      into.link(name, grid);
    }
  }

  const sheets: WorkbookImportResult['sheets'] = [];
  const pending = new Map<string, { grid: Grid<any>; formulas: PendingFormulas }>();
  read.forEach((s, i) => {
    const grid = grids[i];
    if (!grid) {
      sheets.push({ name: s.name, grid: null, result: null });
      return;
    }
    const { result, pending: formulas } = coreOf(grid).importer.sheet(s.sheet, s.o, true);
    if (formulas) pending.set(s.name.toLowerCase(), { grid, formulas });
    sheets.push({ name: s.name, grid, result });
  });

  // the formulas, now that every sheet's rows are in their grids
  for (const { grid, formulas } of pending.values()) {
    const own = linkerOf(grid);
    formulas.write((name) => {
      const hit = pending.get(name.toLowerCase());
      if (!hit || !own || linkerOf(hit.grid) !== own) return null;
      const sheetName = own.nameOf?.(coreOf(hit.grid).columns);
      return sheetName === undefined ? null : { name: sheetName, places: hit.formulas.places };
    });
  }
  for (const l of new Set(grids.map((g) => (g ? linkerOf(g) : undefined))))
    if (l instanceof SheetLinker) l.recalculate();
  return { sheets, links };
}

/** The workbook a grid is a sheet of, if any. */
function linkerOf(grid: Grid<any>) {
  return coreOf(grid).columns.links;
}
