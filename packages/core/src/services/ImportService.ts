import type { CellFormat, ImportOptions, ImportResult, RowNode } from '../types';
import type { Column } from '../model/ColumnModel';
import type { GridCore } from '../core/GridCore';
import type { CellUpdate } from './EditService';
import { parseDelimited } from '../export/delimited';
import { readXlsxSheet, type ImportCell, type XlsxReadSheet } from '../import/readXlsx';
import { isSame, toDateInputValue } from '../utils/value';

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

  /** `readFile`, with the notes and formats of an .xlsx sheet (none for text). */
  private async readSheet(
    file: Blob & { name?: string },
    separator?: string,
    sheet?: string | number,
    formats: 'basic' | 'full' = 'basic',
  ): Promise<Pick<XlsxReadSheet, 'cells' | 'notes' | 'formats'>> {
    const bytes = await readBytes(file);
    const name = (file.name ?? '').toLowerCase();
    const zipped = bytes[0] === 0x50 && bytes[1] === 0x4b; // "PK"
    if (zipped || name.endsWith('.xlsx')) return readXlsxSheet(bytes, { sheet, formats });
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
    const full = options.includeCellFormats === 'full';
    const sheet = await this.readSheet(
      file,
      options.separator,
      options.sheet,
      full ? 'full' : 'basic',
    );
    return this.table(sheet.cells, options, {
      notes: options.includeNotes ? sheet.notes : [],
      formats: options.includeCellFormats ? sheet.formats : [],
    });
  }

  /**
   * Imports rows of cells, the first one being the headers unless `header: false`. `meta`
   * holds notes and formats by place in `table`, put on the rows added or updated.
   */
  table(
    table: ImportCell[][],
    options: ImportOptions = {},
    meta: Pick<XlsxReadSheet, 'notes' | 'formats'> = { notes: [], formats: [] },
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
    const cols = this.mapColumns(header ? (table[0] ?? []) : null, options, result);
    const body = header ? table.slice(1) : table;

    const rows: T[] = [];
    // the place in `table` each row came from, for its notes and formats
    const lineOf = new Map<T, number>();
    for (const [k, line] of body.entries()) {
      if (line.every((v) => v === null || v === '')) {
        result.skipped++;
        continue;
      }
      const row = {} as T;
      lineOf.set(row, header ? k + 1 : k);
      cols.forEach((col, i) => {
        if (col) col.setValue(row, this.convert(col, line[i] ?? null));
      });
      rows.push(row);
    }

    const ask = { rows, mode };
    if (!g.events.ask('beforeImport', ask)) return result;
    let toAdd = ask.rows;
    // the node each line of the file ended in
    const landed = new Map<number, RowNode<T>>();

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
    if (landed.size && (meta.notes.length || meta.formats.length))
      this.applyMeta(meta, landed, cols);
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

  /** Which column each file column goes to (undefined: not imported). */
  private mapColumns(
    headers: ImportCell[] | null,
    options: ImportOptions,
    result: ImportResult,
  ): Array<Column<T> | undefined> {
    const { columns } = this.g;
    const data = columns.all.filter((c) => c.isData && (c.def.field || c.def.valueSetter));
    if (!headers) {
      // no header row: the shown columns, in order
      return columns.shown.filter((c) => data.includes(c));
    }
    return headers.map((h) => {
      const name = norm(h);
      const wanted = options.columns?.[String(h ?? '').trim()];
      const col =
        (wanted !== undefined ? columns.get(wanted) : undefined) ??
        data.find((c) => norm(c.header) === name) ??
        data.find((c) => norm(c.colId) === name || norm(c.def.field) === name);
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
