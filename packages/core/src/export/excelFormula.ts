import { ARRAY_FUNCTIONS as RANGE_RESULTS, parseFormula, type Node } from '../formula/formula';
import { columnLetter, type CellAddress } from '../formula/a1';

/**
 * Where the cells of a grid's sheet (columns in definition order, rows in source order, as
 * formulas address them) went in an exported sheet, and which of them run on without a gap,
 * so a range can be checked in one step.
 */
export interface SheetLayout {
  /** Exported column (0-based) of each sheet column, -1 when it is not exported. */
  cols: Int32Array;
  /** Exported sheet row (1-based) of each sheet row, 0 when it is not exported. */
  rows: Int32Array;
  /** The last sheet column from each one on that is exported right after the one before. */
  colRun: Int32Array;
  rowRun: Int32Array;
}

/** A layout from the exported place of each sheet column and row (-1 / 0: left out). */
export function sheetLayout(cols: number[], rows: number[]): SheetLayout {
  const run = (out: ArrayLike<number>, none: number) => {
    const r = new Int32Array(out.length);
    for (let i = out.length - 1; i >= 0; i--)
      r[i] = out[i] !== none && i + 1 < out.length && out[i + 1] === out[i] + 1 ? r[i + 1] : i;
    return r;
  };
  const c = Int32Array.from(cols);
  const r = Int32Array.from(rows);
  return { cols: c, rows: r, colRun: run(c, -1), rowRun: run(r, 0) };
}

/** What `toExcelFormula` needs to know about the grid a formula comes from. */
export interface ExcelFormulaContext {
  /**
   * The exported cell a field or column name stands for in the formula's row (`bracket` for
   * `[Column name]`), or null when it has none: a field that is not a column, a column left
   * out of the export, a named range.
   */
  name(name: string, bracket: boolean): { col: number; row: number } | null;
  /** Whether a name spelled like a cell address (`ab1`) is a column or field instead. */
  isName(name: string): boolean;
  /**
   * The layout of the formula's own sheet (no `sheet`), or of another sheet by the name the
   * formula gives it, with the name it has in the file; null when it is not in the file.
   */
  sheet(name?: string): { name?: string; layout: SheetLayout } | null;
  /** Cell addresses written with `$` on both parts (conditional formatting rules). */
  absolute?: boolean;
  /**
   * A named range or constant as the file defines it (a `<definedName>`): the name to write,
   * and whether it stands for more than one cell. Null, or no function, when the file has no
   * such name: a formula using it keeps its value.
   */
  definedName?(name: string): { name: string; range: boolean } | null;
  /**
   * Formulas whose result may have more than one cell are written as dynamic-array formulas
   * (Excel 365's spilling) instead of giving null.
   */
  dynamicArrays?: boolean;
}

/**
 * A formula as Excel stores it (without `=`), and whether it must be an array formula.
 * `dynamic` (only with `dynamicArrays`) marks a formula Excel 365 keeps as a dynamic array:
 * its result may spill, or it calls a function that gives a range (`SUM(UNIQUE(A1:A9))`).
 */
export interface ExcelFormula {
  formula: string;
  array: boolean;
  dynamic?: true;
}

/** Functions Excel has under the same name and with the same meaning. */
export const NATIVE = new Set(
  (
    'SUM SUMSQ PRODUCT SUMPRODUCT ABS SIGN SQRT SQRTPI POWER EXP LN LOG LOG10 PI MOD QUOTIENT ' +
    'INT TRUNC ROUND ROUNDUP ROUNDDOWN MROUND CEILING FLOOR EVEN ODD GCD LCM FACT FACTDOUBLE ' +
    'COMBIN PERMUT MULTINOMIAL RAND RANDBETWEEN SIN COS TAN ASIN ACOS ATAN ATAN2 SINH COSH TANH ' +
    'DEGREES RADIANS SUMIF SUMIFS SUBTOTAL AVERAGE AVERAGEA COUNT COUNTA COUNTBLANK COUNTIF ' +
    'COUNTIFS AVERAGEIF AVERAGEIFS MIN MAX MINA MAXA MEDIAN LARGE SMALL STDEVA STDEVPA VARA ' +
    'VARPA AVEDEV DEVSQ GEOMEAN HARMEAN CORREL SLOPE INTERCEPT RSQ STANDARDIZE LEN UPPER LOWER ' +
    'PROPER TRIM CLEAN LEFT RIGHT MID FIND SEARCH SUBSTITUTE REPLACE REPT EXACT TEXT VALUE FIXED ' +
    'DOLLAR CHAR CODE T N DATE TIME TODAY NOW YEAR MONTH DAY HOUR MINUTE SECOND WEEKDAY WEEKNUM ' +
    'EDATE EOMONTH DAYS360 DATEDIF NETWORKDAYS WORKDAY YEARFRAC DATEVALUE TIMEVALUE NOT TRUE ' +
    'FALSE ISBLANK ISNUMBER ISTEXT ISNONTEXT ISLOGICAL ISEVEN ISODD NA TYPE VLOOKUP HLOOKUP ' +
    'LOOKUP MATCH INDEX ROWS COLUMNS PMT IPMT PPMT FV PV NPER NPV IRR RATE SLN MODE RANK ' +
    'PERCENTILE QUARTILE STDEV STDEVP VAR VARP FORECAST PEARSON COVAR PERCENTRANK IF IFERROR ' +
    'AND OR CHOOSE ISERROR ISERR ISNA INDIRECT OFFSET HYPERLINK'
  ).split(' '),
);

/** Functions newer than the file format: Excel stores them with the `_xlfn.` prefix. */
export const PREFIXED = new Set(
  (
    'CONCAT TEXTJOIN IFS MAXIFS MINIFS SWITCH XOR IFNA DAYS ISOWEEKNUM XLOOKUP XMATCH ' +
    'NUMBERVALUE UNICHAR UNICODE COMBINA TEXTBEFORE TEXTAFTER MODE.SNGL RANK.EQ RANK.AVG ' +
    'PERCENTILE.INC PERCENTILE.EXC QUARTILE.INC QUARTILE.EXC PERCENTRANK.INC STDEV.S STDEV.P ' +
    'VAR.S VAR.P COVARIANCE.P COVARIANCE.S FORECAST.LINEAR CEILING.MATH FLOOR.MATH ' +
    // round 7: arrays, text splitting, LET and LAMBDA
    'TAKE DROP CHOOSEROWS CHOOSECOLS VSTACK HSTACK TOCOL TOROW WRAPROWS WRAPCOLS TEXTSPLIT ' +
    'LET LAMBDA MAP REDUCE SCAN BYROW BYCOL MAKEARRAY'
  ).split(' '),
);

/**
 * Functions whose result is a range: it would spill, which a plain cell formula cannot.
 * `INDIRECT` and `OFFSET` give a range only for some arguments (`spillsReference`).
 */
const ARRAY_FUNCTIONS = new Set(
  [...RANGE_RESULTS].filter((name) => name !== 'INDIRECT' && name !== 'OFFSET'),
);

/**
 * Functions only Excel 365 (and 2021) has, that pass on whatever their arguments or lambda
 * give: written as dynamic-array formulas, so an older Excel keeps the value.
 */
const LAMBDA_ERA = new Set(['LET', 'LAMBDA', 'REDUCE']);

/** Whether a function name is one the writer knows (else it may be a name holding a LAMBDA). */
const knownFunction = (name: string): boolean =>
  !!DYNAMIC[name] || name in RENAMED || NATIVE.has(name) || PREFIXED.has(name);

/**
 * The name Excel stores a grid function under (`_xlfn.TAKE`, `_xlfn._xlws.SORT`), or null
 * when the export does not write it (the cell keeps its value).
 */
export function excelFunctionName(name: string): string | null {
  const upper = name.toUpperCase();
  if (DYNAMIC[upper]) return DYNAMIC[upper].name;
  if (upper in RENAMED) return RENAMED[upper];
  if (PREFIXED.has(upper)) return `_xlfn.${upper}`;
  return NATIVE.has(upper) ? upper : null;
}

/** True when `INDIRECT` / `OFFSET` at the top of a formula stand for more than one cell. */
function spillsReference(n: Extract<Node, { t: 'call' }>): boolean {
  const [a, , , h, w] = n.args;
  if (n.name === 'INDIRECT') return a?.t === 'lit' && String(a.v).includes(':');
  if (n.name !== 'OFFSET') return false;
  const size = (x: Node | undefined) => (x?.t === 'lit' && typeof x.v === 'number' ? x.v : 1);
  if (h === undefined && w === undefined) return a?.t === 'range';
  return Math.abs(size(h)) * Math.abs(size(w)) !== 1;
}

/**
 * The range functions as Excel 365 stores them (`_xlws.` for the ones it files under the
 * worksheet namespace), and the most arguments the grid's take: past them Excel reads
 * arguments the grid does not have (`UNIQUE`'s and `SORT`'s `by_col`).
 */
const DYNAMIC: Record<string, { name: string; max: number }> = {
  TRANSPOSE: { name: 'TRANSPOSE', max: 1 },
  UNIQUE: { name: '_xlfn.UNIQUE', max: 1 },
  SORT: { name: '_xlfn._xlws.SORT', max: 3 },
  FILTER: { name: '_xlfn._xlws.FILTER', max: 3 },
  SEQUENCE: { name: '_xlfn.SEQUENCE', max: 4 },
};

/** The grid's other names for functions, as Excel writes them. */
const RENAMED: Record<string, string> = { AVG: 'AVERAGE', CONCATENATE: '_xlfn.CONCAT' };

class Untranslatable extends Error {}
const fail = (): never => {
  throw new Untranslatable();
};

/** Binding strength of the operators, as Excel reads them (higher binds tighter). */
const PREC: Record<string, number> = {
  '=': 1,
  '==': 1,
  '<>': 1,
  '!=': 1,
  '<': 1,
  '>': 1,
  '<=': 1,
  '>=': 1,
  '&': 2,
  '+': 3,
  '-': 3,
  '*': 4,
  '/': 4,
  '^': 5,
};
const EXCEL_OP: Record<string, string> = { '==': '=', '!=': '<>' };

/** True when a tree gives more than one value at its top: the result would spill. */
function arrayValued(n: Node, ctx: ExcelFormulaContext): boolean {
  switch (n.t) {
    case 'range':
      return true;
    case 'ref':
      return !n.bracket && !!ctx.definedName?.(n.name)?.range;
    case 'lit':
      return Array.isArray(n.v);
    case 'call':
      return ARRAY_FUNCTIONS.has(n.name) || spillsReference(n);
    case 'un':
    case 'pct':
      return arrayValued(n.a, ctx);
    case 'bin':
      return arrayValued(n.a, ctx) || arrayValued(n.b, ctx);
    default:
      return false;
  }
}

/** True when a function that gives a range is called anywhere in a tree. */
function callsArray(n: Node): boolean {
  switch (n.t) {
    case 'call':
      return (
        ARRAY_FUNCTIONS.has(n.name) ||
        LAMBDA_ERA.has(n.name) ||
        // a LAMBDA called by its name (a LET's or the file's)
        !knownFunction(n.name) ||
        n.args.some(callsArray)
      );
    case 'apply':
      return true;
    case 'un':
    case 'pct':
      return callsArray(n.a);
    case 'bin':
    case 'logic':
      return callsArray(n.a) || callsArray(n.b);
    default:
      return false;
  }
}

/**
 * True when operators work on a range cell by cell somewhere (`SUM(B1:B3*C1:C3)`): Excel
 * before dynamic arrays reads that right only as an array formula.
 */
function needsArray(n: Node, ctx: ExcelFormulaContext): boolean {
  switch (n.t) {
    case 'call':
      return n.args.some((a) => needsArray(a, ctx));
    case 'un':
    case 'pct':
      return arrayValued(n.a, ctx) || needsArray(n.a, ctx);
    case 'bin':
      return arrayValued(n, ctx) || needsArray(n.a, ctx) || needsArray(n.b, ctx);
    case 'logic':
      return needsArray(n.a, ctx) || needsArray(n.b, ctx);
    default:
      return false;
  }
}

const quote = (sheet: string) => `'${sheet.replace(/'/g, "''")}'!`;

/**
 * A grid formula (without its `=`) as an Excel formula over the exported cells, or null when
 * Excel cannot work it out the same way: a reference to a cell, column or sheet that is not in
 * the file, a range whose cells are not side by side there (sorted or grouped rows), a named
 * range the file does not define, a function Excel lacks or reads differently (`ROW()`,
 * `COALESCE`, your own), or, without `dynamicArrays`, a result that spills.
 */
export function toExcelFormula(src: string, ctx: ExcelFormulaContext): ExcelFormula | null {
  let tree: Node;
  try {
    tree = parseFormula(src);
  } catch {
    return null;
  }
  try {
    const dynamic = arrayValued(tree, ctx) || callsArray(tree);
    if (dynamic && !ctx.dynamicArrays) return null;
    const formula = emit(tree, ctx, 0, false);
    const array = needsArray(tree, ctx);
    return dynamic ? { formula, array, dynamic: true } : { formula, array };
  } catch (e) {
    if (e instanceof Untranslatable) return null;
    throw e;
  }
}

/** No names bound by a LET or LAMBDA. */
const NO_VARS: ReadonlyMap<string, string> = new Map();

/** A LET name or LAMBDA parameter as Excel stores it: `_xlpm.rate`. */
function param(n: Node | undefined): string {
  if (n?.t !== 'ref' || n.bracket) return fail();
  return `_xlpm.${n.name}`;
}

/**
 * A grid formula tree as Excel's text. `vars` are the LET names and LAMBDA parameters bound
 * around the tree (upper case, to their spelling), which Excel writes with `_xlpm.`.
 */
function emit(
  n: Node,
  ctx: ExcelFormulaContext,
  outer: number,
  right: boolean,
  vars: ReadonlyMap<string, string> = NO_VARS,
): string {
  const sub = (a: Node) => emit(a, ctx, 0, false, vars);
  switch (n.t) {
    case 'lit':
      if (n.v === undefined) return ''; // a left-out argument
      if (Array.isArray(n.v))
        return `{${n.v.map((r: unknown[]) => r.map((v) => emit({ t: 'lit', v }, ctx, 0, false)).join(',')).join(';')}}`;
      if (typeof n.v === 'number') return String(n.v).toUpperCase();
      if (typeof n.v === 'boolean') return n.v ? 'TRUE' : 'FALSE';
      return `"${String(n.v).replace(/"/g, '""')}"`;
    case 'ref': {
      const bound = n.bracket ? undefined : vars.get(n.name.toUpperCase());
      if (bound) return `_xlpm.${bound}`;
      const at = ctx.name(n.name, n.bracket);
      if (at) return `${columnLetter(at.col)}${at.row}`;
      return (!n.bracket && ctx.definedName?.(n.name)?.name) || fail();
    }
    case 'cell': {
      if (n.sheet === undefined && ctx.isName(n.name)) {
        const at = ctx.name(n.name, false);
        return at ? `${columnLetter(at.col)}${at.row}` : fail();
      }
      return reference(ctx, n.sheet, n.at, undefined);
    }
    case 'range':
      return reference(ctx, n.sheet, n.from, n.to);
    case 'call': {
      // a LAMBDA bound by LET, or one the file defines as a name, called by its name
      if (vars.has(n.name) && knownFunction(n.name)) fail();
      if (vars.has(n.name)) return `_xlpm.${vars.get(n.name)}(${n.args.map(sub).join(',')})`;
      if (!knownFunction(n.name)) {
        const named = ctx.definedName?.(n.name)?.name ?? fail();
        return `${named}(${n.args.map(sub).join(',')})`;
      }
      const dyn = DYNAMIC[n.name];
      if (dyn && n.args.length > dyn.max) fail();
      const name = excelFunctionName(n.name) ?? fail();
      if (n.name === 'LET' || n.name === 'LAMBDA') return `${name}(${binding(n, ctx, vars)})`;
      if (n.name === 'INDIRECT') return `${name}(${indirect(n, ctx)})`;
      if (n.name === 'OFFSET') offsetFits(n, ctx);
      const args = n.args.map(sub);
      // a FILTER that keeps nothing is #N/A in the grid (as in Google Sheets), #CALC! in Excel
      // and LibreOffice: the grid's answer given as the value for no rows
      if (n.name === 'FILTER' && args.length === 2) args.push('NA()');
      return `${name}(${args.join(',')})`;
    }
    case 'apply':
      return `${sub(n.fn)}(${n.args.map(sub).join(',')})`;
    case 'logic':
      return `${n.op}(${sub(n.a)},${sub(n.b)})`;
    case 'err':
      // a reference copied off the sheet: Excel writes the error the same way
      return n.code;
    case 'un': {
      // Excel's minus binds tighter than ^: -(2^2) keeps its brackets
      const a = sub(n.a);
      return `${n.op}${n.a.t === 'bin' ? `(${a})` : a}`;
    }
    case 'pct': {
      const a = sub(n.a);
      return `${n.a.t === 'bin' || n.a.t === 'un' ? `(${a})` : a}%`;
    }
    case 'bin': {
      const p = PREC[n.op];
      const text = `${emit(n.a, ctx, p, false, vars)}${EXCEL_OP[n.op] ?? n.op}${emit(n.b, ctx, p, true, vars)}`;
      // the grid's ^ groups to the right, Excel's to the left: brackets either way
      const wrap = p < outer || (p === outer && (right || p === 5));
      return wrap ? `(${text})` : text;
    }
  }
}

/**
 * The arguments of LET (names and values, then the result) or LAMBDA (parameters, then the
 * body), each name with `_xlpm.` and seen by what follows it.
 */
function binding(
  n: Extract<Node, { t: 'call' }>,
  ctx: ExcelFormulaContext,
  outer: ReadonlyMap<string, string>,
): string {
  const vars = new Map(outer);
  const out: string[] = [];
  const last = n.args.length - 1;
  n.args.forEach((a, i) => {
    const name = i < last && (n.name === 'LAMBDA' || i % 2 === 0);
    if (name) {
      out.push(param(a));
      // a LET value does not see its own name; a LAMBDA's parameters all come first
      if (n.name === 'LAMBDA') bind(vars, a);
    } else {
      out.push(emit(a, ctx, 0, false, vars));
      if (n.name === 'LET' && i < last) bind(vars, n.args[i - 1]);
    }
  });
  return out.join(',');
}

/** Adds a LET name or LAMBDA parameter, as it is spelled where it is bound. */
function bind(vars: Map<string, string>, n: Node): void {
  const name = (n as { name: string }).name;
  vars.set(name.toUpperCase(), name);
}

/**
 * `INDIRECT`'s text moved to where its cells went: only a constant A1-style reference, as
 * text worked out when the formula runs could point anywhere in the file.
 */
function indirect(n: Extract<Node, { t: 'call' }>, ctx: ExcelFormulaContext): string {
  const [a, style] = n.args;
  if (a?.t !== 'lit' || typeof a.v !== 'string') return fail();
  if (style && !(style.t === 'lit' && (style.v === true || style.v === undefined))) fail();
  let tree: Node;
  try {
    tree = parseFormula(a.v.trim());
  } catch {
    return fail();
  }
  const moved =
    tree.t === 'cell'
      ? reference(ctx, tree.sheet, tree.at, undefined)
      : tree.t === 'range'
        ? reference(ctx, tree.sheet, tree.from, tree.to)
        : fail();
  return `"${moved.replace(/"/g, '""')}"`;
}

/**
 * Fails unless `OFFSET` reaches the same cells in the file as in the grid: its reference is
 * an address or a range, and the rows and columns it can move over lie in the file as in the
 * grid (all of the sheet's, unless the moves and size are constants).
 */
function offsetFits(n: Extract<Node, { t: 'call' }>, ctx: ExcelFormulaContext): void {
  const [base, dr, dc, h, w] = n.args;
  if (base?.t !== 'cell' && base?.t !== 'range') return fail();
  const from = base.t === 'cell' ? base.at : base.from;
  const to = base.t === 'cell' ? base.at : base.to;
  if (base.t === 'cell' && base.sheet === undefined && ctx.isName(base.name)) fail();
  const { layout } = ctx.sheet(base.sheet) ?? fail();
  const constant = (x: Node | undefined, none: number): number | null =>
    x === undefined || (x.t === 'lit' && x.v === undefined)
      ? none
      : x.t === 'lit' && typeof x.v === 'number'
        ? Math.trunc(x.v)
        : x.t === 'un' && x.a.t === 'lit' && typeof x.a.v === 'number'
          ? Math.trunc(x.op === '-' ? -x.a.v : x.a.v)
          : null;
  const r0 = Math.min(from.row, to.row);
  const c0 = Math.min(from.col, to.col);
  const rows = constant(dr, 0);
  const cols = constant(dc, 0);
  const height = constant(h, Math.abs(to.row - from.row) + 1);
  const width = constant(w, Math.abs(to.col - from.col) + 1);
  const lastRow = layout.rows.length - 1;
  const lastCol = layout.cols.length - 1;
  const span = (start: number, size: number): [number, number] =>
    size > 0 ? [start, start + size - 1] : [start + size + 1, start];
  let [top, bottom] = [0, lastRow];
  let [left, right] = [0, lastCol];
  if (rows !== null && height !== null && from.row >= 0) {
    const [a, b] = span(r0 + rows, height);
    [top, bottom] = [Math.min(a, r0), Math.max(b, Math.max(from.row, to.row))];
  }
  if (cols !== null && width !== null) {
    const [a, b] = span(c0 + cols, width);
    [left, right] = [Math.min(a, c0), Math.max(b, Math.max(from.col, to.col))];
  }
  if (from.row >= 0) {
    if (top < 0 || bottom > lastRow || !layout.rows[top] || layout.rowRun[top] < bottom) fail();
  }
  if (left < 0 || right > lastCol || layout.cols[left] < 0 || layout.colRun[left] < right) fail();
}

/** A cell or range of a sheet at its place in the file. */
function reference(
  ctx: ExcelFormulaContext,
  sheet: string | undefined,
  from: CellAddress,
  to: CellAddress | undefined,
): string {
  const target = ctx.sheet(sheet) ?? fail();
  const { layout } = target;
  const prefix = target.name === undefined ? '' : quote(target.name);
  const abs = ctx.absolute;
  const rowCount = layout.rows.length;
  if (!to) {
    if (from.col >= layout.cols.length || from.row >= rowCount) fail();
    const col = layout.cols[from.col];
    const row = layout.rows[from.row];
    if (col < 0 || !row) fail();
    return `${prefix}${part(col, row, abs || from.absCol, abs || from.absRow)}`;
  }
  const c0 = Math.min(from.col, to.col);
  const c1 = Math.max(from.col, to.col);
  const whole = from.row < 0;
  const r0 = whole ? 0 : Math.min(from.row, to.row);
  // a range past the data stops at the last row, as the grid reads it
  const r1 = Math.min(rowCount - 1, whole ? rowCount - 1 : Math.max(from.row, to.row));
  if (c1 >= layout.cols.length || r0 > r1) fail();
  if (layout.cols[c0] < 0 || layout.colRun[c0] < c1) fail();
  if (!layout.rows[r0] || layout.rowRun[r0] < r1) fail();
  return (
    `${prefix}${part(layout.cols[c0], layout.rows[r0], abs || from.absCol, abs || whole || from.absRow)}` +
    `:${part(layout.cols[c1], layout.rows[r1], abs || to.absCol, abs || whole || to.absRow)}`
  );
}

const part = (col: number, row: number, absCol?: boolean, absRow?: boolean) =>
  `${absCol ? '$' : ''}${columnLetter(col)}${absRow ? '$' : ''}${row}`;
