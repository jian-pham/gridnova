import type { CellFormat, RichTextRun, SheetProtection } from '../types/cells';
import { cleanRuns } from '../utils/richText';
import { SUMMARY_ROWS_NAME, summaryRowsFormulas } from './summaryRows';
import { zip, type ZipEntry } from './zip';
import { toSerial } from '../utils/value';
import { safeUrl } from '../utils/url';
import { ChartHelpers, chartAnchorXml, chartXml, CHART_CONTENT_TYPE } from './xlsxChart';
import { parseGradient, type CellGradient } from './cellLook';

/**
 * A cell holding a formula (without its `=`), as Excel writes it: `A2*B2`, `SUM(C2:C9)`,
 * `'Other sheet'!B3`, newer functions with their `_xlfn.` prefix. `value` is the result shown
 * until Excel works the formula out again (an error as its code, `#DIV/0!`). `array` makes it
 * an array formula of its one cell, for operators on ranges in Excel before dynamic arrays.
 * `dynamic` makes it a dynamic-array formula as Excel 365 stores one (cell metadata, the
 * range functions with their `_xlfn.` prefixes): its result spills over `spill` rows and
 * columns from its cell (default its cell alone), whose own cells hold the values as plain
 * cells. Excel before 365 reads it as an array formula over that range, with those values.
 */
export interface XlsxFormulaCell {
  /** The formula without its `=`, as Excel writes it (`SUM(C2:C9)`, `_xlfn.` prefixes kept). */
  formula: string;
  /** The result shown until Excel works the formula out again; an error as its code (`#DIV/0!`). */
  value?: string | number | boolean | Date | null;
  /** Writes it as an array formula of its one cell, for range operators before dynamic arrays. */
  array?: boolean;
  /** Writes it as an Excel 365 dynamic-array formula, whose result spills over `spill`. */
  dynamic?: boolean;
  /**
   * The rows and columns a `dynamic` formula spills over from its cell; those cells hold the
   * values as plain cells. Default: its cell alone.
   */
  spill?: { rows: number; cols: number };
}

/**
 * A cell of rich text: runs of text, each with its own font (bold, italic, underline, strike,
 * color, name, size), written as an inline string of runs, each with a whole font: the run's
 * look over the cell's format.
 */
export interface XlsxRichTextCell {
  /** The runs of text, in order, each with its own font. */
  richText: RichTextRun[];
}

export type XlsxCell =
  string | number | boolean | Date | null | undefined | XlsxFormulaCell | XlsxRichTextCell;

/** True for a cell of rich text. */
export const isRichTextCell = (v: XlsxCell): v is XlsxRichTextCell =>
  !!v && typeof v === 'object' && 'richText' in v;

/** The runs of a rich text cell as the runs of an inline string, over the cell's format `f`. */
function richTextXml(runs: RichTextRun[], f: CellFormat | undefined, bold: boolean): string {
  let out = '';
  for (const run of cleanRuns({ richText: runs })) {
    const t = `<t xml:space="preserve">${esc(run.text)}</t>`;
    // every run holds a whole font, what it leaves out being the cell's: a run without one is
    // read as the cell's font by Excel but as the default style's by LibreOffice
    const color = toArgb(run.color ?? f?.color);
    const size = run.fontSize ?? (f?.fontSize && f.fontSize > 0 ? f.fontSize : 11);
    out +=
      `<r><rPr>${run.bold || bold || f?.bold ? '<b/>' : ''}${run.italic || f?.italic ? '<i/>' : ''}` +
      `${run.strike ? '<strike/>' : ''}${run.underline || f?.underline ? '<u/>' : ''}` +
      `<sz val="${Math.round(size * 100) / 100}"/>${color ? `<color rgb="${color}"/>` : ''}` +
      `<rFont val="${esc(run.fontFamily ?? f?.fontFamily ?? 'Calibri')}"/></rPr>${t}</r>`;
  }
  return out || '<t></t>';
}

/** Error values an Excel cell can hold: a formula result among them is written as an error. */
const EXCEL_ERRORS = new Set([
  '#NULL!',
  '#DIV/0!',
  '#VALUE!',
  '#REF!',
  '#NAME?',
  '#NUM!',
  '#N/A',
  '#SPILL!',
  '#CALC!',
]);

export interface XlsxColumn {
  /** The header text, written in the last header row unless `headerRows` gives its own. */
  header: string;
  /**
   * Width in pixels, turned into Excel's character units (at least 6 characters).
   * @defaultValue 100
   */
  width?: number;
  /** Excel number format code, e.g. `#,##0.00` or `yyyy-mm-dd`. */
  numFmt?: string;
}

/** A shape drawn inside a cell: a timeline bar, a milestone's diamond or a summary bar. */
export interface XlsxShape {
  /** 0-based in `rows`. */
  row: number;
  col: number;
  /** Where the shape starts and ends, as shares of the cell's width (0 to 1). */
  from: number;
  to: number;
  /** `bar` half the row high, `summary` thinner, `milestone` a diamond at `from`. */
  kind: 'bar' | 'summary' | 'milestone';
  /** Fill, `#rrggbb`. */
  color: string;
  /** The shape's alternative text (Excel's Alt Text), such as the task and its dates. */
  description?: string;
}

export interface XlsxSheet {
  /**
   * The sheet's tab name. Characters Excel forbids (`[]*?/\:`) become spaces, it is cut to 31
   * characters and made unique; an empty name becomes `SheetN`.
   */
  name: string;
  /** The columns, in order: header, width and number format. */
  columns: XlsxColumn[];
  /**
   * Header rows above the data. The last one gets the column headers by default. `span`
   * merges a header over columns to the right, `rows` over the header rows below it (whose
   * own entries for those columns should be empty).
   */
  headerRows?: Array<Array<{ text: string; span?: number; rows?: number }>>;
  /** The data rows under the header rows, one cell per column. */
  rows: XlsxCell[][];
  /** Rows (0-based in `rows`) drawn bold, e.g. group rows and totals. */
  boldRows?: number[];
  /**
   * Rows (0-based in `rows`) that are not data: group rows, group total rows and the footer
   * totals. Hidden defined names (`SUMMARY_ROWS_NAME`) list them, so that importing the file
   * leaves them out; Excel shows nothing of it.
   */
  summaryRows?: number[];
  /** Outline level per row, for grouped data. */
  outline?: number[];
  /**
   * Formats of single cells (`row` 0-based in `rows`, `col` 0-based). Colors must be
   * `#rgb`, `#rrggbb` or `rgb()`; other CSS colors are left out.
   */
  cellFormats?: Array<{ row: number; col: number; format: CellFormat }>;
  /** Notes (Excel comments) on cells (`row` 0-based in `rows`). */
  notes?: Array<{ row: number; col: number; text: string }>;
  /**
   * Merged cells of the data (`row` and `col` 0-based in `rows`, of `rows` × `cols` cells,
   * at least 2 in all). The value is the one of the top-left cell; the others should be empty.
   */
  merges?: Array<{ row: number; col: number; rows: number; cols?: number }>;
  /**
   * Columns frozen at the left, beside the frozen header rows.
   * @defaultValue 0
   */
  frozenColumns?: number;
  /**
   * Data rows frozen at the top, under the header rows (which are always frozen).
   * @defaultValue 0
   */
  frozenRows?: number;
  /**
   * Dropdowns (data validation lists) on whole columns, from the first data row down. Short
   * lists are written in the rule; longer ones, or items with a comma or quote, go to a hidden
   * sheet. `strict: false` offers the list but accepts other text (a combo box).
   */
  validations?: Array<{ col: number; list: string[]; strict?: boolean }>;
  /**
   * Pictures placed in cells (`row` 0-based in `rows`). Only PNG, JPEG and GIF bytes are
   * written; entries without `data` are left out. Rows with a picture grow to fit it.
   */
  images?: XlsxImage[];
  /**
   * Excel conditional formatting, worked out by Excel as values change: rules on a column's
   * cells (`rows`: runs `[from, to]` 0-based in `rows`, inclusive; default every row).
   */
  conditionalFormats?: XlsxConditionalFormat[];
  /**
   * Names formulas of the file can use (Excel's Name Manager): `formula` without `=`, with
   * references to sheets by their names in the file (`'Sheet1'!$C$2:$C$9`, a constant `0.1`).
   * A name is the sheet's own, unless `workbook` is set: then it is written once for the
   * whole file when every sheet that gives it gives the same formula, else on each sheet.
   */
  definedNames?: XlsxDefinedName[];
  /**
   * Native Excel charts over cells of this sheet, placed in cells like `images` (rows with a
   * chart grow to fit it). They follow edits made in Excel.
   */
  charts?: XlsxChart[];
  /**
   * Shapes drawn inside cells (a timeline column's bars): each in its cell (`row` 0-based in
   * `rows`), from `from` to `to` of the cell's width. They move and size with the cells.
   */
  shapes?: XlsxShape[];
  /**
   * Protects the sheet (`<sheetProtection>`): Excel then lets the user change only cells
   * whose format has `locked: false`, and do what the `allow…` flags allow. A `hash` is
   * written as the file's password (`password` text is not read here: hash it first).
   */
  protection?: SheetProtection;
  /**
   * Links on cells (`row` 0-based in `rows`): Excel's hyperlinks to an outside address. The
   * cell keeps its own value as the text shown. Only `http`, `https` and `mailto` addresses
   * are written.
   */
  hyperlinks?: Array<{ row: number; col: number; url: string; tooltip?: string }>;
}

/** A name of an `XlsxSheet` (see `definedNames`). */
export interface XlsxDefinedName {
  /** The name formulas use; names are compared without case. */
  name: string;
  /** What it stands for, without `=`: `'Sheet1'!$C$2:$C$9` or a constant such as `0.1`. */
  formula: string;
  /**
   * Writes it once for the whole file when every sheet that gives it gives the same formula;
   * otherwise it belongs to its sheet.
   * @defaultValue false
   */
  workbook?: boolean;
}

/** Cells of one column of a sheet for a chart: `from` to `to`, 0-based in `rows`, inclusive. */
export interface XlsxChartRange {
  /** The column, 0-based. */
  col: number;
  /** The first row, 0-based in `rows`. */
  from: number;
  /** The last row, 0-based in `rows`, inclusive. */
  to: number;
}

/** One series of an `XlsxChart`. */
export interface XlsxChartSeries {
  /** The series name shown in the legend. */
  name: string;
  /** The cells holding the series' values. */
  values: XlsxChartRange;
  /**
   * In a bar, line or area chart: drawn as bars, a line or an area whatever the chart's type.
   */
  type?: 'bar' | 'line' | 'area';
  /** On a second value axis at the right (with series left on the first). */
  secondary?: boolean;
  /** `#rgb`, `#rrggbb` or `rgb()`; other colors are left to Excel. */
  color?: string;
}

/**
 * A native Excel chart (DrawingML) of cells of its sheet: bars (columns), lines, areas, a
 * scatter of points, or a pie or doughnut of the first series. Series of a bar chart drawn as
 * lines or areas make a combo chart.
 */
export interface XlsxChart {
  /** The row of the cell it is placed in, 0-based in `rows`; the row grows to fit the chart. */
  row: number;
  /** The column of the cell it is placed in, 0-based. */
  col: number;
  /** Width in pixels. */
  width: number;
  /** Height in pixels. */
  height: number;
  /** The kind of chart. A pie or doughnut draws the first series only. */
  type: 'bar' | 'line' | 'pie' | 'area' | 'scatter' | 'doughnut';
  /**
   * Bars and areas stacked on each other, or stacked to 100% of each category. Default: bars
   * side by side, areas over each other. A stacked chart has one value axis.
   */
  grouping?: 'stacked' | 'percentStacked';
  /** The title above the chart; none when left out. */
  title?: string;
  /** The cells naming the categories; without them Excel numbers them. */
  categories?: XlsxChartRange;
  /** The category texts as shown, kept in the file for readers that do not read the cells. */
  categoryLabels?: string[];
  /** Scatter: the cells of the x values; without them the points are numbered 1, 2, 3… */
  xValues?: XlsxChartRange;
  /** The series drawn. */
  series: XlsxChartSeries[];
  /** Pie and doughnut: a color per category. */
  pointColors?: Array<string | undefined>;
  /**
   * Pie and doughnut: with more than eight slices above zero, the eighth and later fold into
   * one slice of this name, as the grid's charts draw them. The chart then reads a small
   * range of a hidden sheet (`Chart data`) whose formulas point at the cells, so it still
   * follows edits to their values. Without it every category is a slice.
   */
  other?: string;
  /** The color of the `other` slice. */
  otherColor?: string;
  /**
   * Where the legend goes. Default `top` (`right` for a pie or doughnut), and none with one
   * series.
   */
  legend?: 'top' | 'right' | 'bottom' | 'none';
  /** Shows each point's value on the chart (a pie or doughnut shows percentages). */
  dataLabels?: boolean;
  /** The title of the category (x) axis. */
  xTitle?: string;
  /** The title of the value (y) axis. */
  yTitle?: string;
  /** The lowest value of the value axis; Excel picks it when left out. Unused at 100% stacked. */
  yMin?: number;
  /** The highest value of the value axis; Excel picks it when left out. Unused at 100% stacked. */
  yMax?: number;
}

/** Comparisons of a `cellIs` rule. */
export type XlsxCellIsOperator =
  | 'greaterThan'
  | 'greaterThanOrEqual'
  | 'lessThan'
  | 'lessThanOrEqual'
  | 'equal'
  | 'notEqual'
  | 'between'
  | 'notBetween';

/**
 * One Excel conditional formatting rule. `format` is what a matching cell gets (bold, italic,
 * underline, text and fill colors); `stop` skips the rules after it where it applies.
 * `expression` formulas are written as for the first cell of the range (`B2>C2`), and
 * Excel moves their relative parts to each cell.
 */
export type XlsxConditionalRule = (
  | { type: 'cellIs'; operator: XlsxCellIsOperator; formulas: string[] }
  | { type: 'expression'; formula: string }
  | { type: 'containsText' | 'notContainsText' | 'beginsWith' | 'endsWith'; text: string }
  | { type: 'containsBlanks' | 'notContainsBlanks' }
  /** Two or three colors from the lowest value to the highest; `min` / `max` fix the scale. */
  | { type: 'colorScale'; colors: string[]; min?: number; max?: number }
  | { type: 'dataBar'; color: string; min?: number; max?: number }
) & { format?: CellFormat; stop?: boolean };

/** The rules of one column, the first winning over the others where they disagree. */
export interface XlsxConditionalFormat {
  /** The column, 0-based. */
  col: number;
  /** Runs of rows `[from, to]`, 0-based in `rows` and inclusive. Default: every data row. */
  rows?: Array<[number, number]>;
  /** The rules, the first winning where they disagree. */
  rules: XlsxConditionalRule[];
}

/** A picture in a cell of an `XlsxSheet`. */
export interface XlsxImage {
  /** The row of its cell, 0-based in `rows`; the row grows to fit the picture. */
  row: number;
  /** The column of its cell, 0-based. */
  col: number;
  /** Where the picture comes from: `loadImages` fetches it into `data`. */
  src?: string;
  /** The PNG, JPEG or GIF bytes; a picture without them is left out. */
  data?: Uint8Array;
  /** Width in pixels. Default: the picture's own, scaled to `height` when only that is given. */
  width?: number;
  /** Height in pixels. Default: the picture's own, scaled to `width` when only that is given. */
  height?: number;
}

const esc = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    // characters XML 1.0 does not allow
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

const XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`;
const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';

export function colName(i: number): string {
  let s = '';
  for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}

/** A CSS color as Excel's ARGB (`FFRRGGBB`), or null when it is not hex or `rgb()`. */
export function toArgb(css: string | undefined): string | null {
  if (!css) return null;
  const s = css.trim().toLowerCase();
  let m = /^#([0-9a-f]{3,4})$/.exec(s);
  if (m) {
    const [r, g, b] = m[1];
    return `FF${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(s);
  if (m) return `FF${m[1]}`.toUpperCase();
  m = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/.exec(s);
  if (m) {
    const hex = m
      .slice(1, 4)
      .map((v) => Math.min(255, Number(v)).toString(16).padStart(2, '0'))
      .join('');
    return `FF${hex}`.toUpperCase();
  }
  return null;
}

/**
 * Excel's border style and color of a CSS border (`1px solid #000`, `2px dashed red`), or
 * null for none. Widths: 1px thin, 2px medium, 3px and more thick; colors as `toArgb` reads them.
 */
export function excelBorder(
  css: string | undefined,
): { style: string; color: string | null } | null {
  if (!css) return null;
  let width = 1;
  let kind = 'solid';
  const rest: string[] = [];
  for (const part of css.trim().split(/\s+(?![^(]*\))/)) {
    const w = /^(\d*\.?\d+)px$/.exec(part);
    if (w) width = Number(w[1]);
    else if (part === 'thin' || part === 'medium' || part === 'thick')
      width = { thin: 1, medium: 2, thick: 3 }[part];
    else if (/^(none|hidden|solid|dashed|dotted|double|groove|ridge|inset|outset)$/.test(part))
      kind = part;
    else rest.push(part);
  }
  if (kind === 'none' || kind === 'hidden' || width <= 0) return null;
  const style =
    kind === 'double'
      ? 'double'
      : kind === 'dotted'
        ? width > 1
          ? 'mediumDashDotDot'
          : 'dotted'
        : kind === 'dashed'
          ? width > 1
            ? 'mediumDashed'
            : 'dashed'
          : width >= 3
            ? 'thick'
            : width >= 2
              ? 'medium'
              : 'thin';
  return { style, color: toArgb(rest.join(' ')) };
}

/** A gradient as the fill of a cell style. */
function gradientFillXml(g: CellGradient): string {
  const stops = g.stops
    .map(
      (s) =>
        `<stop position="${Math.round(s.position * 10000) / 10000}"><color rgb="${toArgb(s.color)}"/></stop>`,
    )
    .join('');
  const at = (n: number) => Math.round(n * 10000) / 10000;
  return g.type === 'linear'
    ? `<fill><gradientFill degree="${at(g.degree)}">${stops}</gradientFill></fill>`
    : `<fill><gradientFill type="path" left="${at(g.left)}" right="${at(g.left)}" top="${at(g.top)}" bottom="${at(g.top)}">${stops}</gradientFill></fill>`;
}

/**
 * The styles part, shared by every sheet of a workbook. The first cell styles are fixed:
 * 0 normal, 1 header, 2 bold, 3 date; the rest are added as cells need them.
 */
class Styles {
  private readonly fonts = [
    `<font><sz val="11"/><name val="Calibri"/></font>`,
    `<font><b/><sz val="11"/><name val="Calibri"/></font>`,
  ];
  private readonly fills = [
    `<fill><patternFill patternType="none"/></fill>`,
    `<fill><patternFill patternType="gray125"/></fill>`,
    `<fill><patternFill patternType="solid"><fgColor rgb="FFEFF2F6"/></patternFill></fill>`,
  ];
  private readonly numFmts: string[] = [];
  /** 0 none, 1 the header cells'; then cells' own borders. */
  private readonly borders = [
    '<border/>',
    `<border><left style="thin"><color rgb="FFC8CDD5"/></left><right style="thin"><color rgb="FFC8CDD5"/></right>` +
      `<top style="thin"><color rgb="FFC8CDD5"/></top><bottom style="thin"><color rgb="FFC8CDD5"/></bottom></border>`,
  ];
  /** Formats of conditional formatting rules. */
  private readonly dxfs: string[] = [];
  private readonly xfs = [
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>`,
    `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>`,
    `<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>`,
    `<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`,
  ];
  private readonly xfIds = new Map<string, number>([
    ['0|0|0|', 0],
    ['0|1|0|', 2],
    ['14|0|0|', 3],
  ]);

  /** The id of a number format code (custom ids start at 164). */
  numFmt(code: string): number {
    let i = this.numFmts.indexOf(code);
    if (i < 0) i = this.numFmts.push(code) - 1;
    return 164 + i;
  }

  /** The cell style for a number format, a bold row, and a cell's own format. */
  cell(numFmtId: number, bold: boolean, f?: CellFormat): number {
    // the cell's own number format wins over its column's
    if (f?.numberFormat) numFmtId = this.numFmt(f.numberFormat);
    const borderId = this.border(f);
    const color = toArgb(f?.color);
    const fill = toArgb(f?.background);
    const b = bold || !!f?.bold;
    let fontId = b ? 1 : 0;
    if (f?.italic || f?.underline || color || f?.fontFamily || f?.fontSize) {
      const size = f?.fontSize && f.fontSize > 0 ? Math.round(f.fontSize * 100) / 100 : 11;
      fontId = this.add(
        this.fonts,
        `<font>${b ? '<b/>' : ''}${f?.italic ? '<i/>' : ''}${f?.underline ? '<u/>' : ''}<sz val="${size}"/>` +
          `${color ? `<color rgb="${color}"/>` : ''}<name val="${esc(f?.fontFamily || 'Calibri')}"/></font>`,
      );
    }
    // a gradient wins over the plain fill (its first stop, for readers without gradients)
    const gradient = parseGradient(f?.gradient);
    const fillId = gradient
      ? this.add(this.fills, gradientFillXml(gradient))
      : fill
        ? this.add(
            this.fills,
            `<fill><patternFill patternType="solid"><fgColor rgb="${fill}"/><bgColor indexed="64"/></patternFill></fill>`,
          )
        : 0;
    const align = f?.align ?? '';
    // locked is Excel's default: only an unlocked cell needs its protection written
    const unlocked = f?.locked === false;
    const key =
      `${numFmtId}|${fontId}|${fillId}|${align}${borderId ? `|${borderId}` : ''}` +
      (unlocked ? '|unlocked' : '');
    let id = this.xfIds.get(key);
    if (id === undefined) {
      id = this.xfs.length;
      this.xfIds.set(key, id);
      this.xfs.push(
        `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0"` +
          `${numFmtId ? ' applyNumberFormat="1"' : ''}${fontId ? ' applyFont="1"' : ''}` +
          `${fillId ? ' applyFill="1"' : ''}${borderId ? ' applyBorder="1"' : ''}` +
          `${align ? ' applyAlignment="1"' : ''}${unlocked ? ' applyProtection="1"' : ''}` +
          (align || unlocked
            ? `>${align ? `<alignment horizontal="${align}"/>` : ''}` +
              `${unlocked ? '<protection locked="0"/>' : ''}</xf>`
            : '/>'),
      );
    }
    return id;
  }

  /** The border of a cell's CSS borders; 0 (none) when it has none Excel can draw. */
  private border(f?: CellFormat): number {
    if (
      !f?.borderTop &&
      !f?.borderRight &&
      !f?.borderBottom &&
      !f?.borderLeft &&
      !f?.borderDiagonalUp &&
      !f?.borderDiagonalDown
    )
      return 0;
    const side = (name: string, css?: string) => {
      const b = excelBorder(css);
      return b
        ? `<${name} style="${b.style}">${b.color ? `<color rgb="${b.color}"/>` : '<color auto="1"/>'}</${name}>`
        : `<${name}/>`;
    };
    // one diagonal line style for both directions: down's when both are set
    const up = !!excelBorder(f.borderDiagonalUp);
    const down = !!excelBorder(f.borderDiagonalDown);
    const flags = `${up ? ' diagonalUp="1"' : ''}${down ? ' diagonalDown="1"' : ''}`;
    const xml =
      `<border${flags}>${side('left', f.borderLeft)}${side('right', f.borderRight)}` +
      `${side('top', f.borderTop)}${side('bottom', f.borderBottom)}` +
      `${side('diagonal', down ? f.borderDiagonalDown : f.borderDiagonalUp)}</border>`;
    return xml === '<border><left/><right/><top/><bottom/><diagonal/></border>'
      ? 0
      : this.add(this.borders, xml);
  }

  /** The id of a conditional format's look: font parts and a fill. */
  dxf(f: CellFormat | undefined): number {
    const color = toArgb(f?.color);
    const fill = toArgb(f?.background);
    const font =
      f?.bold || f?.italic || f?.underline || color
        ? `<font>${f?.bold ? '<b/>' : ''}${f?.italic ? '<i/>' : ''}${f?.underline ? '<u/>' : ''}` +
          `${color ? `<color rgb="${color}"/>` : ''}</font>`
        : '';
    // a rule's fill is its background color, not its pattern color
    const pattern = fill ? `<fill><patternFill><bgColor rgb="${fill}"/></patternFill></fill>` : '';
    return this.add(this.dxfs, `<dxf>${font}${pattern}</dxf>`);
  }

  private add(list: string[], xml: string): number {
    const i = list.indexOf(xml);
    return i >= 0 ? i : list.push(xml) - 1;
  }

  xml(): string {
    const numFmts = this.numFmts.length
      ? `<numFmts count="${this.numFmts.length}">${this.numFmts.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(f)}"/>`).join('')}</numFmts>`
      : '';
    return (
      `${XML}<styleSheet xmlns="${NS_MAIN}">${numFmts}` +
      `<fonts count="${this.fonts.length}">${this.fonts.join('')}</fonts>` +
      `<fills count="${this.fills.length}">${this.fills.join('')}</fills>` +
      `<borders count="${this.borders.length}">${this.borders.join('')}</borders>` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
      `<cellXfs count="${this.xfs.length}">${this.xfs.join('')}</cellXfs>` +
      (this.dxfs.length ? `<dxfs count="${this.dxfs.length}">${this.dxfs.join('')}</dxfs>` : '') +
      `</styleSheet>`
    );
  }
}

/** The worksheet part of one sheet, and its notes as Excel cell references. */
function sheetXml(
  sheet: XlsxSheet,
  styles: Styles,
  lists: Lists,
  pictures: PlacedImage[],
  charts: XlsxChart[] = [],
): {
  xml: string;
  notes: Array<{ ref: string; row: number; col: number; text: string }>;
  /** The sheet row (1-based) of the first data row. */
  first: number;
  /** Whether a cell holds a formula. */
  formulas: boolean;
  /** The hyperlinks written, in the order of their relationships (`rId4` on). */
  links: NonNullable<XlsxSheet['hyperlinks']>;
  /** Whether a cell holds a dynamic-array formula (cell metadata 1). */
  dynamic: boolean;
} {
  // number format id per column, for its numbers and dates
  const colFmt = sheet.columns.map((c) => (c.numFmt ? styles.numFmt(c.numFmt) : 0));
  const formats = new Map<string, CellFormat>();
  for (const f of sheet.cellFormats ?? []) formats.set(`${f.row}:${f.col}`, f.format);

  const headerRows: Array<Array<{ text: string; span?: number; rows?: number }>> =
    sheet.headerRows ?? [sheet.columns.map((c) => ({ text: c.header }))];
  const rowsXml: string[] = [];
  const merges: string[] = [];
  let r = 1;
  for (const hr of headerRows) {
    let c = 0;
    const cells: string[] = [];
    for (const h of hr) {
      const span = h.span ?? 1;
      cells.push(`<c r="${colName(c)}${r}" s="1" t="inlineStr"><is><t>${esc(h.text)}</t></is></c>`);
      for (let k = 1; k < span; k++) cells.push(`<c r="${colName(c + k)}${r}" s="1"/>`);
      const down = Math.max(1, Math.min(h.rows ?? 1, headerRows.length - (r - 1)));
      if (span > 1 || down > 1)
        merges.push(`${colName(c)}${r}:${colName(c + span - 1)}${r + down - 1}`);
      c += span;
    }
    rowsXml.push(`<row r="${r}">${cells.join('')}</row>`);
    r++;
  }
  const first = r;
  const bold = new Set(sheet.boldRows ?? []);
  // per column, looked up once and in the order the cells first need them (as before)
  const names = sheet.columns.map((_, c) => colName(c));
  const numStyle: number[] = [];
  const dateStyle: number[] = [];
  // the tallest picture of each row, in pixels, for the row's height
  const tall = new Map<number, number>();
  let formulas = false;
  let dynamic = false;
  for (const p of pictures) tall.set(p.row, Math.max(tall.get(p.row) ?? 0, p.height));
  for (const ch of charts) tall.set(ch.row, Math.max(tall.get(ch.row) ?? 0, ch.height));
  sheet.rows.forEach((row, i) => {
    const cells: string[] = [];
    const b = bold.has(i);
    // styles as before formats existed: bold rows keep only their bold, dates their format
    const style = (c: number, numFmtId: number, plain: number) => {
      const f = formats.size ? formats.get(`${i}:${c}`) : undefined;
      return f ? styles.cell(numFmtId, b, f) : plain;
    };
    const s = (n: number) => (n ? ` s="${n}"` : '');
    const width = Math.max(
      row.length,
      ...(formats.size ? sheet.columns.map((_, c) => c + 1) : [0]),
    );
    for (let c = 0; c < width; c++) {
      let v = row[c];
      const ref = `${names[c] ?? colName(c)}${r}`;
      // a formula goes before the value it gave
      let f = '';
      // cell metadata: 1 marks a dynamic-array formula (the only kind metadata.xml holds)
      let cm = '';
      if (isRichTextCell(v)) {
        const n = style(c, 0, b ? 2 : 0);
        const f = formats.size ? formats.get(`${i}:${c}`) : undefined;
        cells.push(
          `<c r="${ref}" t="inlineStr"${s(n)}><is>${richTextXml(v.richText, f, b)}</is></c>`,
        );
        continue;
      }
      if (v && typeof v === 'object' && !(v instanceof Date)) {
        if (v.dynamic) {
          const to = v.spill
            ? `${colName(c + Math.max(1, v.spill.cols) - 1)}${r + Math.max(1, v.spill.rows) - 1}`
            : ref;
          f = `<f t="array" ref="${to === ref ? ref : `${ref}:${to}`}">${esc(v.formula)}</f>`;
          cm = ' cm="1"';
          dynamic = true;
        } else f = `<f${v.array ? ` t="array" ref="${ref}"` : ''}>${esc(v.formula)}</f>`;
        v = v.value;
        formulas = true;
      }
      if (v === null || v === undefined || v === '') {
        const n = style(c, 0, b ? 2 : 0);
        if (n || f) cells.push(f ? `<c r="${ref}"${s(n)}${cm}>${f}</c>` : `<c r="${ref}"${s(n)}/>`);
      } else if (typeof v === 'number' && Number.isFinite(v)) {
        cells.push(
          `<c r="${ref}"${s(style(c, b ? 0 : colFmt[c], b ? 2 : (numStyle[c] ??= styles.cell(colFmt[c] ?? 0, false))))}${cm}>${f}<v>${v}</v></c>`,
        );
      } else if (typeof v === 'boolean') {
        cells.push(
          `<c r="${ref}" t="b"${s(style(c, 0, b ? 2 : 0))}${cm}>${f}<v>${v ? 1 : 0}</v></c>`,
        );
      } else if (v instanceof Date && !Number.isNaN(v.getTime())) {
        const fmt = colFmt[c] || 14;
        cells.push(
          `<c r="${ref}"${s(style(c, fmt, (dateStyle[c] ??= styles.cell(fmt, false))))}${cm}>${f}<v>${toSerial(v)}</v></c>`,
        );
      } else if (f) {
        // a formula's text result is a plain string; an error code is an error value
        const text = String(v);
        const type = EXCEL_ERRORS.has(text) ? 'e' : 'str';
        cells.push(
          `<c r="${ref}" t="${type}"${s(style(c, 0, b ? 2 : 0))}${cm}>${f}<v>${esc(text)}</v></c>`,
        );
      } else {
        cells.push(
          `<c r="${ref}" t="inlineStr"${s(style(c, 0, b ? 2 : 0))}><is><t xml:space="preserve">${esc(String(v))}</t></is></c>`,
        );
      }
    }
    const lvl = sheet.outline?.[i];
    const px = tall.get(i);
    // in points, with 2 px of margin above and below the picture
    const ht = px ? ` ht="${Math.max(15, Math.ceil((px + 4) * 0.75))}" customHeight="1"` : '';
    rowsXml.push(
      `<row r="${r}"${ht}${lvl ? ` outlineLevel="${Math.min(lvl, 7)}"` : ''}>${cells.join('')}</row>`,
    );
    r++;
  });

  // Excel calls a file with overlapping merges broken: a merge over merged cells is left out
  const taken = new Set<string>();
  merging: for (const m of sheet.merges ?? []) {
    const rows = Math.max(1, m.rows);
    const span = Math.max(1, m.cols ?? 1);
    if (rows * span < 2 || m.row < 0 || m.col < 0) continue;
    for (let y = m.row; y < m.row + rows; y++)
      for (let x = m.col; x < m.col + span; x++) if (taken.has(`${y}:${x}`)) continue merging;
    for (let y = m.row; y < m.row + rows; y++)
      for (let x = m.col; x < m.col + span; x++) taken.add(`${y}:${x}`);
    const top = first + m.row;
    merges.push(`${colName(m.col)}${top}:${colName(m.col + span - 1)}${top + rows - 1}`);
  }
  const cols = sheet.columns
    .map(
      (c, i) =>
        `<col min="${i + 1}" max="${i + 1}" width="${Math.max(6, Math.round((c.width ?? 100) / 7))}" customWidth="1"/>`,
    )
    .join('');
  const notes = (sheet.notes ?? [])
    .filter((n) => n.text && n.row >= 0 && n.col >= 0)
    .map((n) => ({ ...n, row: first - 1 + n.row, ref: `${colName(n.col)}${first + n.row}` }));
  const frozen =
    headerRows.length + Math.max(0, Math.min(sheet.frozenRows ?? 0, sheet.rows.length - 1));
  const frozenCols = Math.max(0, Math.min(sheet.frozenColumns ?? 0, sheet.columns.length - 1));
  const pane = frozenCols
    ? `<pane xSplit="${frozenCols}" ySplit="${frozen}" topLeftCell="${colName(frozenCols)}${frozen + 1}" activePane="bottomRight" state="frozen"/>` +
      `<selection pane="topRight"/><selection pane="bottomLeft"/><selection pane="bottomRight"/>`
    : `<pane ySplit="${frozen}" topLeftCell="A${frozen + 1}" activePane="bottomLeft" state="frozen"/>`;
  const validations = (sheet.validations ?? [])
    .filter((v) => v.col >= 0 && v.list.length)
    .map((v) => {
      const col = colName(v.col);
      const errors = v.strict === false ? '0' : '1';
      return (
        `<dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="${errors}" sqref="${col}${first}:${col}1048576">` +
        `<formula1>${esc(lists.formula(v.list))}</formula1></dataValidation>`
      );
    });
  const links = (sheet.hyperlinks ?? []).filter(
    (l) => l.row >= 0 && l.col >= 0 && l.row < sheet.rows.length && safeUrl(l.url),
  );
  const xml =
    `${XML}<worksheet xmlns="${NS_MAIN}" xmlns:r="${NS_REL}">` +
    `<sheetPr><outlinePr summaryBelow="0"/></sheetPr>` +
    `<sheetViews><sheetView workbookViewId="0">${pane}</sheetView></sheetViews>` +
    `<cols>${cols}</cols>` +
    `<sheetData>${rowsXml.join('')}</sheetData>` +
    protectionXml(sheet.protection) +
    (merges.length
      ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`
      : '') +
    conditionalXml(sheet, first, styles) +
    (validations.length
      ? `<dataValidations count="${validations.length}">${validations.join('')}</dataValidations>`
      : '') +
    // relationships rId1 to rId3 are the notes' and the drawing's (see `buildWorkbook`)
    (links.length
      ? `<hyperlinks>${links
          .map(
            (l, k) =>
              `<hyperlink ref="${colName(l.col)}${first + l.row}" r:id="rId${k + 4}"${l.tooltip ? ` tooltip="${esc(l.tooltip)}"` : ''}/>`,
          )
          .join('')}</hyperlinks>`
      : '') +
    (pictures.length || charts.length || sheet.shapes?.length ? `<drawing r:id="rId3"/>` : '') +
    // Excel draws notes from a legacy VML part; without it the comments are not shown
    (notes.length ? `<legacyDrawing r:id="rId2"/>` : '') +
    `</worksheet>`;
  return { xml, notes, first, formulas, dynamic, links };
}

/**
 * `<sheetProtection>`: its attributes say what is protected, so an allowed action is a 0
 * (`formatCells="0"`). Notes are Excel's objects. The hash goes in as Excel writes it.
 */
function protectionXml(p: SheetProtection | undefined): string {
  if (!p) return '';
  const allowed: Array<[keyof SheetProtection, string]> = [
    ['allowFormatCells', 'formatCells'],
    ['allowFormatColumns', 'formatColumns'],
    ['allowFormatRows', 'formatRows'],
    ['allowInsertColumns', 'insertColumns'],
    ['allowInsertRows', 'insertRows'],
    ['allowDeleteColumns', 'deleteColumns'],
    ['allowDeleteRows', 'deleteRows'],
    ['allowSort', 'sort'],
    ['allowFilter', 'autoFilter'],
  ];
  const h = p.hash;
  const legacy = h && h.algorithm.toLowerCase() === 'legacy';
  const password = !h
    ? ''
    : legacy
      ? ` password="${esc(h.value)}"`
      : ` algorithmName="${esc(h.algorithm)}" hashValue="${esc(h.value)}"` +
        `${h.salt ? ` saltValue="${esc(h.salt)}"` : ''}` +
        `${h.spinCount ? ` spinCount="${h.spinCount}"` : ''}`;
  return (
    `<sheetProtection${password} sheet="1"${p.allowNotes ? '' : ' objects="1"'} scenarios="1"` +
    allowed.map(([flag, attr]) => (p[flag] ? ` ${attr}="0"` : '')).join('') +
    '/>'
  );
}

/** A text for a formula: in quotes, quotes doubled. */
const quoted = (s: string) => `"${s.replace(/"/g, '""')}"`;

/** The `<conditionalFormatting>` parts of a sheet; priorities count from 1 in the sheet. */
function conditionalXml(sheet: XlsxSheet, first: number, styles: Styles): string {
  let priority = 0;
  const out: string[] = [];
  const last = first + sheet.rows.length - 1;
  for (const cf of sheet.conditionalFormats ?? []) {
    if (cf.col < 0 || !cf.rules.length) continue;
    const col = colName(cf.col);
    const runs = (cf.rows ?? [[0, sheet.rows.length - 1]])
      .map(([a, b]) => [first + Math.max(0, a), Math.min(last, first + b)])
      .filter(([a, b]) => a <= b);
    if (!runs.length) continue;
    const sqref = runs
      .map(([a, b]) => (a === b ? `${col}${a}` : `${col}${a}:${col}${b}`))
      .join(' ');
    // the first cell of the range: relative references are written for it
    const cell = `${col}${runs[0][0]}`;
    const rules = cf.rules.map((rule) => {
      const head = (type: string, extra = '') =>
        `<cfRule type="${type}"${rule.type !== 'colorScale' && rule.type !== 'dataBar' ? ` dxfId="${styles.dxf(rule.format)}"` : ''}` +
        ` priority="${++priority}"${rule.stop ? ' stopIfTrue="1"' : ''}${extra}>`;
      const formula = (f: string) => `<formula>${esc(f)}</formula>`;
      const value = (v: number | undefined, kind: 'min' | 'max') =>
        v === undefined ? `<cfvo type="${kind}"/>` : `<cfvo type="num" val="${v}"/>`;
      switch (rule.type) {
        case 'cellIs':
          return `${head('cellIs', ` operator="${rule.operator}"`)}${rule.formulas.map(formula).join('')}</cfRule>`;
        case 'expression':
          return `${head('expression')}${formula(rule.formula)}</cfRule>`;
        case 'containsText':
        case 'notContainsText':
        case 'beginsWith':
        case 'endsWith': {
          // SEARCH reads * ? ~ as wildcards: ~ keeps them as they are
          const search = quoted(rule.text.replace(/[~*?]/g, (c) => `~${c}`));
          const text = quoted(rule.text);
          const test = {
            containsText: `NOT(ISERROR(SEARCH(${search},${cell})))`,
            notContainsText: `ISERROR(SEARCH(${search},${cell}))`,
            beginsWith: `LEFT(${cell},LEN(${text}))=${text}`,
            endsWith: `RIGHT(${cell},LEN(${text}))=${text}`,
          }[rule.type];
          const operator = rule.type === 'notContainsText' ? 'notContains' : rule.type;
          return `${head(rule.type, ` operator="${operator}" text="${esc(rule.text)}"`)}${formula(test)}</cfRule>`;
        }
        case 'containsBlanks':
          return `${head(rule.type)}${formula(`LEN(${cell})=0`)}</cfRule>`;
        case 'notContainsBlanks':
          return `${head(rule.type)}${formula(`LEN(${cell})>0`)}</cfRule>`;
        case 'colorScale': {
          const colors = rule.colors.map(toArgb);
          if (colors.length < 2 || colors.length > 3 || colors.some((c) => !c)) return '';
          const mid = colors.length === 3 ? `<cfvo type="percent" val="50"/>` : '';
          return (
            `${head('colorScale')}<colorScale>${value(rule.min, 'min')}${mid}${value(rule.max, 'max')}` +
            `${colors.map((c) => `<color rgb="${c}"/>`).join('')}</colorScale></cfRule>`
          );
        }
        case 'dataBar': {
          const color = toArgb(rule.color);
          if (!color) return '';
          return (
            `${head('dataBar')}<dataBar>${value(rule.min, 'min')}${value(rule.max, 'max')}` +
            `<color rgb="${color}"/></dataBar></cfRule>`
          );
        }
      }
    });
    if (rules.some(Boolean))
      out.push(`<conditionalFormatting sqref="${sqref}">${rules.join('')}</conditionalFormatting>`);
  }
  return out.join('');
}

/** The comments part of a sheet's notes. */
function commentsXml(notes: Array<{ ref: string; text: string }>): string {
  return (
    `${XML}<comments xmlns="${NS_MAIN}"><authors><author></author></authors><commentList>` +
    notes
      .map(
        (n) =>
          `<comment ref="${n.ref}" authorId="0"><text><t xml:space="preserve">${esc(n.text)}</t></text></comment>`,
      )
      .join('') +
    `</commentList></comments>`
  );
}

/** The VML drawing Excel needs to show a sheet's notes (hidden until hovered). */
function vmlXml(notes: Array<{ row: number; col: number }>, sheetNo: number): string {
  const shapes = notes
    .map(
      (n, i) =>
        `<v:shape id="_x0000_s${sheetNo * 1024 + i + 1}" type="#_x0000_t202" style="position:absolute;margin-left:80pt;margin-top:2pt;width:144pt;height:60pt;z-index:${i + 1};visibility:hidden" fillcolor="#ffffe1" o:insetmode="auto">` +
        `<v:fill color2="#ffffe1"/><v:shadow on="t" color="black" obscured="t"/><v:path o:connecttype="none"/>` +
        `<v:textbox style="mso-direction-alt:auto"><div style="text-align:left"></div></v:textbox>` +
        `<x:ClientData ObjectType="Note"><x:MoveWithCells/><x:SizeWithCells/>` +
        `<x:Anchor>${n.col + 1}, 15, ${n.row}, 10, ${n.col + 3}, 15, ${n.row + 4}, 4</x:Anchor>` +
        `<x:AutoFill>False</x:AutoFill><x:Row>${n.row}</x:Row><x:Column>${n.col}</x:Column></x:ClientData></v:shape>`,
    )
    .join('');
  return (
    `<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">` +
    `<o:shapelayout v:ext="edit"><o:idmap v:ext="edit" data="${sheetNo}"/></o:shapelayout>` +
    `<v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe">` +
    `<v:stroke joinstyle="miter"/><v:path gradientshapeok="t" o:connecttype="rect"/></v:shapetype>` +
    `${shapes}</xml>`
  );
}

/**
 * The lists of dropdowns: in the rule itself when short enough (Excel allows 255 characters
 * and splits on commas), else as a column of a hidden sheet the workbook shares.
 */
class Lists {
  readonly columns: string[][] = [];
  private readonly refs = new Map<string, string>();

  constructor(readonly sheet: string) {}

  formula(list: string[]): string {
    const inline = list.join(',');
    if (inline.length <= 255 && !list.some((s) => /[,"]/.test(s))) return `"${inline}"`;
    const key = JSON.stringify(list);
    let ref = this.refs.get(key);
    if (!ref) {
      const col = colName(this.columns.push(list) - 1);
      ref = `'${this.sheet.replace(/'/g, "''")}'!$${col}$1:$${col}$${list.length}`;
      this.refs.set(key, ref);
    }
    return ref;
  }

  /** The hidden sheet: one list per column. */
  xml(): string {
    const height = Math.max(...this.columns.map((l) => l.length));
    const rows: string[] = [];
    for (let r = 0; r < height; r++) {
      const cells = this.columns
        .map((l, c) =>
          r < l.length
            ? `<c r="${colName(c)}${r + 1}" t="inlineStr"><is><t xml:space="preserve">${esc(l[r])}</t></is></c>`
            : '',
        )
        .join('');
      rows.push(`<row r="${r + 1}">${cells}</row>`);
    }
    return `${XML}<worksheet xmlns="${NS_MAIN}"><sheetData>${rows.join('')}</sheetData></worksheet>`;
  }
}

/** A picture of a sheet, with its size in pixels and its file in the workbook. */
interface PlacedImage {
  row: number;
  col: number;
  width: number;
  height: number;
  media: string;
}

const PICTURE_TYPES = { png: 'image/png', jpeg: 'image/jpeg', gif: 'image/gif' } as const;
type PictureType = keyof typeof PICTURE_TYPES;

/** The picture type of image bytes, from their signature: PNG, JPEG, GIF or null. */
export function pictureType(b: Uint8Array): PictureType | null {
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47)
    return 'png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.length > 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'gif';
  return null;
}

/** The size in pixels a PNG, GIF or JPEG header gives, or null. */
export function pictureSize(b: Uint8Array): { width: number; height: number } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const type = pictureType(b);
  if (type === 'png' && b.length >= 24) return { width: v.getUint32(16), height: v.getUint32(20) };
  if (type === 'gif' && b.length >= 10)
    return { width: v.getUint16(6, true), height: v.getUint16(8, true) };
  if (type === 'jpeg') {
    for (let p = 2; p + 9 < b.length;) {
      if (b[p] !== 0xff) return null;
      const marker = b[p + 1];
      // the start-of-frame markers hold the size (C4, C8 and CC are other segments)
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
        return { width: v.getUint16(p + 7), height: v.getUint16(p + 5) };
      p += 2 + v.getUint16(p + 2);
    }
  }
  return null;
}

/** The size to draw a picture at: as given, else its own, keeping its shape. */
function pictureBox(img: XlsxImage, data: Uint8Array): { width: number; height: number } {
  const own = pictureSize(data) ?? { width: 64, height: 64 };
  const ratio = own.height ? own.width / own.height : 1;
  if (img.width && img.height) return { width: img.width, height: img.height };
  if (img.height) return { width: Math.round(img.height * ratio), height: img.height };
  if (img.width) return { width: img.width, height: Math.round(img.width / ratio) };
  return own;
}

/**
 * Shapes in cells (`XlsxShape`), anchored to the cell at both ends so they move and size
 * with it. Excel's column width in pixels is about 7 per character unit, as the sheet's
 * `<col>` widths are written; the row is the default 20 pixels (15 points).
 */
function shapesXml(sheet: XlsxSheet, first: number, firstId: number): string {
  const EMU = 9525; // per pixel
  return (sheet.shapes ?? [])
    .filter((sh) => sh.row >= 0 && sh.col >= 0 && sh.col < sheet.columns.length)
    .map((sh, k) => {
      const width = Math.max(6, Math.round((sheet.columns[sh.col].width ?? 100) / 7)) * 7;
      const clamp = (px: number) => Math.round(Math.max(0, Math.min(width, px)) * EMU);
      const at = (n: number) => n * width;
      const [x1, x2] =
        sh.kind === 'milestone'
          ? [at(sh.from) - 5, at(sh.from) + 5]
          : [at(sh.from), Math.max(at(sh.from) + 1, at(sh.to))];
      const [y1, y2] = sh.kind === 'summary' ? [8, 12] : [5, 15];
      const row = first - 1 + sh.row;
      const end = (x: number, y: number) =>
        `<xdr:col>${sh.col}</xdr:col><xdr:colOff>${clamp(x)}</xdr:colOff>` +
        `<xdr:row>${row}</xdr:row><xdr:rowOff>${Math.round(y * EMU)}</xdr:rowOff>`;
      const color = /^#?([0-9a-f]{6})$/i.exec(sh.color)?.[1]?.toUpperCase() ?? '4F46E5';
      const id = firstId + k;
      return (
        `<xdr:twoCellAnchor editAs="twoCell"><xdr:from>${end(x1, y1)}</xdr:from><xdr:to>${end(x2, y2)}</xdr:to>` +
        `<xdr:sp macro="" textlink=""><xdr:nvSpPr><xdr:cNvPr id="${id}" name="Shape ${id - 1}"` +
        (sh.description ? ` descr="${esc(sh.description)}"` : '') +
        `/><xdr:cNvSpPr/></xdr:nvSpPr><xdr:spPr>` +
        `<a:prstGeom prst="${sh.kind === 'milestone' ? 'diamond' : 'rect'}"><a:avLst/></a:prstGeom>` +
        `<a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:ln><a:noFill/></a:ln></xdr:spPr>` +
        `</xdr:sp><xdr:clientData/></xdr:twoCellAnchor>`
      );
    })
    .join('');
}

/** The drawing part that places a sheet's pictures, each in its cell. */
function drawingXml(pictures: PlacedImage[], first: number, charts = ''): string {
  const EMU = 9525; // per pixel
  const NS_XDR = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing';
  const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
  return (
    `${XML}<xdr:wsDr xmlns:xdr="${NS_XDR}" xmlns:a="${NS_A}" xmlns:r="${NS_REL}">` +
    pictures
      .map((p, i) => {
        const cx = Math.round(p.width * EMU);
        const cy = Math.round(p.height * EMU);
        return (
          `<xdr:oneCellAnchor><xdr:from><xdr:col>${p.col}</xdr:col><xdr:colOff>${2 * EMU}</xdr:colOff>` +
          `<xdr:row>${first - 1 + p.row}</xdr:row><xdr:rowOff>${2 * EMU}</xdr:rowOff></xdr:from>` +
          `<xdr:ext cx="${cx}" cy="${cy}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${i + 2}" name="Picture ${i + 1}"/>` +
          `<xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>` +
          `<xdr:blipFill><a:blip r:embed="rId${i + 1}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>` +
          `<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>` +
          `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`
        );
      })
      .join('') +
    charts +
    `</xdr:wsDr>`
  );
}

/** Sheet names as Excel allows them: no `[]*?/\:`, at most 31 characters, unique. */
export function sheetNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((n, i) => {
    const base = n.replace(/[[\]*?/\\:]/g, ' ').slice(0, 31) || `Sheet${i + 1}`;
    let name = base;
    for (let k = 2; used.has(name.toLowerCase()); k++) {
      const tail = ` (${k})`;
      name = base.slice(0, 31 - tail.length) + tail;
    }
    used.add(name.toLowerCase());
    return name;
  });
}

/**
 * The metadata part Excel 365 writes for dynamic-array formulas: one cell metadata block
 * (`cm="1"`) of the type XLDAPR whose `fDynamic` flag says the formula spills. Without it
 * Excel 365 reads `t="array"` as an old array formula, fixed to its range.
 */
const METADATA_XML =
  `${XML}<metadata xmlns="${NS_MAIN}" xmlns:xda="http://schemas.microsoft.com/office/spreadsheetml/2017/dynamicarray">` +
  `<metadataTypes count="1"><metadataType name="XLDAPR" minSupportedVersion="120000" copy="1" pasteAll="1" pasteValues="1" merge="1" splitFirst="1" rowColShift="1" clearFormats="1" clearComments="1" assign="1" coerce="1" cellMeta="1"/></metadataTypes>` +
  `<futureMetadata name="XLDAPR" count="1"><bk><extLst><ext uri="{bdbb8cdc-fa1e-496e-a857-3c3f30c029c3}">` +
  `<xda:dynamicArrayProperties fDynamic="1" fCollapsed="0"/></ext></extLst></bk></futureMetadata>` +
  `<cellMetadata count="1"><bk><rc t="1" v="0"/></bk></cellMetadata></metadata>`;

/**
 * The `<definedNames>` of the workbook part: each sheet's own names with its `localSheetId`;
 * a `workbook` name once for the file when every sheet giving it agrees, else per sheet.
 * The first of the same name and scope wins. Then each sheet's `summaryRows`, as hidden names
 * of the sheet with its name in the file (`names`).
 */
function definedNamesXml(sheets: XlsxSheet[], names: string[]): string {
  const out: string[] = [];
  const shared = new Map<string, Array<{ sheet: number; name: XlsxDefinedName }>>();
  const seen = new Set<string>();
  const local = (sheet: number, n: XlsxDefinedName) => {
    const key = `${sheet}|${n.name.toUpperCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(
      `<definedName name="${esc(n.name)}" localSheetId="${sheet}">${esc(n.formula)}</definedName>`,
    );
  };
  sheets.forEach((s, i) => {
    for (const n of s.definedNames ?? []) {
      if (!n.name || !n.formula) continue;
      if (!n.workbook) {
        local(i, n);
        continue;
      }
      const key = n.name.toUpperCase();
      const list = shared.get(key) ?? [];
      list.push({ sheet: i, name: n });
      shared.set(key, list);
    }
  });
  for (const list of shared.values()) {
    if (list.every((x) => x.name.formula === list[0].name.formula)) {
      const n = list[0].name;
      out.push(`<definedName name="${esc(n.name)}">${esc(n.formula)}</definedName>`);
    } else for (const x of list) local(x.sheet, x.name);
  }
  sheets.forEach((s, i) => {
    if (!s.summaryRows?.length) return;
    // file rows from 1: under the header rows
    const top = (s.headerRows ?? [s.columns]).length;
    const rows = s.summaryRows.filter((r) => r >= 0 && r < s.rows.length).map((r) => top + r + 1);
    summaryRowsFormulas(names[i], rows).forEach((formula, k) => {
      const name = k ? `${SUMMARY_ROWS_NAME}${k + 1}` : SUMMARY_ROWS_NAME;
      out.push(
        `<definedName name="${name}" localSheetId="${i}" hidden="1">${esc(formula)}</definedName>`,
      );
    });
  });
  return out.length ? `<definedNames>${out.join('')}</definedNames>` : '';
}

/**
 * Builds an .xlsx file with one sheet per entry, in order. Styles are shared: 0 normal,
 * 1 header, 2 bold, 3 date, then number formats and cell formats as needed.
 */
export function buildWorkbook(sheets: XlsxSheet[]): Uint8Array {
  if (!sheets.length) throw new Error('A workbook needs at least one sheet');
  const styles = new Styles();
  const names = sheetNames(sheets.map((s) => s.name));
  // the hidden sheet of long dropdown lists, named apart from the others
  const used = new Set(names.map((n) => n.toLowerCase()));
  let listName = 'Lists';
  for (let k = 2; used.has(listName.toLowerCase()); k++) listName = `Lists (${k})`;
  const lists = new Lists(listName);
  // and the hidden sheet of the folded slices of pies, apart from both
  used.add(listName.toLowerCase());
  let helperName = 'Chart data';
  for (let k = 2; used.has(helperName.toLowerCase()); k++) helperName = `Chart data (${k})`;
  const helpers = new ChartHelpers(helperName);
  const parts: ZipEntry[] = [];
  const types: string[] = [];
  const WORKSHEET = 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml';
  // picture files, once each however many cells show them
  const media = new Map<Uint8Array, string>();
  let formulas = false;
  let dynamic = false;
  let chartCount = 0;
  const pictureTypes = new Set<PictureType>();
  sheets.forEach((sheet, i) => {
    const no = i + 1;
    const pictures: PlacedImage[] = [];
    for (const img of sheet.images ?? []) {
      const type = img.data && pictureType(img.data);
      if (!img.data || !type || img.row < 0 || img.col < 0) continue;
      let file = media.get(img.data);
      if (!file) {
        file = `image${media.size + 1}.${type === 'jpeg' ? 'jpeg' : type}`;
        media.set(img.data, file);
        parts.push({ name: `xl/media/${file}`, data: img.data });
        pictureTypes.add(type);
      }
      pictures.push({ row: img.row, col: img.col, media: file, ...pictureBox(img, img.data) });
    }
    const charts = (sheet.charts ?? []).filter(
      (c) => c.row >= 0 && c.col >= 0 && c.width > 0 && c.height > 0 && c.series.length,
    );
    const out = sheetXml(sheet, styles, lists, pictures, charts);
    const { xml, notes, first } = out;
    formulas ||= out.formulas;
    dynamic ||= out.dynamic;
    parts.push({ name: `xl/worksheets/sheet${no}.xml`, data: xml });
    types.push(`<Override PartName="/xl/worksheets/sheet${no}.xml" ContentType="${WORKSHEET}"/>`);
    const rels: string[] = [];
    if (notes.length) {
      parts.push(
        { name: `xl/comments${no}.xml`, data: commentsXml(notes) },
        { name: `xl/drawings/vmlDrawing${no}.vml`, data: vmlXml(notes, no) },
      );
      rels.push(
        `<Relationship Id="rId1" Type="${NS_REL}/comments" Target="../comments${no}.xml"/>`,
        `<Relationship Id="rId2" Type="${NS_REL}/vmlDrawing" Target="../drawings/vmlDrawing${no}.vml"/>`,
      );
      types.push(
        `<Override PartName="/xl/comments${no}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml"/>`,
      );
    }
    if (pictures.length || charts.length || sheet.shapes?.length) {
      // charts after the pictures: relationship and shape ids go on from theirs
      const anchors: string[] = [];
      const chartRels: string[] = [];
      for (const [k, chart] of charts.entries()) {
        const n = ++chartCount;
        const rId = `rId${pictures.length + k + 1}`;
        parts.push({
          name: `xl/charts/chart${n}.xml`,
          data: chartXml(chart, names[i], first, sheet.rows, sheet.columns, helpers),
        });
        types.push(
          `<Override PartName="/xl/charts/chart${n}.xml" ContentType="${CHART_CONTENT_TYPE}"/>`,
        );
        chartRels.push(
          `<Relationship Id="${rId}" Type="${NS_REL}/chart" Target="../charts/chart${n}.xml"/>`,
        );
        anchors.push(
          chartAnchorXml(chart, first - 1 + chart.row, sheet.columns, pictures.length + k + 2, rId),
        );
      }
      parts.push(
        {
          name: `xl/drawings/drawing${no}.xml`,
          // shapes after the charts: their ids go on from the charts'
          data: drawingXml(
            pictures,
            first,
            anchors.join('') + shapesXml(sheet, first, pictures.length + charts.length + 2),
          ),
        },
        {
          name: `xl/drawings/_rels/drawing${no}.xml.rels`,
          data:
            `${XML}<Relationships xmlns="${NS_PKG_REL}">` +
            pictures
              .map(
                (p, k) =>
                  `<Relationship Id="rId${k + 1}" Type="${NS_REL}/image" Target="../media/${p.media}"/>`,
              )
              .join('') +
            chartRels.join('') +
            `</Relationships>`,
        },
      );
      rels.push(
        `<Relationship Id="rId3" Type="${NS_REL}/drawing" Target="../drawings/drawing${no}.xml"/>`,
      );
      types.push(
        `<Override PartName="/xl/drawings/drawing${no}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`,
      );
    }
    for (const [k, l] of out.links.entries())
      rels.push(
        `<Relationship Id="rId${k + 4}" Type="${NS_REL}/hyperlink" Target="${esc(l.url.trim())}" TargetMode="External"/>`,
      );
    if (rels.length)
      parts.push({
        name: `xl/worksheets/_rels/sheet${no}.xml.rels`,
        data: `${XML}<Relationships xmlns="${NS_PKG_REL}">${rels.join('')}</Relationships>`,
      });
  });
  const hidden = lists.columns.length > 0;
  if (hidden) {
    const no = sheets.length + 1;
    parts.push({ name: `xl/worksheets/sheet${no}.xml`, data: lists.xml() });
    types.push(`<Override PartName="/xl/worksheets/sheet${no}.xml" ContentType="${WORKSHEET}"/>`);
  }
  const allNames = hidden ? [...names, listName] : [...names];
  if (helpers.columns.length) {
    allNames.push(helperName);
    const no = allNames.length;
    parts.push({ name: `xl/worksheets/sheet${no}.xml`, data: helpers.xml() });
    types.push(`<Override PartName="/xl/worksheets/sheet${no}.xml" ContentType="${WORKSHEET}"/>`);
    // its formulas are worked out again on opening, as the cells' are
    formulas = true;
  }
  const styleRel = allNames.length + 1;
  const definedNames = definedNamesXml(sheets, names);
  // Excel 365 reads a formula as a dynamic array only with this part (see dynamicArrayXml)
  if (dynamic) parts.push({ name: 'xl/metadata.xml', data: METADATA_XML });
  return zip([
    {
      name: '[Content_Types].xml',
      data:
        `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="xml" ContentType="application/xml"/>` +
        `<Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/>` +
        [...pictureTypes]
          .map((t) => `<Default Extension="${t}" ContentType="${PICTURE_TYPES[t]}"/>`)
          .join('') +
        `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
        types.join('') +
        (dynamic
          ? `<Override PartName="/xl/metadata.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheetMetadata+xml"/>`
          : '') +
        `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
        `</Types>`,
    },
    {
      name: '_rels/.rels',
      data:
        `${XML}<Relationships xmlns="${NS_PKG_REL}">` +
        `<Relationship Id="rId1" Type="${NS_REL}/officeDocument" Target="xl/workbook.xml"/>` +
        `</Relationships>`,
    },
    {
      name: 'xl/workbook.xml',
      data:
        `${XML}<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_REL}"><sheets>` +
        allNames
          .map(
            (n, i) =>
              `<sheet name="${esc(n)}" sheetId="${i + 1}"${i >= names.length ? ' state="hidden"' : ''} r:id="rId${i + 1}"/>`,
          )
          .join('') +
        // the cached results are the grid's: Excel works every formula out again on opening
        `</sheets>${definedNames}${formulas ? '<calcPr fullCalcOnLoad="1"/>' : ''}</workbook>`,
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data:
        `${XML}<Relationships xmlns="${NS_PKG_REL}">` +
        allNames
          .map(
            (_, i) =>
              `<Relationship Id="rId${i + 1}" Type="${NS_REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
          )
          .join('') +
        `<Relationship Id="rId${styleRel}" Type="${NS_REL}/styles" Target="styles.xml"/>` +
        (dynamic
          ? `<Relationship Id="rId${styleRel + 1}" Type="${NS_REL}/sheetMetadata" Target="metadata.xml"/>`
          : '') +
        `</Relationships>`,
    },
    ...parts,
    { name: 'xl/styles.xml', data: styles.xml() },
  ]);
}

/** Builds an .xlsx file with one sheet. See `buildWorkbook` for several. */
export function buildXlsx(sheet: XlsxSheet): Uint8Array {
  return buildWorkbook([sheet]);
}

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
