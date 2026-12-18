import type {
  CellFormat,
  FreezePanes,
  ImportOptions,
  ImportResult,
  MergeArea,
  RichTextRun,
  RowNode,
} from '../types';
import type { Column } from '../model/ColumnModel';
import type { GridCore } from '../core/GridCore';
import type { CellUpdate } from './EditService';
import { parseDelimited } from '../export/delimited';
import type { ImportCell, XlsxReadName, XlsxReadSheet } from '../import/readXlsx';
import type { FromExcelContext, ImportedSheetPlaces } from '../import/fromExcelFormula';
import { BUILTIN_FUNCTIONS, isValidName } from '../formula/formula';
import { LAZY_FUNCTIONS } from '../formula/library';
import { isSame, toDateInputValue } from '../utils/value';
import { safeUrl } from '../utils/url';
import { richValue } from '../utils/richText';

/** What a sheet of a file brings besides its cells, by place in its table of cells. */
export type ImportMeta = Pick<XlsxReadSheet, 'notes' | 'formats'> &
  Partial<
    Pick<
      XlsxReadSheet,
      'name' | 'formulas' | 'merges' | 'freeze' | 'names' | 'protection' | 'links' | 'richText'
    >
  > & {
    /** The merged ranges of the sheet, to find header rows over several lines (`'auto'`). */
    headerMerges?: XlsxReadSheet['merges'];
  };

/**
 * The formulas of a sheet imported with `defer`, written once every sheet of the workbook is
 * in its grid (`importWorkbook`): references to other sheets need their places.
 */
export interface PendingFormulas {
  /** Where the file's columns and rows went in this grid's sheet. */
  places: ImportedSheetPlaces;
  /**
   * Writes the sheet's own defined names and its formulas, `sheet` finding the other sheets by
   * their name in the file; `names` are the workbook's names already defined (upper case).
   */
  write(
    sheet: (name: string) => { name: string; places: ImportedSheetPlaces } | null,
    names?: ReadonlySet<string>,
  ): void;
}

/** The options `xlsx: 'full'` stands for, under the ones given beside it. */
export function resolveImportOptions(o: ImportOptions): ImportOptions {
  if (o.xlsx !== 'full') return o;
  return {
    includeNotes: true,
    includeCellFormats: 'full',
    formulas: true,
    merges: true,
    freeze: true,
    names: true,
    protection: true,
    hyperlinks: true,
    richText: true,
    headerRows: 'auto',
    ...o,
  };
}

const norm = (s: unknown) =>
  String(s ?? '')
    .trim()
    .toLowerCase();

/** Reads CSV / TSV / .xlsx files and puts their rows into the grid, tracked as changes. */
export class ImportService<T> {
  constructor(private readonly g: GridCore<T>) {}

  /** The cells of a file: .xlsx (the first sheet, or `sheet`), or delimited text. */
  async readFile(
    file: Blob & { name?: string },
    separator?: string,
    sheet?: string | number,
  ): Promise<ImportCell[][]> {
    return (await this.readSheet(file, separator, sheet)).cells;
  }

  /** `readFile`, with the notes, formats and what `o` asks of an .xlsx sheet (none for text). */
  private async readSheet(
    file: Blob & { name?: string },
    separator?: string,
    sheet?: string | number,
    o: ImportOptions = {},
  ): Promise<Pick<XlsxReadSheet, 'cells' | 'notes' | 'formats'> & Partial<XlsxReadSheet>> {
    const bytes = await readBytes(file);
    const name = (file.name ?? '').toLowerCase();
    const zipped = bytes[0] === 0x50 && bytes[1] === 0x4b; // "PK"
    if (zipped || name.endsWith('.xlsx'))
      return this.g.need('excel').readXlsxSheet(bytes, {
        sheet,
        formats: o.includeCellFormats === 'full' ? 'full' : 'basic',
        formulas: !!o.formulas,
        merges: !!o.merges || o.headerRows === 'auto',
        richText: !!o.richText,
        freeze: !!o.freeze,
        names: !!o.names,
        protection: !!o.protection,
        hyperlinks: !!o.hyperlinks,
      });
    let text = new TextDecoder('utf-8').decode(bytes);
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const cells = parseText(text, separator ?? (name.endsWith('.tsv') ? '\t' : undefined));
    return { cells, notes: [], formats: [] };
  }

  /** Opens the browser's file picker, then imports the file. Null when nothing was picked. */
  pick(options: ImportOptions = {}): Promise<ImportResult | null> {
    return new Promise((resolve, reject) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept =
        '.csv,.tsv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      input.style.display = 'none';
      document.body.appendChild(input);
      input.addEventListener('change', () => {
        const file = input.files?.[0];
        input.remove();
        if (!file) return resolve(null);
        this.file(file, options).then(resolve, reject);
      });
      input.addEventListener('cancel', () => {
        input.remove();
        resolve(null);
      });
      input.click();
    });
  }

  async file(file: Blob & { name?: string }, options: ImportOptions = {}): Promise<ImportResult> {
    const o = resolveImportOptions(options);
    const sheet = await this.readSheet(file, o.separator, o.sheet, o);
    return this.table(sheet.cells, o, metaOf(sheet, o));
  }

  /**
   * Imports a sheet read by `readXlsxSheet` as `importFile` would. With `defer` its formulas
   * are not written yet but given back, for `importWorkbook`.
   */
  sheet(
    sheet: XlsxReadSheet,
    options: ImportOptions,
    defer: boolean,
  ): { result: ImportResult; pending: PendingFormulas | null } {
    const o = resolveImportOptions(options);
    let pending: PendingFormulas | null = null;
    const result = this.table(
      sheet.cells,
      o,
      metaOf(sheet, o),
      defer ? (p) => (pending = p) : null,
    );
    return { result, pending };
  }

  /**
   * Imports rows of cells, the first one being the headers unless `header: false`. `meta`
   * holds notes and formats by place in `table`, put on the rows added or updated, and the
   * formulas, merged ranges and frozen panes of an .xlsx sheet. `defer` gets the formulas
   * instead of writing them.
   */
  table(
    table: ImportCell[][],
    options: ImportOptions = {},
    meta: ImportMeta = { notes: [], formats: [] },
    defer: ((pending: PendingFormulas) => void) | null = null,
  ): ImportResult {
    const { g } = this;
    const mode = options.mode ?? 'append';
    const result: ImportResult = {
      added: 0,
      updated: 0,
      deleted: 0,
      skipped: 0,
      errors: 0,
      unmatched: [],
    };
    const header = options.header !== false;
    const headerLines = header ? headerLinesOf(table, options.headerRows, meta.headerMerges) : 0;
    const cols = this.mapColumns(
      header ? fileHeaders(table, headerLines, meta.headerMerges ?? []) : null,
      options,
      result,
    );
    const body = meta.links
      ? withLinks(table, meta.links, cols, headerLines)
      : table.slice(headerLines);

    const rows: T[] = [];
    // the place in `table` each row came from, for its notes and formats
    const lineOf = new Map<T, number>();
    // rich text by place in `table`, for the columns that keep it
    const rich = new Map<string, RichTextRun[]>();
    if (cols.some((c) => c?.def.richText))
      for (const x of meta.richText ?? []) rich.set(`${x.row}:${x.col}`, x.runs);
    for (const [k, line] of body.entries()) {
      if (line.every((v) => v === null || v === '')) {
        result.skipped++;
        continue;
      }
      const row = {} as T;
      lineOf.set(row, headerLines + k);
      cols.forEach((col, i) => {
        if (!col) return;
        const value = this.convert(col, line[i] ?? null);
        const runs = rich.size ? rich.get(`${headerLines + k}:${i}`) : undefined;
        // runs whose text is the value the column made of the cell (a text column)
        if (runs && col.def.richText && typeof value === 'string' && value === line[i])
          col.setValue(row, richValue(runs));
        else col.setValue(row, value);
      });
      rows.push(row);
    }

    const ask = { rows, mode };
    if (!g.events.ask('beforeImport', ask)) return result;
    let toAdd = ask.rows;
    // the node each line of the file ended in
    const landed = new Map<number, RowNode<T>>();
    const formulas = meta.formulas?.length ? meta.formulas : null;
    // with formulas, merges or panes, the rows and those are one undo step
    const names = meta.names?.length ? meta.names : null;
    const sheetParts = !!(formulas || names || meta.merges?.length || meta.freeze || defer);
    const land = () => {
      if (mode === 'update') {
        const key = this.keyColumn(options, cols);
        const known = new Map<string, (typeof g.rows.roots)[number]>();
        for (const n of g.rows.allNodes())
          if (n.state !== 'deleted') known.set(norm(key.getValue(n.data)), n);
        const items: CellUpdate<T>[] = [];
        const fresh: T[] = [];
        for (const row of toAdd) {
          const node = known.get(norm(key.getValue(row)));
          if (!node) {
            fresh.push(row);
            continue;
          }
          const at = lineOf.get(row);
          if (at !== undefined) landed.set(at, node);
          let changed = false;
          for (const col of cols) {
            if (!col || col === key) continue;
            const value = col.getValue(row);
            if (isSame(col.getValue(node.data), value)) continue;
            items.push({ node, col, value });
            changed = true;
          }
          if (changed) result.updated++;
        }
        if (items.length) g.edits.apply(items, 'import');
        toAdd = fresh;
      } else if (mode === 'replace') {
        const current = g.rows.allNodes().filter((n) => n.state !== 'deleted' && !n.parent);
        if (current.length) result.deleted = g.data.deleteRows(current).length;
      }

      if (toAdd.length) {
        const added = g.data.addRows(toAdd, { index: -1, focus: false });
        result.added = added.length;
        // rows come back in order unless a `beforeRowsAdd` handler changed the list
        if (added.length === toAdd.length)
          added.forEach((node, k) => {
            const at = lineOf.get(toAdd[k]);
            if (at !== undefined) landed.set(at, node);
          });
      }
      if (!sheetParts || !landed.size) return;
      if (formulas || names || defer) {
        const places = this.places(landed, cols, table.length);
        const pending: PendingFormulas = {
          places,
          write: (other, shared) => {
            const own = names ? this.applyNames(names, places, meta.name, other, shared) : null;
            const known = new Set([...(shared ?? []), ...(own ?? [])]);
            if (formulas)
              this.writeFormulas(formulas, landed, cols, places, meta.name, other, known);
          },
        };
        if (defer) defer(pending);
        else pending.write(() => null);
      }
      if (meta.merges?.length) this.applyMerges(meta.merges, landed, cols, headerLines);
      if (meta.freeze) this.applyFreeze(meta.freeze, cols, headerLines);
    };
    if (sheetParts) {
      g.history.batch(land);
      g.edits.emitHistory();
    } else land();
    if (landed.size && (meta.notes.length || meta.formats.length))
      this.applyMeta(meta, landed, cols);
    // the sheet's protection last: the import itself is not refused, and stays undoable
    if (meta.protection) g.protection.protect(meta.protection, false);
    if (result.added || result.updated)
      result.errors = g.edits.validateAll({ onlyChanged: true, focus: false }).length;
    g.events.emit('imported', { ...result, unmatched: [...result.unmatched] });
    return result;
  }

  /** Puts the file's notes and formats on the cells they were on, as one undo step each. */
  private applyMeta(
    meta: Pick<XlsxReadSheet, 'notes' | 'formats'>,
    landed: Map<number, RowNode<T>>,
    cols: Array<Column<T> | undefined>,
  ): void {
    const { g } = this;
    const cell = (row: number, col: number) => {
      const node = landed.get(row);
      const column = cols[col];
      return node && column ? { rowId: String(node.id), colId: column.colId } : null;
    };
    const notes = meta.notes.flatMap((n) => {
      const at = cell(n.row, n.col);
      return at ? [{ ...at, text: n.text }] : [];
    });
    if (notes.length) g.notes.set(notes, 'api');
    // one call per distinct format, as `set` lays one patch over its cells
    const byFormat = new Map<
      string,
      { format: CellFormat; cells: Array<{ rowId: string; colId: string }> }
    >();
    for (const f of meta.formats) {
      const at = cell(f.row, f.col);
      if (!at) continue;
      const key = JSON.stringify(f.format);
      let group = byFormat.get(key);
      if (!group) byFormat.set(key, (group = { format: f.format, cells: [] }));
      group.cells.push(at);
    }
    for (const { format, cells } of byFormat.values()) g.formats.set(cells, format, 'api');
  }

  /** The grid's sheet place of each file column and of each line of the file (-1: none). */
  private places(
    landed: Map<number, RowNode<T>>,
    cols: Array<Column<T> | undefined>,
    lines: number,
  ): ImportedSheetPlaces {
    const model = this.g.columns;
    const { index } = model.sheetRows();
    const rows = Array.from({ length: lines }, (_, i) => {
      const node = landed.get(i);
      return node ? (index.get(node.data) ?? -1) : -1;
    });
    return this.g.need('excel').importedPlaces(
      cols.map((c) => (c ? model.sheetColumns.indexOf(c) : -1)),
      rows,
    );
  }

  /** How references of the file and its names read in this grid (see `fromExcelFormula`). */
  private context(
    places: ImportedSheetPlaces,
    ownName: string | undefined,
    other: (name: string) => { name: string; places: ImportedSheetPlaces } | null,
    names: ReadonlySet<string>,
  ): FromExcelContext {
    const model = this.g.columns;
    const own = ownName?.toLowerCase();
    return {
      sheet: (name) =>
        name === undefined || name.toLowerCase() === own ? { places } : other(name),
      isName: model.isFieldName,
      builtin: (name) =>
        name in LAZY_FUNCTIONS || model.formulas.functions.get(name) === BUILTIN_FUNCTIONS[name],
      definedName: (name) => names.has(name.toUpperCase()),
    };
  }

  /**
   * The file's defined names the sheet sees as the grid's names, their addresses moved to
   * where the cells went, as one undo step; a name over another name goes in once that one
   * does. `shared` are the workbook's names already defined. Returns the names defined
   * (upper case).
   */
  private applyNames(
    names: XlsxReadName[],
    places: ImportedSheetPlaces,
    ownName: string | undefined,
    other: (name: string) => { name: string; places: ImportedSheetPlaces } | null,
    shared: ReadonlySet<string> = new Set(),
  ): Set<string> {
    const { g } = this;
    const done = new Map<string, { name: string; formula: string }>();
    const known = new Set(shared);
    const ctx = this.context(places, ownName, other, known);
    const { fromExcelName } = g.need('excel');
    let todo = names.filter((n) => isValidName(n.name) && !g.columns.isFieldName(n.name));
    for (let progress = true; progress && todo.length;) {
      progress = false;
      todo = todo.filter((n) => {
        const formula = fromExcelName(n.formula, ctx);
        if (formula === null) return true;
        done.set(n.name.toUpperCase(), { name: n.name, formula });
        known.add(n.name.toUpperCase());
        progress = true;
        return false;
      });
    }
    if (!done.size) return new Set();
    const before = { ...g.opts.names };
    const spelled = (key: string) =>
      Object.keys(before).find((k) => k.toUpperCase() === key) ?? null;
    const apply = (back: boolean) => {
      for (const [key, n] of done) {
        const old = spelled(key);
        if (back) {
          g.sheetSvc.defineName(n.name, null);
          if (old !== null) g.sheetSvc.defineName(old, before[old]);
        } else g.sheetSvc.defineName(n.name, n.formula);
      }
    };
    apply(false);
    g.history.push({ kind: 'sheet', undo: () => apply(true), redo: () => apply(false) });
    return new Set(done.keys());
  }

  /**
   * Writes the file's formulas into the cells they were on, as typed formulas of columns that
   * take them, addresses moved to where the cells went (`places`); other sheets of the file
   * through `other`. A formula that cannot be one keeps the value Excel saved. The cells an
   * array formula of more than one cell covers are cleared, as its result spills into them.
   */
  private writeFormulas(
    formulas: NonNullable<XlsxReadSheet['formulas']>,
    landed: Map<number, RowNode<T>>,
    cols: Array<Column<T> | undefined>,
    places: ImportedSheetPlaces,
    ownName: string | undefined,
    other: (name: string) => { name: string; places: ImportedSheetPlaces } | null,
    names: ReadonlySet<string>,
  ): void {
    const { g } = this;
    const ctx = this.context(places, ownName, other, names);
    const { fromExcelFormula } = g.need('excel');
    const items: CellUpdate<T>[] = [];
    for (const f of formulas) {
      const node = landed.get(f.row);
      const col = cols[f.col];
      if (!node || !col?.def.formulas) continue;
      const formula = fromExcelFormula(f.formula, ctx);
      if (!formula) continue;
      items.push({ node, col, value: formula });
      for (let r = f.row; r < f.row + (f.rows ?? 1); r++)
        for (let c = f.col; c < f.col + (f.cols ?? 1); c++) {
          const at = landed.get(r);
          const column = cols[c];
          if ((r !== f.row || c !== f.col) && at && column)
            items.push({ node: at, col: column, value: null });
        }
    }
    if (items.length) g.edits.apply(items, 'import');
  }

  /**
   * The file's merged ranges over imported rows and columns as merged cells, beside those the
   * grid has. Ranges in the header row, over a row or column that was not imported, or over
   * cells already merged are left out.
   */
  private applyMerges(
    merges: NonNullable<XlsxReadSheet['merges']>,
    landed: Map<number, RowNode<T>>,
    cols: Array<Column<T> | undefined>,
    headerLines: number,
  ): void {
    const { g } = this;
    const before = g.sheetSvc.getMerges();
    const key = (r: string | number, c: string) => `${r}\u0000${c}`;
    const taken = new Set<string>();
    for (const m of before)
      for (const r of m.rowIds ?? [m.rowId])
        for (const c of m.colIds ?? [m.colId]) taken.add(key(r, c));
    const fresh: MergeArea[] = [];
    areas: for (const m of merges) {
      if (m.row < headerLines) continue;
      const rowIds: string[] = [];
      const colIds: string[] = [];
      for (let r = m.row; r < m.row + m.rows; r++) {
        const node = landed.get(r);
        if (!node) continue areas;
        rowIds.push(String(node.id));
      }
      for (let c = m.col; c < m.col + m.cols; c++) {
        const col = cols[c];
        if (!col || colIds.includes(col.colId)) continue areas;
        colIds.push(col.colId);
      }
      if (rowIds.some((r) => colIds.some((c) => taken.has(key(r, c))))) continue;
      for (const r of rowIds) for (const c of colIds) taken.add(key(r, c));
      fresh.push({
        rowId: rowIds[0],
        colId: colIds[0],
        rowSpan: rowIds.length,
        colSpan: colIds.length,
        rowIds,
        colIds,
      });
    }
    if (!fresh.length) return;
    const after = [...before, ...fresh];
    g.sheetSvc.setMerges(after);
    g.history.push({
      kind: 'sheet',
      undo: () => g.sheetSvc.setMerges(before),
      redo: () => g.sheetSvc.setMerges(after),
    });
  }

  /**
   * The file's frozen panes as the grid's: the rows frozen under the header row, and as many
   * columns as the frozen file columns that were imported.
   */
  private applyFreeze(
    freeze: NonNullable<XlsxReadSheet['freeze']>,
    cols: Array<Column<T> | undefined>,
    headerLines: number,
  ): void {
    const { g } = this;
    const before: FreezePanes = g.sheetSvc.freeze;
    const after: FreezePanes = {
      rows: Math.max(0, freeze.rows - headerLines),
      columns: new Set(cols.slice(0, freeze.columns).filter(Boolean)).size,
    };
    if (before.rows === after.rows && before.columns === after.columns) return;
    g.sheetSvc.setFreeze(after);
    g.history.push({
      kind: 'sheet',
      undo: () => g.sheetSvc.setFreeze(before),
      redo: () => g.sheetSvc.setFreeze(after),
    });
  }

  /** Which column each file column goes to (undefined: not imported). */
  private mapColumns(
    headers: FileHeaders | null,
    options: ImportOptions,
    result: ImportResult,
  ): Array<Column<T> | undefined> {
    const { columns } = this.g;
    const data = columns.all.filter((c) => c.isData && (c.def.field || c.def.valueSetter));
    if (!headers) {
      // no header row: the shown columns, in order
      return columns.shown.filter((c) => data.includes(c));
    }
    // of columns with the same header, the one under the file column's groups, else (when the
    // file has groups) the first one no file column took yet; a flat file keeps the first
    const grouped = headers.groups.some((g) => g.length);
    const taken = new Set<Column<T>>();
    const pick = (list: Column<T>[], groups: string[]) => {
      if (list.length < 2) return list[0];
      const path = groups.map(norm).join('\u0000');
      return (
        list.find((c) => c.groups.map((g) => norm(g.header)).join('\u0000') === path) ??
        (grouped ? list.find((c) => !taken.has(c)) : undefined) ??
        list[0]
      );
    };
    return headers.names.map((h, i) => {
      const name = norm(h);
      const groups = headers.groups[i] ?? [];
      const wanted = options.columns?.[String(h ?? '').trim()];
      const col =
        (wanted !== undefined ? columns.get(wanted) : undefined) ??
        pick(
          data.filter((c) => norm(c.header) === name),
          groups,
        ) ??
        pick(
          data.filter((c) => norm(c.colId) === name || norm(c.def.field) === name),
          groups,
        );
      if (col) taken.add(col);
      if (!col && name) result.unmatched.push(String(h).trim());
      return col && data.includes(col) ? col : undefined;
    });
  }

  private keyColumn(options: ImportOptions, cols: Array<Column<T> | undefined>): Column<T> {
    const { columns } = this.g;
    const key = options.key
      ? (columns.get(options.key) ?? columns.all.find((c) => c.field === options.key))
      : (cols.find((c) => c?.colId === 'id' || c?.field === 'id') ?? undefined);
    if (!key)
      throw new Error("Import with mode 'update' needs `key`: the column that identifies a row");
    return key;
  }

  /** A cell from the file as a value of the column's type. */
  private convert(col: Column<T>, cell: ImportCell): unknown {
    if (cell === null || cell === '') return col.type === 'number' ? null : col.parse('');
    if (cell instanceof Date) {
      const day = toDateInputValue(cell);
      return col.type === 'date' ? day : col.parse(day);
    }
    if (typeof cell === 'number') {
      if (col.type === 'number' && !col.def.parser) return cell;
      if (col.type === 'select') {
        const opt = col.options.find((o) => o.value === cell);
        if (opt) return opt.value;
      }
      return col.parse(String(cell));
    }
    if (typeof cell === 'boolean') {
      return col.type === 'boolean' && !col.def.parser ? cell : col.parse(String(cell));
    }
    return col.parse(cell);
  }
}

/**
 * The body lines of `table` with the file's links in their cells: the address in a
 * `renderer: 'link'` column, a `HYPERLINK` formula (the cell's text as its label) in a
 * `formulas` column. Elsewhere the cell keeps its text. Unsafe addresses are left out.
 */
function withLinks<T>(
  table: ImportCell[][],
  links: NonNullable<XlsxReadSheet['links']>,
  cols: Array<Column<T> | undefined>,
  headerLines: number,
): ImportCell[][] {
  const body = table.slice(headerLines);
  const copied = new Set<number>();
  const quote = (s: string) => `"${s.replace(/"/g, '""')}"`;
  for (const l of links) {
    const r = l.row - headerLines;
    const col = cols[l.col];
    const url = safeUrl(l.url);
    if (r < 0 || r >= body.length || !col || !url) continue;
    const link = col.def.renderer === 'link';
    if (!link && !col.def.formulas) continue;
    if (!copied.has(r)) {
      body[r] = [...body[r]];
      copied.add(r);
    }
    const text = body[r][l.col];
    const label = text === null || text === undefined || text === '' ? url : String(text);
    body[r][l.col] = link
      ? url
      : label === url
        ? `=HYPERLINK(${quote(url)})`
        : `=HYPERLINK(${quote(url)},${quote(label)})`;
  }
  return body;
}

/** The parts of a read sheet that the options ask for. */
function metaOf(sheet: Partial<XlsxReadSheet>, o: ImportOptions): ImportMeta {
  return {
    name: sheet.name,
    notes: o.includeNotes ? (sheet.notes ?? []) : [],
    formats: o.includeCellFormats
      ? (sheet.formats ?? [])
      : o.protection
        ? (sheet.formats ?? []).flatMap((f) =>
            f.format.locked === false ? [{ ...f, format: { locked: false } }] : [],
          )
        : [],
    ...(o.formulas && sheet.formulas ? { formulas: sheet.formulas } : {}),
    ...(o.merges && sheet.merges ? { merges: sheet.merges } : {}),
    ...(o.freeze && sheet.freeze ? { freeze: sheet.freeze } : {}),
    ...(o.names && sheet.names ? { names: sheet.names } : {}),
    ...(o.protection && sheet.protection ? { protection: sheet.protection } : {}),
    ...(o.hyperlinks && sheet.links?.length ? { links: sheet.links } : {}),
    ...(o.richText && sheet.richText ? { richText: sheet.richText } : {}),
    ...(o.headerRows === 'auto' && sheet.merges ? { headerMerges: sheet.merges } : {}),
  };
}

/**
 * How many lines at the top of `table` are headers: `rows` when it is a number; with
 * `'auto'`, as many as the merged cells at the top take (a cell merged down over the header
 * lines, a group merged across columns has its columns' headers on the line below); else 1.
 */
export function headerLinesOf(
  table: ImportCell[][],
  rows: ImportOptions['headerRows'],
  merges: XlsxReadSheet['merges'] = [],
): number {
  if (typeof rows === 'number') return Math.max(0, Math.min(Math.floor(rows) || 0, table.length));
  if (rows !== 'auto') return 1;
  let lines = 1;
  for (let grew = true; grew;) {
    grew = false;
    for (const m of merges) {
      if (m.row >= lines) continue;
      const group = m.rows === 1 && m.cols > 1 && m.row === lines - 1;
      const end = group ? lines + 1 : m.row + m.rows;
      if (end > lines && end < table.length) {
        lines = end;
        grew = true;
      }
    }
  }
  return lines;
}

/** Each file column's header (the last header line) and the groups above it, outermost first. */
export interface FileHeaders {
  names: ImportCell[];
  groups: string[][];
}

/**
 * The headers of the file's columns over `lines` header lines: a merged cell gives its text
 * to every cell it covers; a group is a merged (or plain) cell above the last line that is
 * not the column's own header merged down.
 */
export function fileHeaders(
  table: ImportCell[][],
  lines: number,
  merges: NonNullable<XlsxReadSheet['merges']>,
): FileHeaders {
  const width = Math.max(0, ...table.slice(0, lines).map((r) => r.length));
  const owner = (r: number, c: number) =>
    merges.find((m) => r >= m.row && r < m.row + m.rows && c >= m.col && c < m.col + m.cols);
  const label = (r: number, c: number): { text: ImportCell; area: unknown } => {
    const m = owner(r, c);
    return m
      ? { text: table[m.row]?.[m.col] ?? null, area: m }
      : { text: table[r]?.[c] ?? null, area: null };
  };
  const names: ImportCell[] = [];
  const groups: string[][] = [];
  for (let c = 0; c < width; c++) {
    const leaf = lines ? label(lines - 1, c) : { text: null, area: null };
    names.push(leaf.text);
    const path: string[] = [];
    const seen = new Set<unknown>([leaf.area]);
    for (let r = 0; r < lines - 1; r++) {
      const l = label(r, c);
      const text = String(l.text ?? '').trim();
      if (!text || (l.area !== null && seen.has(l.area))) continue;
      seen.add(l.area);
      path.push(text);
    }
    groups.push(path);
  }
  return { names, groups };
}

/** Delimited text; the separator is guessed from the first line unless given. */
export function parseText(text: string, separator?: string): ImportCell[][] {
  let sep = separator;
  if (!sep) {
    const line = text.slice(0, text.search(/\r?\n|$/));
    const counts = ['\t', ';', ','].map((s) => ({ s, n: line.split(s).length - 1 }));
    sep = counts.sort((a, b) => b.n - a.n)[0].n > 0 ? counts[0].s : ',';
  }
  const rows = parseDelimited(text, sep);
  while (rows.length && rows[rows.length - 1].every((v) => v === '')) rows.pop();
  return rows;
}

/** A file's bytes (FileReader where `Blob.arrayBuffer` is missing). */
function readBytes(file: Blob): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === 'function')
    return file.arrayBuffer().then((b) => new Uint8Array(b));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
}
