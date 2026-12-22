import type {
  CellFormat,
  CellStyle,
  ColumnDef,
  ConditionalFormat,
  FilterCondition,
  ExportChart,
  ExportOptions,
  PdfOptions,
  PrintOptions,
  RichTextRun,
  RowNode,
  WordOptions,
} from '../../types';
import type { Column } from '../../model/ColumnModel';
import { columnNumFmt } from '../../export/numFmt';
import type { GridCore } from '../../core/GridCore';

declare module '../../core/modules' {
  interface FeatureServices<T> {
    /** CSV, Excel, PDF, Word export and print (`exportCsv`, `print`). */
    export: ExportService<T>;
  }
}
import { toDelimited } from '../../export/delimited';
import { DOCX_MIME, type DocxLayout } from '../../export/docx';
import type { PdfImage } from '../../export/pdf/pdf';

import {
  cssBorder,
  type PrintAlign,
  type PrintCell,
  type PrintRow,
  type PrintTable,
} from '../../export/pdf/table';
import { formatWithCode } from '../../formula/textformat';
import {
  isRichTextCell,
  sheetNames,
  toArgb,
  XLSX_MIME,
  type XlsxCell,
  type XlsxCellIsOperator,
  type XlsxConditionalFormat,
  type XlsxConditionalRule,
  type XlsxChart,
  type XlsxDefinedName,
  type XlsxFormulaCell,
  type XlsxSheet,
} from '../../export/xlsx';
import type { ExcelFormula, ExcelFormulaContext, SheetLayout } from '../../export/excelFormula';
import type { WorkbookFormulaLinks } from '../../export/workbookLinks';
import { isErrorCode, isValidName } from '../../formula/formula';
import { conditionalFormat, type ColorMix } from '../../ui/conditional';
import { srcOf } from '../../ui/renderers/media';
import { downloadBlob } from '../../ui/elements';
import { getPath, toDate, toDateInputValue, toNumber, toSerial } from '../../utils/value';
import { cleanRuns, isRichText, plainValue } from '../../utils/richText';
import { columnLetter } from '../../formula/a1';
import { columnRange } from '../../ui/sparkline';
import { rowSpanRuns, type SpanRuns } from '../../model/rowspan';
import { adjacentSpan } from '../../services/SheetService';
import { chartSources, type ChartSource } from '../../ui/RangeChart';
import { SLOTS } from '../../ui/chartParts';
import { cellImages } from '../../export/cellLook';
import { cellLink, linkable } from '../../export/links';
import { TIMELINE_COLOR, timelineCells } from '../../export/timelineCells';

/** The defined names of an exported sheet: one by its name, and all the file can hold. */
interface ExportNames {
  lookup(name: string): { name: string; range: boolean } | null;
  entries(): XlsxDefinedName[];
}

/** A formula of an exported cell, with the cells its result spills over. */
type CellFormula = ExcelFormula & { spill?: { rows: number; cols: number } };

/** The range chart kinds Excel draws natively, as `XlsxChart` types (combo: bars and lines). */
const NATIVE_CHARTS: Partial<Record<string, XlsxChart['type']>> = {
  bar: 'bar',
  line: 'line',
  pie: 'pie',
  combo: 'bar',
  area: 'area',
  scatter: 'scatter',
  doughnut: 'doughnut',
  stackedBar: 'bar',
  percentBar: 'bar',
  stackedArea: 'area',
};

/** The stacked range chart kinds, as an `XlsxChart` grouping. */
const STACKED: Partial<Record<string, XlsxChart['grouping']>> = {
  stackedBar: 'stacked',
  percentBar: 'percentStacked',
  stackedArea: 'stacked',
};

/** The slices a pie or doughnut draws at most, the last one "Other" (`SLOTS` of the charts). */
const PIE_SLICES = SLOTS;

/** Excel's SUBTOTAL function numbers of the built-in aggregates (count: COUNTA). */
/** A link cell without a format of its own: Excel's Hyperlink style, blue and underlined. */
const LINK_FORMAT: CellFormat = { color: '#0563c1', underline: true };

const SUBTOTAL_CODES: Record<string, number> = { sum: 9, avg: 1, count: 3, min: 5, max: 4 };

/** CSV and Excel export of what is displayed. */
/** A CSS colour as `#rrggbb` when it is hex or `rgb()`, else null. */
function hexOf(css: string | null): string | null {
  const argb = css ? toArgb(css) : null;
  return argb ? `#${argb.slice(2)}` : null;
}

export class ExportService<T> {
  constructor(private readonly g: GridCore<T>) {}

  /** The Excel module's writers (`gridnova/modules/excel`); throws without it. */
  private get xl() {
    return this.g.need('excel');
  }

  private columns(o: ExportOptions): Column<T>[] {
    const { g } = this;
    // with the columns `responsive` hid for lack of room
    let cols = g.columns.shown.filter((c) => c.isData);
    if (o.columns)
      cols = o.columns.map((id) => g.columns.get(id)).filter((c): c is Column<T> => !!c);
    const r = g.selection.range;
    if (o.onlySelected && r) {
      cols = cols.filter((c) => {
        const i = g.columns.displayed.indexOf(c);
        return i >= r.startCol && i <= r.endCol;
      });
    }
    return cols;
  }

  private rows(o: ExportOptions): RowNode<T>[] {
    // every page, or the selected cells of the page on screen
    let rows = this.g.pipeline.rows;
    const r = this.g.selection.range;
    if (o.onlySelected && r) rows = this.g.display.rows.slice(r.startRow, r.endRow + 1);
    else if (o.includeHiddenRows && this.g.view.hiddenRows.size && !this.g.server.active) {
      const { g } = this;
      rows = g.viewRows.compute(g.view.pipelineInput(true)).rows;
      // the pass above wrote group and parent totals with the hidden rows: put back the view's
      g.viewRows.compute(g.view.pipelineInput());
    }
    if (o.includeGroupRows === false) rows = this.dataRowsOf(rows);
    if (this.g.server.active) rows = rows.filter((n) => !n.loading); // only loaded rows
    return rows;
  }

  /**
   * `rows` without their group and total rows: an open group's rows follow it in the list, a
   * closed group's are written in its place, so no data row is lost. A pivot's rows and a
   * server's groups are not expanded: the pivot's rows are its data, and a server group's
   * rows are not in the browser until it opens.
   */
  private dataRowsOf(rows: RowNode<T>[]): RowNode<T>[] {
    if (this.g.pivot.active || this.g.server.active) return rows.filter((n) => !n.group);
    // a closed group's own rows, inner groups' included, are not in the list
    return rows.flatMap((n) => (!n.group ? [n] : n.total || n.expanded ? [] : n.group.leaves));
  }

  /**
   * Row spans (`column.rowSpan`) over the exported rows, by column: they are worked out again
   * here because an export covers every page, not just the rows on screen.
   */
  private rowSpans(cols: Column<T>[], rows: RowNode<T>[]): Map<Column<T>, SpanRuns> {
    const out = new Map<Column<T>, SpanRuns>();
    const open = (i: number) => !rows[i].group && !rows[i].loading;
    for (const c of cols) {
      const fn = c.def.rowSpan;
      if (!fn) continue;
      const runs = rowSpanRuns(rows.length, (i) => fn(this.g.cellParams(rows[i], c, i)), open);
      if (runs.end.some((e, i) => e !== i)) out.set(c, runs);
    }
    return out;
  }

  private format(c: Column<T>, v: unknown, node?: RowNode<T>): string {
    const params = node ? this.g.cellParams(node, c, -1) : { value: v };
    return c.format(v, params, this.g.opts.locale);
  }

  /**
   * CSV is data to read back: group rows are left out unless `includeGroupRows` asks for them,
   * except in a pivot (its rows are its data) and with server groups.
   */
  csv(options: ExportOptions = {}): string {
    const o: ExportOptions = {
      ...options,
      includeGroupRows: options.includeGroupRows ?? (this.g.pivot.active || this.g.server.active),
    };
    const cols = this.columns(o);
    const formatted = o.formatted ?? true;
    const tree = this.g.dataTreeColumn;
    const lines: string[][] = [cols.map((c) => c.header)];
    const rows = this.rows(o);
    const spans = this.rowSpans(cols, rows);
    const timelines = timelineCells(cols, rows, this.g.opts.locale);
    rows.forEach((node, i) => {
      lines.push(
        cols.map((c) => {
          if (spans.get(c) && spans.get(c)!.start[i] !== i) return ''; // under a row span
          if (node.group) {
            if (c === tree) return groupText(node);
            const v = node.group.aggregates[c.colId];
            if (v === undefined || v === null) return '';
            return formatted ? this.format(c, v) : String(v);
          }
          const timeline = timelines.get(c);
          if (timeline) return timeline(node).text;
          const v = c.valueOf(node);
          if (formatted) return this.format(c, v, node);
          if (v === null || v === undefined) return '';
          return c.type === 'date' ? toDateInputValue(v) : String(plainValue(v));
        }),
      );
    });
    return toDelimited(lines, o.separator ?? ',', '\r\n');
  }

  downloadCsv(o: ExportOptions = {}): void {
    // BOM so Excel reads UTF-8 (accents, CJK) correctly
    const blob = new Blob(['﻿', this.csv(o)], { type: 'text/csv;charset=utf-8' });
    downloadBlob(blob, withExt(o.fileName ?? 'export', 'csv'));
  }

  /** .xlsx bytes: header groups, group rows (outlined), totals, number and date formats. */
  excel(o: ExportOptions = {}): Uint8Array {
    return this.xl.buildXlsx(this.sheet(o));
  }

  /** `excel`, with the pictures of `includeImages` loaded and placed. */
  async excelAsync(o: ExportOptions = {}): Promise<Uint8Array> {
    return this.xl.buildXlsx(await this.sheetAsync(o));
  }

  /**
   * `sheet`, with the pictures of `includeImages` loaded and `charts` placed under the rows:
   * as pictures, or with `chartFormat: 'native'` as Excel charts where they can be.
   */
  async sheetAsync(o: ExportOptions = {}, book?: WorkbookFormulaLinks): Promise<XlsxSheet> {
    const built = this.build(o, book);
    const plain = built.sheet;
    const sheet = o.includeImages ? await this.xl.loadImages(plain, o.loadImage) : plain;
    if (!o.charts?.length) return sheet;
    // each chart in a row of its own, after an empty row
    const rows = [...sheet.rows];
    const images = [...(sheet.images ?? [])];
    const charts: XlsxChart[] = [];
    for (const chart of o.charts) {
      const native = this.nativeChart(o, chart, built.cols, built.list);
      if (native) {
        rows.push([]);
        charts.push({ ...native, row: rows.length });
        rows.push([]);
        continue;
      }
      const canvas = await chart.toCanvas(2);
      rows.push([]);
      images.push({
        row: rows.length,
        col: 0,
        data: pngBytes(canvas),
        width: Math.round(canvas.width / 2),
        height: Math.round(canvas.height / 2),
      });
      rows.push([]);
    }
    return { ...sheet, rows, images, ...(charts.length ? { charts } : {}) };
  }

  /**
   * With `chartFormat: 'native'`, a range chart of this grid as a native Excel chart over the
   * exported cells (row 0, placed by the caller), or null to draw it as a picture: a kind
   * not written natively (histogram, waterfall, treemap, heatmap, radar, box plot), a pivot
   * chart, a chart of
   * another grid, rows not side by side in the file in the chart's order, a column of the
   * chart not exported, formatted text instead of numbers.
   */
  private nativeChart(
    o: ExportOptions,
    chart: ExportChart,
    cols: Column<T>[],
    list: RowNode<T>[],
  ): XlsxChart | null {
    if (o.chartFormat !== 'native' || o.formatted) return null;
    const src = chartSources.get(chart)?.();
    if (!src || src.grid !== this.g) return null;
    const type = NATIVE_CHARTS[src.type];
    if (!type) return null;
    const hidden = new Set(src.format.hidden ?? []);
    const shown = src.values
      .map((c, slot) => ({ c: c as Column<T>, slot, col: cols.indexOf(c as Column<T>) }))
      .filter((x) => !hidden.has(x.c.colId));
    const label = src.label ? cols.indexOf(src.label as Column<T>) : -1;
    if (!shown.length || shown.some((x) => x.col < 0) || (src.label && label < 0)) return null;
    // the chart's rows must be one run of the file's rows, in the same order
    const index = new Map(list.map((n, i) => [n, i]));
    const from = index.get(src.rows[0] as RowNode<T>);
    if (from === undefined || !src.rows.every((n, k) => index.get(n as RowNode<T>) === from + k))
      return null;
    const to = from + src.rows.length - 1;
    const round = type === 'pie' || type === 'doughnut';
    const grouping = STACKED[src.type];
    // each series' kind as the chart draws it: combo's first series as bars, the rest lines;
    // a stacked chart draws every series alike, on one axis
    const kinds = shown.map((x, i) =>
      grouping
        ? (type as 'bar' | 'area')
        : (src.series[x.c.colId]?.type ??
          (src.type === 'combo' ? (i ? 'line' : 'bar') : (type as 'bar' | 'line' | 'area'))),
    );
    const f = src.format;
    const color = (key: string, slot: number) => f.colors?.[key] ?? src.slotColor(slot);
    // a scatter plots its first series as x against the others (numbered with one series)
    const scatterX = type === 'scatter' && shown.length > 1 ? shown[0] : null;
    const ys = scatterX ? shown.slice(1) : shown;
    const out: XlsxChart = {
      row: 0,
      col: 0,
      width: src.size.width,
      height: src.size.height,
      type,
      ...(grouping ? { grouping } : {}),
      ...(src.title ? { title: src.title } : {}),
      ...(src.label && type !== 'scatter' ? { categories: { col: label, from, to } } : {}),
      ...(type === 'scatter' ? {} : { categoryLabels: src.categories }),
      ...(scatterX ? { xValues: { col: scatterX.col, from, to } } : {}),
      series: ys.map((x) => ({
        name: x.c.header,
        values: { col: x.col, from, to },
        ...(round || type === 'scatter' ? {} : { type: kinds[shown.indexOf(x)] }),
        ...(!grouping && src.series[x.c.colId]?.axis === 'secondary' ? { secondary: true } : {}),
        color: color(x.c.colId, x.slot),
      })),
      ...(round ? this.slices(src, shown[0].c.colId, color) : {}),
      ...(f.legend ? { legend: f.legend } : {}),
      ...(f.dataLabels ? { dataLabels: true } : {}),
      ...(f.xTitle ? { xTitle: f.xTitle } : {}),
      ...(f.yTitle ? { yTitle: f.yTitle } : {}),
      ...(f.yMin !== undefined ? { yMin: f.yMin } : {}),
      ...(f.yMax !== undefined ? { yMax: f.yMax } : {}),
    };
    return out;
  }

  /**
   * The slice colors of a pie or doughnut of series `colId`, as the grid paints them: by the
   * slice's place among the values above zero (the eighth is "Other"), unless the format
   * names a color for the category; and the name of the folded slice.
   */
  private slices(
    src: ChartSource,
    colId: string,
    color: (key: string, slot: number) => string | undefined,
  ): Pick<XlsxChart, 'pointColors' | 'other' | 'otherColor'> {
    const values = src.data.series.find((s) => s.colId === colId)?.values ?? [];
    const other = this.g.text('chartOther');
    let k = 0;
    const pointColors = src.categories.map((name, i) =>
      (values[i] ?? 0) > 0 ? color(name, k++) : undefined,
    );
    return { pointColors, other, otherColor: color(other, PIE_SLICES - 1) };
  }

  /**
   * Where the sheet's cells (as formulas address them) go in the file `sheet(o)` writes: for
   * the formulas of other sheets of a workbook that read this one.
   */
  formulaLayout(o: ExportOptions = {}): SheetLayout {
    const cols = this.columns(o);
    return this.layoutOf(cols, this.rows(o), headerRows(cols, true).length + 1);
  }

  private layoutOf(cols: Column<T>[], list: RowNode<T>[], first: number): SheetLayout {
    const model = this.g.columns;
    const { rows, index } = model.sheetRows();
    const rowOut = new Array<number>(rows.length).fill(0);
    list.forEach((n, i) => {
      const k = n.group ? undefined : index.get(n.data);
      if (k !== undefined) rowOut[k] = first + i;
    });
    return this.xl.sheetLayout(
      model.sheetColumns.map((c) => cols.indexOf(c)),
      rowOut,
    );
  }

  /** Whether the file can hold formulas: not `formulas: 'values'`, formatted, pivot or server rows. */
  private writesFormulas(o: ExportOptions): boolean {
    const { g } = this;
    const mode = o.formulas ?? 'cells';
    return !(mode === 'values' || o.formatted || g.pivot.active || g.server.active);
  }

  /**
   * The grid's named ranges and constants (`names`, and a workbook's shared ones) as the
   * file's defined names: each definition turned into Excel's with absolute references and
   * the sheet's name in the file (`Prices` → `'Sheet1'!$C$2:$C$21`), worked out when first
   * used. A name whose definition the file cannot hold (a field of the row, rows not side by
   * side, a function Excel lacks), or whose spelling Excel reads as a reference, is left out:
   * formulas using it keep their value. Null when there are none or the file holds no formulas.
   */
  private namesOf(
    o: ExportOptions,
    layout: () => SheetLayout,
    book: WorkbookFormulaLinks | undefined,
  ): ExportNames | null {
    if (!this.writesFormulas(o)) return null;
    const model = this.g.columns;
    const all = new Map<string, XlsxDefinedName>();
    const add = (names: Record<string, string> | undefined, workbook: boolean) => {
      for (const [name, f] of Object.entries(names ?? {})) {
        const t = String(f).trim();
        const formula = t.startsWith('=') ? t.slice(1) : t;
        if (isValidName(name) && formula)
          all.set(name.toUpperCase(), { name, formula, ...(workbook ? { workbook } : {}) });
      }
    };
    // the sheet's own names win over the workbook's, as in the grid
    add(model.links?.getNames?.(), true);
    add(this.g.opts.names, false);
    if (!all.size) return null;
    const fileName = book?.(model)?.name ?? sheetNames([o.sheetName ?? 'Sheet1'])[0];
    const done = new Map<string, { name: XlsxDefinedName; range: boolean } | null>();
    const busy = new Set<string>();
    const lookup = (name: string) => {
      const key = name.toUpperCase();
      if (done.has(key)) return done.get(key)!;
      const entry = all.get(key);
      // R1C1-style spellings (R, C, RC, R2C3) are references to Excel, never names
      if (!entry || busy.has(key) || /^(R|C|R\d*C\d*)$/i.test(name)) return null;
      busy.add(key);
      let fx: ExcelFormula | null;
      try {
        fx = this.xl.toExcelFormula(entry.formula, ctx);
      } finally {
        busy.delete(key);
      }
      const out = fx ? { name: { ...entry, formula: fx.formula }, range: !!fx.dynamic } : null;
      done.set(key, out);
      return out;
    };
    const ctx: ExcelFormulaContext = {
      // a field of the row has no place in a name: Excel would read it from the active cell
      name: () => null,
      isName: model.isFieldName,
      sheet: (name) => {
        if (name === undefined) return { name: fileName, layout: layout() };
        const other = model.links?.resolve(name);
        if (!other) return null;
        if (book) return book(other);
        return other === model ? { name: fileName, layout: layout() } : null;
      },
      absolute: true,
      dynamicArrays: true,
      definedName: (name) => {
        const d = lookup(name);
        return d && { name: d.name.name, range: d.range };
      },
    };
    return {
      lookup: ctx.definedName!,
      entries: () => [...all.keys()].flatMap((key) => lookup(key)?.name ?? []),
    };
  }

  /**
   * Turns the grid's formulas into Excel's for one exported sheet: `at` says which row (its
   * file row) and column the formula belongs to, for field names; `absolute` writes cell
   * addresses with `$` (conditional formatting, whose relative parts Excel moves); `dynamic`
   * lets results that spill through as dynamic-array formulas.
   */
  private translator(
    cols: Column<T>[],
    layout: () => SheetLayout,
    book: WorkbookFormulaLinks | undefined,
    names: ExportNames | null,
    { absolute = false, dynamic = false } = {},
  ): (
    src: string,
    at: { node?: RowNode<T>; column?: Column<T>; row: number },
  ) => ExcelFormula | null {
    const model = this.g.columns;
    let here: { node?: RowNode<T>; column?: Column<T>; row: number } = { row: 0 };
    const isField = (name: string) =>
      !!model.columnOf(name, false) || getPath(here.node?.data, name) !== undefined;
    const ctx: ExcelFormulaContext = {
      name: (name, bracket) => {
        // a named range or constant, unless a column or field of the row has the name
        if (!bracket && !isField(name) && model.formulas.nameFormula(name) !== undefined)
          return null;
        const col = model.columnOf(name, bracket);
        const i = col && col !== here.column ? cols.indexOf(col) : -1;
        return i < 0 ? null : { col: i, row: here.row };
      },
      isName: isField,
      sheet: (name) => {
        if (name === undefined) return { layout: layout() };
        const other = model.links?.resolve(name);
        if (!other) return null;
        if (book) return book(other);
        return other === model ? { layout: layout() } : null;
      },
      absolute,
      dynamicArrays: dynamic,
      // a column or field of the row wins over a name, as in the grid
      definedName: (name) => (names && !isField(name) ? names.lookup(name) : null),
    };
    const { toExcelFormula } = this.xl;
    return (src, at) => {
      here = at;
      return toExcelFormula(src, ctx);
    };
  }

  /**
   * The formula of an exported data cell as Excel's, or null to write its value: formulas
   * typed into `formulas` columns, and with `formulas: 'columns'` the column `formula`s.
   * Null for the whole sheet when nothing can hold one (pivot, server rows, formatted text).
   */
  private formulaCells(
    o: ExportOptions,
    cols: Column<T>[],
    layout: () => SheetLayout,
    book: WorkbookFormulaLinks | undefined,
    names: ExportNames | null,
  ): ((node: RowNode<T>, c: Column<T>, row: number) => CellFormula | null) | null {
    if (!this.writesFormulas(o)) return null;
    const columns = o.formulas === 'columns';
    if (!cols.some((c) => c.def.formulas || (columns && c.computed))) return null;
    const model = this.g.columns;
    const translate = this.translator(cols, layout, book, names, { dynamic: true });
    // a spilled result keeps its formula only when its cells lie together in the file as on
    // the sheet; otherwise Excel would spill it over other cells
    const spill = (node: RowNode<T>, column: Column<T>, fx: ExcelFormula): CellFormula | null => {
      const ext = model.spillExtent(column, node.data);
      if (!ext || ext.rows * ext.cols < 2) return fx;
      const at = model.sheetPlace(column, node.data);
      if (!at) return null;
      const { cols: colOut, rows: rowOut } = layout();
      if (colOut[at.col] < 0 || !rowOut[at.row]) return null;
      for (let dc = 1; dc < ext.cols; dc++)
        if (colOut[at.col + dc] !== colOut[at.col] + dc) return null;
      for (let dr = 1; dr < ext.rows; dr++)
        if (rowOut[at.row + dr] !== rowOut[at.row] + dr) return null;
      return { ...fx, spill: ext };
    };
    return (node, column, row) => {
      let src: string | undefined;
      if (column.computed) {
        if (columns) src = column.def.formula;
      } else if (column.def.formulas) {
        const raw = column.getRaw(node.data);
        if (column.isFormulaText(raw)) src = raw.slice(1);
      }
      if (src === undefined) return null;
      // the cell shows a label or formatted text: Excel would show the bare result
      if (
        column.labelled ||
        (column.def.formatter && !['number', 'date', 'boolean'].includes(column.type))
      )
        return null;
      const fx = translate(src, { node, column, row });
      return fx?.dynamic ? spill(node, column, fx) : fx;
    };
  }

  /**
   * `conditionalFormats: 'rules'`: the columns whose `conditionalFormats` (and `renderer:
   * 'bar'` data bars) Excel can work out itself, as its conditional formatting over their data
   * cells. A column is left to the static styles of `includeCellStyles` as a whole when one of
   * its rules cannot be written: a `when` function, `stop` before another rule, a test Excel
   * cannot make the same way. The rules go in reversed, so the grid's last rule has Excel's
   * first priority and wins where rules disagree, as in the grid.
   */
  private conditionalRules(
    o: ExportOptions,
    cols: Column<T>[],
    list: RowNode<T>[],
    first: number,
    layout: () => SheetLayout,
    book: WorkbookFormulaLinks | undefined,
    names: ExportNames | null,
  ): { formats: XlsxConditionalFormat[]; ruled: Set<Column<T>> } {
    const formats: XlsxConditionalFormat[] = [];
    const ruled = new Set<Column<T>>();
    if (o.conditionalFormats !== 'rules' || o.formatted || this.g.pivot.active)
      return { formats, ruled };
    // runs of data rows: group rows stay out of the ranges
    const runs: Array<[number, number]> = [];
    list.forEach((n, i) => {
      if (n.group) return;
      const run = runs[runs.length - 1];
      if (run && run[1] === i - 1) run[1] = i;
      else runs.push([i, i]);
    });
    if (!runs.length) return { formats, ruled };
    const top = first + runs[0][0];
    const translate = this.translator(cols, layout, book, names, { absolute: true });
    cols.forEach((c, col) => {
      const rules: XlsxConditionalRule[] = [];
      const cell = `${columnLetter(col)}${top}`;
      if (c.def.renderer === 'bar') {
        const bar = c.def.dataBar ?? {};
        // the grid's default scale: from 0, or from the lowest value when one is negative
        const min = bar.min ?? (columnRange(this.g, c).min < 0 ? undefined : 0);
        rules.push({
          type: 'dataBar',
          color: bar.color ?? '#4f46e5',
          ...(min === undefined ? {} : { min }),
          ...(bar.max === undefined ? {} : { max: bar.max }),
        });
      }
      const own = c.def.conditionalFormats ?? [];
      const written = own.length
        ? excelRules(
            c,
            own,
            cell,
            (f) => translate(f, { node: list[runs[0][0]], row: top })?.formula ?? null,
          )
        : [];
      if (written) {
        rules.push(...written);
        if (own.length) ruled.add(c);
      }
      if (rules.length) formats.push({ col, rows: runs, rules });
    });
    return { formats, ruled };
  }

  /**
   * The sheet `excel` writes, also for workbooks of several grids: with `chartFormat:
   * 'native'`, the `charts` that can be Excel charts under the rows (the others need the
   * async export to be drawn as pictures).
   */
  sheet(o: ExportOptions = {}, book?: WorkbookFormulaLinks): XlsxSheet {
    const { sheet, cols, list } = this.build(o, book);
    if (o.chartFormat !== 'native' || !o.charts?.length) return sheet;
    const rows = [...sheet.rows];
    const charts: XlsxChart[] = [];
    for (const chart of o.charts) {
      const native = this.nativeChart(o, chart, cols, list);
      if (!native) continue;
      rows.push([]);
      charts.push({ ...native, row: rows.length });
      rows.push([]);
    }
    return charts.length ? { ...sheet, rows, charts } : sheet;
  }

  /**
   * Link cells of one exported row (`renderer: 'link'`, HYPERLINK): a value gets Excel's
   * hyperlink and, in a link column, the label as its text; a HYPERLINK formula links by
   * itself. Both are blue and underlined unless the cell has a format of its own.
   */
  private links(
    cols: Column<T>[],
    linked: boolean[],
    node: RowNode<T>,
    out: XlsxCell[],
    at: number,
    formats: NonNullable<XlsxSheet['cellFormats']>,
    hyperlinks: NonNullable<XlsxSheet['hyperlinks']>,
  ): void {
    // this row's formats were pushed last
    const styled = new Set<number>();
    for (let k = formats.length - 1; k >= 0 && formats[k].row === at; k--)
      styled.add(formats[k].col);
    cols.forEach((c, col) => {
      const link = linked[col] && out[col] !== null ? cellLink(this.g.columns, c, node.data) : null;
      if (!link) return;
      const v = out[col];
      if (!v || typeof v !== 'object' || v instanceof Date) {
        hyperlinks.push({ row: at, col, url: link.url });
        if (c.def.renderer === 'link') out[col] = link.label;
      }
      if (!styled.has(col)) formats.push({ row: at, col, format: LINK_FORMAT });
    });
  }

  private build(
    o: ExportOptions,
    book: WorkbookFormulaLinks | undefined,
  ): { sheet: XlsxSheet; cols: Column<T>[]; list: RowNode<T>[] } {
    void this.xl; // an Excel sheet: fails at once without the module
    const { g } = this;
    const cols = this.columns(o);
    const formatted = o.formatted ?? false;
    const tree = g.dataTreeColumn;

    const value = (c: Column<T>, v: unknown, node?: RowNode<T>): XlsxCell => {
      if (v === null || v === undefined) return null;
      if (formatted) return this.format(c, v, node);
      if (c.labelled) return c.labelOf(v, node && !node.group ? node.data : undefined);
      if (c.type === 'number') return typeof v === 'number' ? v : Number(v);
      if (c.type === 'date') return toDate(v);
      if (c.type === 'boolean') return !!v;
      if (c.def.formatter && node) return this.format(c, v, node);
      // rich text as runs of an inline string
      if (isRichText(v)) return { richText: cleanRuns(v) };
      return typeof v === 'number' || typeof v === 'boolean' ? v : String(v);
    };

    const rows: XlsxCell[][] = [];
    const bold: number[] = [];
    // the rows that are not data (group rows, total rows, the footer): left out on import
    const summary: number[] = [];
    const outline: number[] = [];
    const notes: NonNullable<XlsxSheet['notes']> = [];
    const formats: NonNullable<XlsxSheet['cellFormats']> = [];
    const withNotes = o.includeNotes !== false;
    const withFormats = o.includeCellFormats !== false;
    // sheet protection in use: unlocked cells stay unlocked in the file, formats or not
    const withLocks = g.opts.protection !== undefined;
    const list = this.rows(o);
    const header = headerRows(cols, true);
    // the file row of the first data row: after the header rows
    const first = header.length + 1;
    let own: SheetLayout | undefined;
    const layout = () => (own ??= this.layoutOf(cols, list, first));
    const names = this.namesOf(o, layout, book);
    const conditional = this.conditionalRules(o, cols, list, first, layout, book, names);
    const looks = o.includeCellStyles ? this.looks(cols, conditional.ruled) : null;
    const images: NonNullable<XlsxSheet['images']> = [];
    const pictured = o.includeImages ? cols.map((c) => c.def.renderer === 'image') : null;
    const spans = this.rowSpans(cols, list);
    const merges = this.mergeAreas(cols, list, spans);
    const formulaOf = this.formulaCells(o, cols, layout, book, names);
    // link cells (`renderer: 'link'`, HYPERLINK): Excel's hyperlinks, blue and underlined
    const linked = cols.map((c) => linkable(g, c));
    const anyLinked = linked.some(Boolean);
    const hyperlinks: NonNullable<XlsxSheet['hyperlinks']> = [];
    // timeline columns: each row's dates, as text
    const timelines = timelineCells(cols, list, g.opts.locale);
    const drawBars = o.timelineBars !== false && timelines.size > 0;
    const shapes: NonNullable<XlsxSheet['shapes']> = [];
    const cell = (c: Column<T>, node: RowNode<T>): XlsxCell => {
      const timeline = timelines.get(c);
      if (timeline) return timeline(node).text || null;
      const v = c.valueOf(node);
      const fx = formulaOf?.(node, c, first + rows.length);
      if (!fx) return value(c, v, node);
      const out: XlsxFormulaCell = {
        formula: fx.formula,
        // #SPILL! is the spill's own code, not one of the engine's errors
        // a day (DATE, EDATE) is a day in any column, as Excel's serial number: not its text
        // in the export's time zone, nor (in a number column) milliseconds
        value:
          isErrorCode(v) || v === '#SPILL!'
            ? v
            : v instanceof Date && !Number.isNaN(v.getTime())
              ? c.type === 'number'
                ? toSerial(v)
                : v
              : (value(c, v, node) as XlsxFormulaCell['value']),
      };
      if (fx.array) out.array = true;
      if (fx.dynamic) out.dynamic = true;
      if (fx.spill) out.spill = fx.spill;
      return out;
    };
    // the cells a merged area covers, other than its first: blank, without notes or formats
    const covered = new Set<string>();
    for (const m of merges)
      for (let r = m.row; r < m.row + m.rows; r++)
        for (let c = m.col; c < m.col + (m.cols ?? 1); c++)
          if (r !== m.row || c !== m.col) covered.add(`${r}:${c}`);
    for (const [i, node] of list.entries()) {
      if (!node.group && (withNotes || withFormats || withLocks || looks || pictured))
        cols.forEach((c, col) => {
          if (covered.has(`${i}:${col}`)) return;
          const note = withNotes && g.notes.of(node, c.colId);
          if (note) notes.push({ row: rows.length, col, text: note });
          const stored = (withFormats || withLocks) && g.formats.of(node, c.colId);
          const own =
            (withFormats
              ? stored
              : stored && stored.locked === false
                ? { locked: false }
                : undefined) || undefined;
          // the grid's order: classes and rules, the user's format, then cellStyle
          const look = looks?.get(c)?.(node, i);
          const format = look ? merged(look.before, own, look.after) : own;
          if (format) formats.push({ row: rows.length, col, format });
          if (pictured?.[col]) {
            const src = srcOf(c.valueOf(node));
            const size = c.def.image ?? {};
            if (src)
              images.push({
                row: rows.length,
                col,
                src,
                ...(size.width ? { width: size.width } : {}),
                height: size.height ?? Math.max(8, g.rowHeight - 4),
              });
          }
        });
      // timeline columns: the bar, a shape in the cell
      if (drawBars && !node.group)
        cols.forEach((c, col) => {
          const cell = timelines.get(c)?.(node);
          if (!cell?.bar) return;
          const { bar, text } = cell;
          const label = c.def.timeline?.label;
          const name =
            typeof label === 'function'
              ? label(node.data)
              : label
                ? String(getPath(node.data, label) ?? '')
                : '';
          shapes.push({
            row: rows.length,
            col,
            from: bar.from,
            to: bar.to,
            kind: bar.milestone ? 'milestone' : bar.summary ? 'summary' : 'bar',
            color: bar.summary ? '#404040' : (hexOf(bar.color) ?? TIMELINE_COLOR),
            description: name ? `${name}: ${text}` : text,
          });
        });
      outline.push(g.hierarchical ? node.level : 0);
      if (node.group) {
        const grp = node.group;
        bold.push(rows.length);
        summary.push(rows.length);
        rows.push(
          cols.map((c) => (c === tree ? groupText(node) : value(c, grp.aggregates[c.colId]))),
        );
      } else {
        const at = rows.length;
        const out = cols.map((c, col) => (covered.has(`${i}:${col}`) ? null : cell(c, node)));
        rows.push(out);
        if (anyLinked) this.links(cols, linked, node, out, at, formats, hyperlinks);
      }
    }
    let footer = -1;
    if (g.showFooter && !o.onlySelected) {
      footer = rows.length;
      bold.push(rows.length);
      summary.push(rows.length);
      outline.push(0);
      const labelCol = cols.find((c) => !c.def.aggregate);
      rows.push(
        cols.map((c) =>
          c.def.aggregate
            ? value(c, g.display.totals[c.colId])
            : c === labelCol
              ? g.text('total')
              : null,
        ),
      );
    }
    if (o.subtotals && this.writesFormulas(o)) this.subtotals(cols, list, rows, first, footer);
    // the columns pinned left, while they come first
    let frozenColumns = 0;
    if (o.freezePinnedColumns) while (cols[frozenColumns]?.pinned === 'left') frozenColumns++;
    // and the grid's frozen rows (`freeze.rows`): the first rows in view, as exported
    const frozenRows =
      o.freezePinnedColumns && !o.onlySelected ? Math.min(g.sheetSvc.frozenRows, list.length) : 0;
    const validations = o.includeDropdowns
      ? cols.flatMap((c, col) => {
          const editor = c.def.editor;
          const listed =
            Array.isArray(c.def.options) &&
            (c.type === 'select' || editor === 'select' || editor === 'combo');
          if (!listed || editor === 'multiselect') return [];
          const list = c.options.map((x) => x.label).filter((x) => x !== '');
          return list.length
            ? [{ col, list, ...(editor === 'combo' ? { strict: false } : {}) }]
            : [];
        })
      : [];
    const definedNames = names?.entries() ?? [];
    const sheet: XlsxSheet = {
      name: o.sheetName ?? 'Sheet1',
      columns: cols.map((c) => ({
        header: c.header,
        width: c.width,
        // a timeline drawn as bars: its dates stay in the cells, not shown
        numFmt: drawBars && timelines.has(c) ? ';;;' : columnNumFmt(c),
      })),
      headerRows: header,
      rows,
      boldRows: bold,
      ...(summary.length ? { summaryRows: summary } : {}),
      outline,
      notes,
      cellFormats: formats,
      ...(merges.length ? { merges } : {}),
      ...(frozenColumns ? { frozenColumns } : {}),
      ...(frozenRows ? { frozenRows } : {}),
      ...(validations.length ? { validations } : {}),
      ...(images.length ? { images } : {}),
      ...(shapes.length ? { shapes } : {}),
      ...(conditional.formats.length ? { conditionalFormats: conditional.formats } : {}),
      ...(definedNames.length ? { definedNames } : {}),
      ...(g.protection.active ? { protection: g.protection.get()! } : {}),
      ...(hyperlinks.length ? { hyperlinks } : {}),
    };
    return { sheet, cols, list };
  }

  /**
   * `subtotals`: the cells of group rows, total rows and the footer under a column with a
   * built-in `aggregate` become `SUBTOTAL` formulas over the data rows they total, so they
   * follow edits in Excel: sum 9, avg 1, min 5, max 4, count 3 (COUNTA). Inner groups are
   * done first: SUBTOTAL skips other SUBTOTAL cells, so an outer group's range runs over its
   * inner group rows when those hold SUBTOTALs too, else it lists its runs of data rows.
   * A cell keeps its value when Excel would not give the grid's total from the cells in the
   * file: rows of the group left out (collapsed), deleted rows, text read as numbers, empty
   * cells counted, min / max of no numbers.
   */
  private subtotals(
    cols: Column<T>[],
    list: RowNode<T>[],
    rows: XlsxCell[][],
    first: number,
    footer: number,
  ): void {
    const at = new Map<RowNode<T>, number>();
    list.forEach((n, i) => {
      if (!n.group) at.set(n, i);
    });
    const targets: Array<{
      row: number;
      leaves: RowNode<T>[] | null;
      depth: number;
      totals: Record<string, unknown>;
    }> = [];
    list.forEach((n, i) => {
      if (n.group)
        targets.push({
          row: i,
          leaves: n.group.leaves,
          depth: n.total === 'grand' ? -1 : n.level,
          totals: n.group.aggregates,
        });
    });
    if (footer >= 0)
      targets.push({ row: footer, leaves: null, depth: -2, totals: this.g.display.totals });
    targets.sort((a, b) => b.depth - a.depth);
    const plain = (v: XlsxCell) =>
      isRichTextCell(v) ? null : v && typeof v === 'object' && !(v instanceof Date) ? v.value : v;
    const isSubtotal = (v: XlsxCell) =>
      !!v &&
      typeof v === 'object' &&
      !(v instanceof Date) &&
      !isRichTextCell(v) &&
      v.formula.startsWith('SUBTOTAL(');
    for (const t of targets) {
      const nodes = t.leaves ?? [...at.keys()];
      if (!nodes.length || nodes.some((n) => n.state === 'deleted' || !at.has(n))) continue;
      const places = nodes.map((n) => at.get(n)!).sort((a, b) => a - b);
      cols.forEach((c, ci) => {
        const agg = c.def.aggregate;
        const fn = typeof agg === 'string' ? SUBTOTAL_CODES[agg] : undefined;
        const own = rows[t.row][ci];
        if (!fn || isSubtotal(own)) return;
        const cells = places.map((p) => plain(rows[p][ci]));
        const nums = cells.flatMap((v) =>
          typeof v === 'number' && Number.isFinite(v)
            ? [v]
            : v instanceof Date && !Number.isNaN(v.getTime())
              ? [toSerial(v)]
              : [],
        );
        // what Excel's SUBTOTAL gives from these cells, which must be the grid's total
        const excel =
          agg === 'count'
            ? places.filter((p) => {
                const v = rows[p][ci];
                return v !== null && v !== undefined && v !== '';
              }).length
            : !nums.length
              ? null
              : agg === 'sum'
                ? nums.reduce((s, v) => s + v, 0)
                : agg === 'avg'
                  ? nums.reduce((s, v) => s + v, 0) / nums.length
                  : agg === 'min'
                    ? nums.reduce((m, v) => (v < m ? v : m))
                    : nums.reduce((m, v) => (v > m ? v : m));
        const total = t.totals[c.colId];
        if (excel === null || typeof total !== 'number') return;
        if (Math.abs(excel - total) > 1e-9 * Math.max(1, Math.abs(excel), Math.abs(total))) return;
        const col = columnLetter(ci);
        const lo = places[0];
        const hi = places[places.length - 1];
        // one range over the rows between when the others there are SUBTOTALs or empty
        const inside = new Set(places);
        let whole = true;
        for (let r = lo; r <= hi && whole; r++) {
          const v = rows[r][ci];
          if (!inside.has(r) && !isSubtotal(v) && v !== null && v !== undefined && v !== '')
            whole = false;
        }
        const runs: Array<[number, number]> = [];
        if (whole) runs.push([lo, hi]);
        else
          for (const p of places) {
            const run = runs[runs.length - 1];
            if (run && run[1] === p - 1) run[1] = p;
            else runs.push([p, p]);
          }
        if (runs.length > 254) return; // Excel's most arguments
        const refs = runs.map(([a, b]) =>
          a === b ? `${col}${first + a}` : `${col}${first + a}:${col}${first + b}`,
        );
        rows[t.row][ci] = {
          formula: `SUBTOTAL(${fn},${refs.join(',')})`,
          value: own as XlsxFormulaCell['value'],
        };
      });
    }
  }

  /**
   * The merged areas of an Excel sheet over the exported rows and columns, as the grid draws
   * them: row spans (`column.rowSpan`) first, then the areas of `mergeCells` in their order.
   * An area stops at a group or loading row, at the edge of its pinned side and where the
   * exported columns leave the grid's order; an area over cells already merged is left out,
   * as the grid shows only the first (Excel refuses a file with overlapping merges).
   */
  private mergeAreas(
    cols: Column<T>[],
    list: RowNode<T>[],
    spans: Map<Column<T>, SpanRuns>,
  ): NonNullable<XlsxSheet['merges']> {
    const { g } = this;
    const out: NonNullable<XlsxSheet['merges']> = [];
    const taken = new Set<string>();
    const add = (row: number, col: number, rows: number, span: number) => {
      if (rows * span < 2) return;
      for (let r = row; r < row + rows; r++)
        for (let c = col; c < col + span; c++) if (taken.has(`${r}:${c}`)) return;
      for (let r = row; r < row + rows; r++)
        for (let c = col; c < col + span; c++) taken.add(`${r}:${c}`);
      out.push(span > 1 ? { row, col, rows, cols: span } : { row, col, rows });
    };
    cols.forEach((c, col) => {
      const runs = spans.get(c);
      if (runs)
        runs.start.forEach((s, i) => {
          if (s === i && runs.end[i] > i) add(i, col, runs.end[i] - i + 1, 1);
        });
    });
    if (!g.sheetSvc.hasMerges) return out;
    const rowAt = new Map(list.map((n, i) => [String(n.id), i]));
    const shown = g.columns.displayed;
    const colAt = new Map(cols.map((c, i) => [c.colId, i]));
    for (const m of g.sheetSvc.getMerges()) {
      if (m.rowIds && m.colIds) {
        // by ids: the exported rows and columns of the area, when they lie next to each other
        const rs = adjacentSpan(m.rowIds.map((id) => rowAt.get(String(id))));
        const cs = adjacentSpan(m.colIds.map((id) => colAt.get(id)));
        if (!rs || !cs) continue;
        if (list.slice(rs[0], rs[1] + 1).some((n) => n.group || n.loading)) continue;
        add(rs[0], cs[0], rs[1] - rs[0] + 1, cs[1] - cs[0] + 1);
        continue;
      }
      const row = rowAt.get(String(m.rowId));
      const col = cols.findIndex((c) => c.colId === m.colId);
      if (row === undefined || col < 0 || list[row].group || list[row].loading) continue;
      // the grid's columns of the area: from the first, on its pinned side
      const d0 = shown.findIndex((c) => c.colId === m.colId);
      const pane = d0 >= 0 ? g.columns.paneOf(shown[d0]) : undefined;
      const inArea = new Set(
        d0 < 0
          ? [m.colId]
          : shown
              .slice(d0, d0 + Math.max(1, m.colSpan))
              .filter((c) => g.columns.paneOf(c) === pane)
              .map((c) => c.colId),
      );
      let last = col;
      while (last + 1 < cols.length && inArea.has(cols[last + 1].colId)) last++;
      let end = row;
      const stop = Math.min(list.length, row + Math.max(1, m.rowSpan));
      while (end + 1 < stop && !list[end + 1].group && !list[end + 1].loading) end++;
      add(row, col, end - row + 1, last - col + 1);
    }
    return out;
  }

  /**
   * For each column with `cellClass`, `conditionalFormats` or `cellStyle`: the cell's look as
   * formats, split where the user's own format goes between them.
   */
  private looks(
    cols: Column<T>[],
    ruled: Set<Column<T>> = new Set(),
  ): Map<Column<T>, (node: RowNode<T>, i: number) => { before?: CellFormat; after?: CellFormat }> {
    const { g } = this;
    const out = new Map<
      Column<T>,
      (node: RowNode<T>, i: number) => { before?: CellFormat; after?: CellFormat }
    >();
    for (const c of cols) {
      const d = c.def;
      // rules written as Excel conditional formatting are not worked out here
      const rules = !ruled.has(c) && !!d.conditionalFormats?.length;
      if (!d.cellClass && !rules && !d.cellStyle) continue;
      out.set(c, (node, i) => {
        const params = g.cellParams(node, c, i);
        const classes: string[] = [];
        const extra = typeof d.cellClass === 'function' ? d.cellClass(params) : d.cellClass;
        if (extra) classes.push(...extra.split(/\s+/));
        const ruledStyle = rules ? conditionalFormat(g, params, classes, hexMix) : null;
        let before: CellFormat | undefined;
        for (const cls of classes)
          if (CLASS_FORMATS[cls]) before = merged(before, CLASS_FORMATS[cls]);
        if (ruledStyle) before = merged(before, cssFormat(ruledStyle));
        const style = typeof d.cellStyle === 'function' ? d.cellStyle(params) : d.cellStyle;
        return { before, after: style ? cssFormat(style) : undefined };
      });
    }
    return out;
  }

  /**
   * What `print()` and the PDF show: header rows, then data, group and total rows as
   * formatted text, with each column's alignment and width. One builder, so both match.
   */
  printTable(o: PrintOptions = {}, check = '\u2713', withFormats = false): PrintTable {
    const { g } = this;
    const cols = this.columns(o);
    const tree = g.dataTreeColumn;
    const align = (c: Column<T>): PrintAlign =>
      c.def.align ?? (c.type === 'number' ? 'right' : c.type === 'boolean' ? 'center' : 'left');
    const indent = (node: RowNode<T>, c: Column<T>) =>
      g.hierarchical && c === tree ? node.level * 16 : undefined;

    const rows: PrintRow[] = [];
    const list = this.rows(o);
    const spans = this.rowSpans(cols, list);
    // link cells: the PDF and Word files link them, the printed page too
    const linked = cols.map((c) => linkable(g, c));
    // timeline columns: the dates, and the bar for the PDF and the printed page to draw
    const timelines = timelineCells(cols, list, g.opts.locale);
    for (const [i, node] of list.entries()) {
      if (node.group) {
        const grp = node.group;
        rows.push({
          kind: node.total ? 'total' : 'group',
          cells: cols.map((c) => {
            if (c === tree)
              return {
                text: groupText(node),
                indent: indent(node, c),
              };
            const v = grp.aggregates[c.colId];
            return { text: v === undefined || v === null ? '' : this.format(c, v) };
          }),
        });
      } else {
        rows.push({
          kind: 'data',
          cells: cols.map((c, col) => {
            const runs = spans.get(c);
            // a row span prints once, over its rows: the rows under it point back to it
            if (runs && runs.start[i] !== i) return { text: '', spanned: true };
            const rowSpan = runs ? runs.end[i] - i + 1 : 1;
            const timeline = timelines.get(c)?.(node);
            if (timeline) {
              const { text, bar } = timeline;
              return bar
                ? { text, bar, indent: indent(node, c) }
                : { text, indent: indent(node, c) };
            }
            const v = c.valueOf(node);
            const format = withFormats ? g.formats.of(node, c.colId) : undefined;
            // a cell's own number format (from an Excel import) before the column's
            const coded = format?.numberFormat
              ? formatWithCode(v, format.numberFormat, c.type)
              : null;
            const link = linked[col] ? cellLink(g.columns, c, node.data, v) : null;
            const text =
              link && c.def.renderer === 'link'
                ? link.label
                : (coded ??
                  (c.type === 'boolean' && !c.def.formatter
                    ? v
                      ? check
                      : ''
                    : this.format(c, v, node)));
            // rich text keeps its runs, as the cell draws them
            const richRuns =
              coded === null && isRichText(v) && !c.def.formatter && !c.labelled
                ? cleanRuns(v)
                : undefined;
            return rowSpan > 1 || format || link || richRuns
              ? {
                  text,
                  indent: indent(node, c),
                  ...(rowSpan > 1 ? { rowSpan } : {}),
                  ...(format ? { format } : {}),
                  ...(link ? { link: link.url } : {}),
                  ...(richRuns ? { runs: richRuns } : {}),
                }
              : { text, indent: indent(node, c) };
          }),
        });
      }
    }
    if (g.showFooter && !o.onlySelected) {
      const labelCol = cols.find((c) => !c.def.aggregate);
      rows.push({
        kind: 'total',
        cells: cols.map((c) => {
          const v = c.def.aggregate ? g.display.totals[c.colId] : undefined;
          if (v !== undefined && v !== null) return { text: this.format(c, v) };
          return { text: c === labelCol ? g.text('total') : '' };
        }),
      });
    }
    return {
      columns: cols.map((c) => ({ width: c.width, align: align(c) })),
      header: headerRows(cols),
      rows,
    };
  }

  /**
   * The rows as a printable HTML page: a table whose header repeats on every printed page,
   * group rows, totals, and the grid's alignment and number formats.
   */
  printHtml(o: PrintOptions = {}): string {
    const { title, css, body } = this.printPage(o);
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${html(title)}</title><style>
${css}</style></head><body>${body}</body></html>`;
  }

  /**
   * The parts of the print page: its title, its stylesheet and its body. Indents are classes,
   * not `style` attributes, so the page holds no inline style a strict CSP would refuse.
   */
  private printPage(o: PrintOptions): { title: string; css: string; body: string } {
    const t = this.printTable(o, '\u2713', o.includeCellFormats === true);
    // cell formats as classes, one per distinct format, so the page holds no inline style
    const looks = new Map<string, number>();
    const lookClass = (f: CellFormat | undefined) => {
      if (!f) return '';
      const css = printCss(f);
      if (!css) return '';
      let n = looks.get(css);
      if (n === undefined) looks.set(css, (n = looks.size));
      return ` f-${n}`;
    };
    const head = t.header
      .map(
        (row, level, all) =>
          `<tr>${row
            .map(
              (h, i) =>
                `<th${h.span ? ` colspan="${h.span}"` : ''}${level === all.length - 1 ? ` class="a-${t.columns[i].align}"` : ''}>${html(h.text)}</th>`,
            )
            .join('')}</tr>`,
      )
      .join('');
    const cls = { data: '', group: ' class="group"', total: ' class="total"' };
    const indents = new Set<number>();
    // the looks of rich text runs as classes too
    const runLooks = new Map<string, number>();
    // timeline bars as classes too: their place and colour
    const bars = new Map<string, number>();
    const barHtml = (b: NonNullable<PrintCell['bar']>, text: string) => {
      const pct = (n: number) => `${Math.round(n * 10000) / 100}%`;
      const css = b.milestone
        ? `left: ${pct(b.from)}; background: ${b.color ?? TIMELINE_COLOR};`
        : `left: ${pct(b.from)}; width: ${pct(b.to - b.from)};${b.summary ? '' : ` background: ${b.color ?? TIMELINE_COLOR};`}`;
      let n = bars.get(css);
      if (n === undefined) bars.set(css, (n = bars.size));
      const kind = b.milestone ? ' tl-milestone' : b.summary ? ' tl-summary' : '';
      return `<div class="tl"><span class="tl-bar${kind} b-${n}" role="img" aria-label="${html(text)}"></span></div>`;
    };
    const content = (c: PrintCell) => {
      if (c.bar) return barHtml(c.bar, c.text);
      if (!c.runs) return html(c.text);
      return c.runs
        .map((run) => {
          const css = runCss(run);
          if (!css) return html(run.text);
          let n = runLooks.get(css);
          if (n === undefined) runLooks.set(css, (n = runLooks.size));
          return `<span class="r-${n}">${html(run.text)}</span>`;
        })
        .join('');
    };
    const body = t.rows.map(
      (r) =>
        `<tr${cls[r.kind]}>${r.cells
          .map((c, i) =>
            c.spanned
              ? ''
              : `<td${c.rowSpan ? ` rowspan="${c.rowSpan}"` : ''} class="a-${t.columns[i].align}${indentClass(c.indent, indents)}${lookClass(c.format)}">${c.link ? `<a href="${html(c.link)}">${content(c)}</a>` : content(c)}</td>`,
          )
          .join('')}</tr>`,
    );

    const title = o.title ?? '';
    const size =
      o.orientation === 'landscape'
        ? 'landscape'
        : o.orientation === 'portrait'
          ? 'portrait'
          : 'auto';
    const fontSize = o.fontSize ?? 11;
    const css = `@page { size: ${size}; margin: 12mm; }
* { box-sizing: border-box; }
body { margin: 0; font: ${fontSize}px/1.35 system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif; color: #000; }
h1 { font-size: ${fontSize + 5}px; margin: 0 0 8px; }
table { width: 100%; border-collapse: collapse; }
thead { display: table-header-group; }
tr { break-inside: avoid; page-break-inside: avoid; }
th, td { border: 1px solid #999; padding: 3px 8px; vertical-align: top; overflow-wrap: anywhere; }
th { background: #eee; font-weight: 600; }
.a-right { text-align: right; } .a-center { text-align: center; } .a-left { text-align: left; }
th[colspan] { text-align: center; }
td[rowspan] { vertical-align: middle; }
tr.group td { background: #f4f4f4; font-weight: 600; }
tr.total td { font-weight: 700; border-top: 2px solid #000; }
* { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
${[...indents].map((n) => `.i-${n} { padding-left: ${8 + n}px; }`).join('\n')}
${[...looks].map(([css, n]) => `td.f-${n} { ${css} }`).join('\n')}
${[...runLooks].map(([css, n]) => `span.r-${n} { ${css} }`).join('\n')}
${
  bars.size
    ? `.tl { position: relative; height: 1.35em; }
.tl-bar { position: absolute; top: 20%; bottom: 20%; min-width: 1px; border-radius: 2px; }
.tl-summary { top: 40%; bottom: 40%; background: #444; }
.tl-milestone { width: 0.7em; margin-left: -0.35em; transform: rotate(45deg) scale(0.7); top: 0; bottom: 0; }
${[...bars].map(([css, n]) => `.b-${n} { ${css} }`).join('\n')}
`
    : ''
}`;
    return {
      title,
      css,
      body: `${title ? `<h1>${html(title)}</h1>` : ''}<table><thead>${head}</thead><tbody>${body.join('')}</tbody></table>`,
    };
  }

  /** Prints the rows through a hidden frame, so the page itself is not changed. */
  print(o: PrintOptions = {}): Promise<void> {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText =
      'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    document.body.appendChild(frame);
    const win = frame.contentWindow;
    const doc = frame.contentDocument;
    if (!win || !doc) {
      frame.remove();
      return Promise.resolve();
    }
    const page = this.printPage(o);
    doc.open();
    doc.write(
      `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${html(page.title)}</title></head><body>${page.body}</body></html>`,
    );
    doc.close();
    this.styleFrame(win, doc, page.css);
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        setTimeout(() => frame.remove(), 0);
        resolve();
      };
      win.addEventListener('afterprint', finish);
      try {
        win.focus();
        const started = Date.now();
        win.print();
        // print() waits for the dialog in most browsers; where it does not, wait for afterprint
        if (Date.now() - started > 300) finish();
        else setTimeout(finish, 60_000);
      } catch {
        finish(); // printing not available (sandboxed frames)
      }
    });
  }

  /**
   * Gives the print frame its stylesheet. The frame shares the page's Content Security Policy,
   * and `style-src` without `'unsafe-inline'` refuses a `<style>` element: a constructed
   * stylesheet is not inline markup, so the policy lets it apply. A browser without them gets a
   * `<style>` with the `cspNonce` option's nonce.
   */
  private styleFrame(win: Window, doc: Document, css: string): void {
    const Sheet = (win as unknown as { CSSStyleSheet?: typeof CSSStyleSheet }).CSSStyleSheet;
    if (Sheet && 'adoptedStyleSheets' in doc) {
      try {
        const sheet = new Sheet();
        sheet.replaceSync(css);
        doc.adoptedStyleSheets = [sheet];
        return;
      } catch {
        // not constructable here: the <style> below
      }
    }
    const style = doc.createElement('style');
    const nonce = this.g.opts.cspNonce;
    if (nonce) style.nonce = nonce;
    style.textContent = css;
    doc.head.appendChild(style);
  }

  /** `pdf`, with `charts` drawn on pages after the table. */
  async pdfAsync(o: PdfOptions = {}): Promise<Uint8Array> {
    this.g.need('pdf');
    const images: PdfImage[] = [];
    for (const chart of o.charts ?? []) {
      const canvas = await chart.toCanvas(2);
      const c = canvas.getContext('2d');
      if (!c) continue;
      const { data, width, height } = c.getImageData(0, 0, canvas.width, canvas.height);
      // RGB over white: the chart draws its own background, so alpha is only at the edges
      const rgb = new Uint8Array(width * height * 3);
      for (let p = 0, q = 0; p < data.length; p += 4, q += 3) {
        const a = data[p + 3] / 255;
        rgb[q] = Math.round(data[p] * a + 255 * (1 - a));
        rgb[q + 1] = Math.round(data[p + 1] * a + 255 * (1 - a));
        rgb[q + 2] = Math.round(data[p + 2] * a + 255 * (1 - a));
      }
      images.push({ width, height, rgb, displayWidth: width / 2, displayHeight: height / 2 });
    }
    return this.pdf(o, images);
  }

  /** PDF bytes of the same table `print()` prints. */
  pdf(o: PdfOptions = {}, images?: PdfImage[]): Uint8Array {
    const { buildPdf, loadFonts } = this.g.need('pdf');
    const fonts = o.fonts ? loadFonts(o.fonts, o.subsetFonts !== false) : undefined;
    // a check mark only when the font has one; Helvetica (WinAnsi) does not
    const check = fonts?.regular?.hasChar('\u2713') ? '\u2713' : this.g.text('yes');
    return buildPdf(this.printTable(o, check, o.includeCellFormats === true), {
      title: o.title,
      pageSize: o.pageSize,
      orientation: o.orientation,
      fontSize: o.fontSize,
      margin: o.margin,
      fonts,
      compress: o.compress !== false,
      pageLabel: (page, pages) => this.g.text('pdfPageNumber', { page, pages }),
      images,
    });
  }

  /** .docx bytes of the same table `print()` prints, with cell formats and page numbers. */
  word(o: WordOptions = {}): Uint8Array {
    const { buildDocx } = this.g.need('word');
    // the page label with Word fields where {page} and {pages} stand
    const marked = this.g.text('pdfPageNumber', { page: '\ue000', pages: '\ue001' });
    const pageLabel: NonNullable<DocxLayout['pageLabel']> = [];
    for (const part of marked.split(/(\ue000|\ue001)/))
      if (part === '\ue000') pageLabel.push({ field: 'PAGE' });
      else if (part === '\ue001') pageLabel.push({ field: 'NUMPAGES' });
      else if (part) pageLabel.push(part);
    return buildDocx(this.printTable(o, '\u2713', o.includeCellFormats !== false), {
      title: o.title,
      pageSize: o.pageSize,
      orientation: o.orientation,
      fontSize: o.fontSize,
      margin: o.margin,
      fontFamily: o.fontFamily,
      pageLabel: o.pageNumbers === false ? undefined : pageLabel,
    });
  }

  downloadWord(o: WordOptions = {}): void {
    const blob = new Blob([this.word(o) as BlobPart], { type: DOCX_MIME });
    downloadBlob(blob, withExt(o.fileName ?? 'export', 'docx'));
  }

  /** Downloads the PDF; at once, unless there are `charts` to draw first. */
  async downloadPdf(o: PdfOptions = {}): Promise<void> {
    const bytes = o.charts?.length ? await this.pdfAsync(o) : this.pdf(o);
    const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' });
    downloadBlob(blob, withExt(o.fileName ?? 'export', 'pdf'));
  }

  /** Downloads the .xlsx; at once, unless `includeImages` has pictures to load first. */
  async downloadExcel(o: ExportOptions = {}): Promise<void> {
    const bytes = o.includeImages || o.charts?.length ? await this.excelAsync(o) : this.excel(o);
    const blob = new Blob([bytes as BlobPart], { type: XLSX_MIME });
    downloadBlob(blob, withExt(o.fileName ?? 'export', 'xlsx'));
  }
}

/** Escapes text for HTML. */
const html = (s: unknown) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** Header rows for Excel, with group headers spanning their columns. */
/**
 * Header rows, with group headers spanning their columns. A column's own header is in the
 * last row; with `stacked` (Excel) it is in the first row under its groups and spans down to
 * the last (`rows`), as the grid draws it, the cells under it left blank.
 */
function headerRows<T>(
  cols: Column<T>[],
  stacked = false,
): Array<Array<{ text: string; span?: number; rows?: number }>> {
  const depth = Math.max(1, ...cols.map((c) => c.groups.length + 1));
  const out: Array<Array<{ text: string; span?: number; rows?: number }>> = [];
  for (let level = 0; level < depth; level++) {
    const row: Array<{ text: string; span?: number; rows?: number; group?: ColumnDef<T> }> = [];
    for (const c of cols) {
      const grp = level < c.groups.length ? c.groups[level] : undefined;
      const prev = row[row.length - 1];
      if (grp && prev?.group === grp) prev.span = (prev.span ?? 1) + 1;
      else if (grp) row.push({ text: grp.header ?? '', group: grp });
      else if (!stacked) row.push({ text: level === depth - 1 ? c.header : '' });
      else if (level === c.groups.length)
        row.push(depth - level > 1 ? { text: c.header, rows: depth - level } : { text: c.header });
      else row.push({ text: '' }); // under the header above
    }
    out.push(row.map(({ group: _, ...cell }) => cell));
  }
  return out;
}

/** A CSS value from a format, or undefined when it holds more than a value may (`;`, `<`, `{`). */
const safeCss = (v: string | undefined) => (v && /^[#\w\s.,()%-]+$/.test(v) ? v.trim() : undefined);

/** A rich text run's look as the declarations of a print class; '' for a plain run. */
function runCss(r: RichTextRun): string {
  const out: string[] = [];
  if (r.bold) out.push('font-weight: 700');
  if (r.italic) out.push('font-style: italic');
  const lines = [r.underline && 'underline', r.strike && 'line-through'].filter(Boolean);
  if (lines.length) out.push(`text-decoration-line: ${lines.join(' ')}`);
  const color = safeCss(r.color);
  if (color) out.push(`color: ${color}`);
  const family = r.fontFamily?.replace(/[^\p{L}\p{N} _.-]/gu, '').trim();
  if (family) out.push(`font-family: '${family}', sans-serif`);
  if (r.fontSize && Number.isFinite(r.fontSize)) out.push(`font-size: ${r.fontSize}pt`);
  return out.join('; ');
}

/**
 * A cell format as the declarations of a print class: what the grid draws (fonts, colors,
 * borders, alignment). Values that are not plain CSS values are left out.
 */
function printCss(f: CellFormat): string {
  const out: string[] = [];
  if (f.bold) out.push('font-weight: 700');
  if (f.italic) out.push('font-style: italic');
  if (f.underline) out.push('text-decoration: underline');
  const color = safeCss(f.color);
  if (color) out.push(`color: ${color}`);
  const fill = safeCss(f.background);
  if (fill) out.push(`background-color: ${fill}`);
  // gradient and diagonal borders, rebuilt from their parsed parts
  const images = cellImages(f);
  if (images) out.push(`background-image: ${images}`);
  if (f.align) out.push(`text-align: ${f.align}`);
  const family = f.fontFamily?.replace(/[^\p{L}\p{N} _.-]/gu, '').trim();
  if (family) out.push(`font-family: '${family}', sans-serif`);
  if (f.fontSize && Number.isFinite(f.fontSize)) out.push(`font-size: ${f.fontSize}pt`);
  const sides = [
    ['top', f.borderTop],
    ['right', f.borderRight],
    ['bottom', f.borderBottom],
    ['left', f.borderLeft],
  ] as const;
  for (const [side, css] of sides) {
    const b = cssBorder(css);
    if (b) out.push(`border-${side}: ${b.width}px ${b.style} ${b.color ?? '#000'}`);
  }
  return out.join('; ');
}

function withExt(name: string, ext: string): string {
  return name.toLowerCase().endsWith(`.${ext}`) ? name : `${name}.${ext}`;
}

/** Formats laid over each other: a later one's parts win. Undefined when all are empty. */
function merged(...list: Array<CellFormat | undefined>): CellFormat | undefined {
  let out: CellFormat | undefined;
  for (const f of list)
    if (f)
      for (const [k, v] of Object.entries(f))
        if (v !== undefined) (out ??= {})[k as keyof CellFormat] = v as never;
  return out;
}

/** Mixes two colors Excel can hold into `#rrggbb`; empty when either is another kind. */
const hexMix: ColorMix = (a, b, f) => {
  const x = toArgb(a);
  const y = toArgb(b);
  if (!x || !y) return '';
  let hex = '#';
  for (let k = 2; k < 8; k += 2) {
    const p = parseInt(x.slice(k, k + 2), 16);
    const q = parseInt(y.slice(k, k + 2), 16);
    hex += Math.round(p + (q - p) * f)
      .toString(16)
      .padStart(2, '0');
  }
  return hex;
};

/** The built-in rule classes, with the light theme's colors (10–12% fills over white). */
const CLASS_FORMATS: Record<string, CellFormat> = {
  'gn-cf-good': { color: '#16a34a', background: hexMix('#ffffff', '#16a34a', 0.1) },
  'gn-cf-bad': { color: '#dc2626', background: hexMix('#ffffff', '#dc2626', 0.1) },
  'gn-cf-warn': { color: '#d97706', background: hexMix('#ffffff', '#d97706', 0.12) },
  'gn-cf-strong': { bold: true },
};

/** The class of a printed cell's tree or group indent, noted for the stylesheet. */
function indentClass(indent: number | undefined, seen: Set<number>): string {
  if (indent === undefined) return '';
  const n = Math.max(0, Math.round(indent));
  seen.add(n);
  return ` i-${n}`;
}

/** The parts of inline styles a cell format holds. */
function cssFormat(style: CellStyle | Record<string, string>): CellFormat | undefined {
  const s = style as Record<string, string | undefined>;
  const f: CellFormat = {};
  if (s.color) f.color = s.color;
  const fill = s['--gn-cf-color'] || s.backgroundColor || s.background;
  if (fill) f.background = fill;
  const weight = s.fontWeight;
  if (weight) f.bold = weight === 'bold' || weight === 'bolder' || Number(weight) >= 600;
  if (s.fontStyle) f.italic = s.fontStyle === 'italic' || s.fontStyle.startsWith('oblique');
  const deco = s.textDecorationLine ?? s.textDecoration;
  if (deco !== undefined) f.underline = deco.includes('underline');
  const align = s.textAlign;
  if (align === 'left' || align === 'start') f.align = 'left';
  else if (align === 'right' || align === 'end') f.align = 'right';
  else if (align === 'center') f.align = 'center';
  return Object.keys(f).length ? f : undefined;
}

/** A test of a conditional format as Excel writes it: a formula, and a rule type if it has one. */
interface ExcelTest {
  expr: string;
  rule?: XlsxConditionalRule;
}

const CELL_IS: Partial<Record<FilterCondition['op'], XlsxCellIsOperator>> = {
  gt: 'greaterThan',
  gte: 'greaterThanOrEqual',
  lt: 'lessThan',
  lte: 'lessThanOrEqual',
  equals: 'equal',
  contains: 'equal',
  notEquals: 'notEqual',
  between: 'between',
};
const OP_SIGN: Record<string, string> = {
  gt: '>',
  gte: '>=',
  lt: '<',
  lte: '<=',
  equals: '=',
  contains: '=',
  notEquals: '<>',
};

/**
 * A rule's `condition` as an Excel test on `cell` (the first cell of the range), testing what
 * the grid tests: numbers and dates by value (dates as serial numbers), other columns by their
 * text, case ignored. Null when Excel cannot test it the same way (`in`, `and` / `or`,
 * values that are not of the column's type).
 */
function conditionTest<R>(c: Column<R>, cond: FilterCondition, cell: string): ExcelTest | null {
  if (cond.op === 'blank') return { expr: `LEN(${cell})=0`, rule: { type: 'containsBlanks' } };
  if (cond.op === 'notBlank')
    return { expr: `LEN(${cell})>0`, rule: { type: 'notContainsBlanks' } };
  if (cond.op === 'in' || cond.op === 'and' || cond.op === 'or' || cond.op === 'multi') return null;
  const type = c.type;
  if (type === 'number' || type === 'date') {
    const conv = (v: unknown): number | null => {
      if (type === 'number') return toNumber(v);
      const d = toDate(v);
      return d ? toSerial(d) : null;
    };
    const a = conv(cond.value);
    const b = cond.op === 'between' ? conv(cond.value2) : 0;
    const op = cond.op in OP_SIGN || cond.op === 'between' ? cond.op : 'equals';
    if (a === null || b === null) return null;
    const num = (n: number) => String(n).toUpperCase();
    const isNum = `ISNUMBER(${cell})`;
    if (type === 'date' && (op === 'equals' || op === 'contains' || op === 'notEquals')) {
      // the same day, whatever the time
      const day = num(Math.floor(a));
      return op === 'notEquals'
        ? { expr: `OR(LEN(${cell})=0,AND(${isNum},INT(${cell})<>${day}))` }
        : { expr: `AND(${isNum},INT(${cell})=${day})` };
    }
    const expr =
      op === 'between'
        ? `AND(${isNum},${cell}>=${num(a)},${cell}<=${num(b)})`
        : op === 'notEquals'
          ? `OR(LEN(${cell})=0,AND(${isNum},${cell}<>${num(a)}))`
          : `AND(${isNum},${cell}${OP_SIGN[op]}${num(a)})`;
    // Excel compares an empty cell as 0; the grid fails it (notEquals passes it): a cellIs
    // rule only where both agree on empty cells
    const zero =
      op === 'between'
        ? 0 >= a && 0 <= b
        : ((
            { gt: 0 > a, gte: 0 >= a, lt: 0 < a, lte: 0 <= a, notEquals: 0 !== a } as Record<
              string,
              boolean
            >
          )[op] ?? 0 === a);
    if (zero !== (op === 'notEquals')) return { expr };
    const formulas = op === 'between' ? [num(a), num(b)] : [num(a)];
    return { expr, rule: { type: 'cellIs', operator: CELL_IS[op]!, formulas } };
  }
  const needle = String(cond.value ?? '');
  const lower = `"${needle.toLowerCase().replace(/"/g, '""')}"`;
  const search = `"${needle.replace(/[~*?]/g, (m) => `~${m}`).replace(/"/g, '""')}"`;
  switch (cond.op) {
    case 'equals':
      return { expr: `LOWER(${cell})=${lower}` };
    case 'notEquals':
      return { expr: `LOWER(${cell})<>${lower}` };
    case 'notContains':
      return {
        expr: `ISERROR(SEARCH(${search},${cell}))`,
        rule: { type: 'notContainsText', text: needle },
      };
    case 'startsWith':
      return {
        expr: `LEFT(LOWER(${cell}),LEN(${lower}))=${lower}`,
        rule: { type: 'beginsWith', text: needle },
      };
    case 'endsWith':
      return {
        expr: `RIGHT(LOWER(${cell}),LEN(${lower}))=${lower}`,
        rule: { type: 'endsWith', text: needle },
      };
    default:
      // `contains`, and what the grid tests as contains on text
      return {
        expr: `NOT(ISERROR(SEARCH(${search},${cell})))`,
        rule: { type: 'containsText', text: needle },
      };
  }
}

/**
 * A column's `conditionalFormats` as Excel rules, highest priority first (the grid's last rule
 * wins, so it goes first), or null when one of them cannot be written. `formula` turns a
 * rule's row formula into Excel's for the first data row, or null.
 */
function excelRules<R>(
  c: Column<R>,
  rules: ConditionalFormat<R>[],
  cell: string,
  formula: (src: string) => string | null,
): XlsxConditionalRule[] | null {
  const out: XlsxConditionalRule[] = [];
  for (const [k, rule] of rules.entries()) {
    // code, and a stop that would hold back later rules, have no Excel form
    if (rule.when || (rule.stop && k < rules.length - 1)) return null;
    const look = merged(
      rule.className ? CLASS_FORMATS[rule.className] : undefined,
      rule.style ? cssFormat(rule.style) : undefined,
    );
    // conditional formats cannot align: what is left is the font and the fill
    const format = look && { ...look, align: undefined };
    const tests: ExcelTest[] = [];
    if (rule.condition) {
      const t = conditionTest(c, rule.condition, cell);
      if (!t) return null;
      tests.push(t);
    }
    if (rule.formula) {
      const f = formula(rule.formula);
      if (!f) return null;
      tests.push({ expr: f });
    }
    if (rule.colorScale) {
      const { colors, min, max } = rule.colorScale;
      if (tests.length || colors.some((x) => !toArgb(x))) return null;
      out.push({
        type: 'colorScale',
        colors: [...colors],
        ...(min === undefined ? {} : { min }),
        ...(max === undefined ? {} : { max }),
      });
      // the rule's own look goes on the numbers the scale colors
      if (format) out.push({ type: 'expression', formula: `ISNUMBER(${cell})`, format });
      continue;
    }
    if (!format || !Object.values(format).some((v) => v !== undefined)) continue;
    if (!tests.length) out.push({ type: 'expression', formula: 'TRUE', format });
    else if (tests.length === 1 && tests[0].rule) out.push({ ...tests[0].rule, format });
    else
      out.push({
        type: 'expression',
        formula: tests.length === 1 ? tests[0].expr : `AND(${tests.map((t) => t.expr).join(',')})`,
        format,
      });
  }
  return out.reverse();
}

/** The label of a group row with its row count; a total row's label alone. */
function groupText<T>(node: RowNode<T>): string {
  const grp = node.group!;
  return node.total || grp.leafCount < 0 ? grp.label : `${grp.label} (${grp.leafCount})`;
}

/** A canvas as PNG bytes. */
function pngBytes(canvas: HTMLCanvasElement): Uint8Array {
  const url = canvas.toDataURL('image/png');
  const bin = atob(url.slice(url.indexOf(',') + 1));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
