/**
 * Excel formulas read from a file, as grid formulas: the reverse of `export/excelFormula.ts`.
 * Addresses of the file go back to the grid's sheet columns and rows; a formula Excel and the
 * grid would work out differently is left out (the cell keeps the value Excel saved).
 */
import { BUILTIN_FUNCTIONS, parseFormula, rewriteReferences, type Node } from '../formula/formula';
import { LAZY_FUNCTIONS } from '../formula/functions';
import type { CellAddress } from '../formula/a1';
import { NATIVE, PREFIXED } from '../export/excelFormula';

/**
 * Where the cells of a sheet of the file went in a grid: the grid's sheet column of each file
 * column and sheet row of each file row (both 0-based, -1 when not imported). Rows past the
 * last file row follow the last one, so `SUM(B2:B100)` over the data and the empty rows under
 * it still reads the same cells.
 */
export interface ImportedSheetPlaces {
  cols: Int32Array;
  rows: Int32Array;
  /** The last file column / row from each one on whose grid places run on without a gap. */
  colRun: Int32Array;
  rowRun: Int32Array;
}

/** Places from the grid place of each file column and row (-1: not imported). */
export function importedPlaces(cols: number[], rows: number[]): ImportedSheetPlaces {
  const run = (to: Int32Array) => {
    const r = new Int32Array(to.length);
    for (let i = to.length - 1; i >= 0; i--)
      r[i] = to[i] >= 0 && i + 1 < to.length && to[i + 1] === to[i] + 1 ? r[i + 1] : i;
    return r;
  };
  const c = Int32Array.from(cols);
  const r = Int32Array.from(rows);
  return { cols: c, rows: r, colRun: run(c), rowRun: run(r) };
}

/** What `fromExcelFormula` needs to know about the grids the formula goes to. */
export interface FromExcelContext {
  /**
   * The places of the formula's own sheet (no `sheet`) or of another sheet of the file by its
   * name there, with the name the grid's formulas give it (none for the own sheet); null when
   * that sheet was not imported into a grid linked with this one.
   */
  sheet(name?: string): { name?: string; places: ImportedSheetPlaces } | null;
  /** Whether a name spelled like an address (`ab1`) is a column or field of the grid. */
  isName(name: string): boolean;
  /** Whether the grid's function of this name is the built-in one (not replaced by the app). */
  builtin(name: string): boolean;
  /**
   * Whether a defined name of the file is one of the grid's names now (imported with
   * `names`), so a formula using it can stay a formula. Without it every name keeps the value.
   */
  definedName?(name: string): boolean;
}

/**
 * Functions Excel has with the same meaning as the grid's: what the export writes, and back.
 * `INDIRECT` and `OFFSET` are left out: their text and moves count in the file's cells, which
 * are not the grid's (a header row, columns not imported).
 */
const SAME = new Set(
  [
    ...NATIVE,
    ...PREFIXED,
    'CONCATENATE',
    'TRANSPOSE',
    'UNIQUE',
    'SORT',
    'FILTER',
    'SEQUENCE',
  ].filter((name) => name !== 'INDIRECT' && name !== 'OFFSET'),
);

class Untranslatable extends Error {}
const fail = (): never => {
  throw new Untranslatable();
};

/**
 * An Excel formula of a cell (without `=`, as the file stores it) as a grid formula with its
 * `=`, or null when it cannot be one: a cell, column or sheet that was not imported, a range
 * whose cells are not side by side in the grid, a defined name the grid lacks, a table or array
 * constant, a function the grid lacks or works out differently, or `^` written where Excel and
 * the grid would group it differently (`-2^2`, `2^3^2`).
 */
export function fromExcelFormula(src: string, ctx: FromExcelContext): string | null {
  return translate(src, ctx, false);
}

/**
 * The definition of a defined name (`'Orders'!$C$2:$C$9`, `0.1`) as the grid's names take
 * it (`$C$1:$C$8`, without `=`), or null when it cannot be one: as for a cell's formula,
 * and also when an address in it is relative (Excel moves those with the cell that uses the
 * name; the grid's names always read the same cells).
 */
export function fromExcelName(src: string, ctx: FromExcelContext): string | null {
  return translate(src, ctx, true)?.slice(1) ?? null;
}

function translate(src: string, ctx: FromExcelContext, fixed: boolean): string | null {
  const text = unprefixed(src.trim().replace(/^=/, ''));
  if (!text || /[[\]{}@]/.test(outsideQuotes(text)) || ambiguousPower(text)) return null;
  try {
    let bad = false;
    const out = rewriteReferences(text, (ref) => {
      try {
        const loose = (a?: CellAddress) => !!a && (!a.absCol || (a.row >= 0 && !a.absRow));
        if (fixed && (loose(ref.from) || loose(ref.to))) fail();
        return move(ref.sheet, ref.from, ref.to, ctx);
      } catch {
        bad = true;
        return null;
      }
    });
    if (bad) return null;
    check(parseFormula(out), ctx);
    return `=${out}`;
  } catch {
    return null;
  }
}

/** A reference of the file at its place in the grid. */
function move(
  sheet: string | undefined,
  from: CellAddress,
  to: CellAddress | undefined,
  ctx: FromExcelContext,
) {
  const target = ctx.sheet(sheet) ?? fail();
  const { places } = target;
  const col = (c: number) => (c < places.cols.length ? places.cols[c] : -1);
  const last = places.rows.length - 1;
  const row = (r: number) => {
    if (r <= last) return places.rows[r];
    return last >= 0 && places.rows[last] >= 0 ? places.rows[last] + r - last : -1;
  };
  const part = (a: CellAddress): CellAddress => {
    const c = col(a.col);
    const r = a.row < 0 ? -1 : row(a.row);
    if (c < 0 || (a.row >= 0 && r < 0)) fail();
    return { ...a, col: c, row: r };
  };
  const named = target.name === undefined ? {} : { sheet: target.name };
  if (!to) {
    if (from.row < 0) fail();
    return { ...named, from: part(from) };
  }
  // a range keeps its shape only when its cells are side by side in the grid too
  const c0 = Math.min(from.col, to.col);
  const c1 = Math.max(from.col, to.col);
  if (c1 >= places.cols.length || places.colRun[c0] < c1 || col(c0) < 0) fail();
  if (from.row >= 0) {
    const r0 = Math.min(from.row, to.row);
    const r1 = Math.max(from.row, to.row);
    if (r0 <= last && places.rowRun[r0] < Math.min(r1, last)) fail();
    if (row(r0) < 0) fail();
  }
  return { ...named, from: part(from), to: part(to) };
}

/**
 * Names, functions the grid reads differently, field names that look like addresses. `vars`
 * are the LET names and LAMBDA parameters bound around the tree (upper case).
 */
function check(n: Node, ctx: FromExcelContext, vars: ReadonlySet<string> = new Set()): void {
  switch (n.t) {
    case 'ref':
      // a LET name or LAMBDA parameter (a column or field spelled the same would not win)
      if (!n.bracket && vars.has(n.name.toUpperCase())) return;
      // a defined name the grid has now, and no column or field spelled the same (it would win)
      if (n.bracket || !ctx.definedName?.(n.name) || ctx.isName(n.name)) fail();
      return;
    case 'logic':
      return fail();
    case 'cell':
      if (n.sheet === undefined && ctx.isName(n.name)) fail();
      return;
    case 'call': {
      if (vars.has(n.name)) {
        for (const a of n.args) check(a, ctx, vars);
        return;
      }
      if (!SAME.has(n.name) || !(n.name in BUILTIN_FUNCTIONS || n.name in LAZY_FUNCTIONS)) fail();
      if (!ctx.builtin(n.name)) fail();
      if (n.name !== 'LET' && n.name !== 'LAMBDA') {
        for (const a of n.args) check(a, ctx, vars);
        return;
      }
      // LET(name, value, …, result) and LAMBDA(param, …, body): each name seen by what follows
      const inner = new Set(vars);
      const last = n.args.length - 1;
      n.args.forEach((a, i) => {
        const isName = i < last && (n.name === 'LAMBDA' || i % 2 === 0);
        if (!isName) return check(a, ctx, inner);
        if (a.t !== 'ref' || a.bracket) fail();
        inner.add((a as { name: string }).name.toUpperCase());
      });
      return;
    }
    case 'apply':
      check(n.fn, ctx, vars);
      for (const a of n.args) check(a, ctx, vars);
      return;
    case 'un':
    case 'pct':
      return check(n.a, ctx, vars);
    case 'bin':
      check(n.a, ctx, vars);
      return check(n.b, ctx, vars);
    default:
      return;
  }
}

/** The text of a formula with quoted text and quoted sheet names blanked out. */
function outsideQuotes(src: string): string {
  return src.replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'/g, (m) => ' '.repeat(m.length));
}

/**
 * Drops the `_xlfn.` / `_xlws.` prefixes Excel gives newer functions and the `_xlpm.` of LET
 * names and LAMBDA parameters, outside quotes.
 */
function unprefixed(src: string): string {
  return src.replace(
    /("(?:[^"]|"")*"|'(?:[^']|'')*')|_xlfn\.(?:_xlws\.)?|_xlws\.|_xlpm\./gi,
    (m, q) => (q ? m : ''),
  );
}

type Tok = { k: 'atom' | 'op' | '(' | ')' | ','; v: string };

function lex(src: string): Tok[] {
  const out: Tok[] = [];
  const atom = /(?:'(?:[^']|'')*'!?|"(?:[^"]|"")*"|[\p{L}\p{N}_.$!#?])+/uy;
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === '(' || c === ')' || c === ',') {
      out.push({ k: c, v: c });
      i++;
      continue;
    }
    atom.lastIndex = i;
    const m = atom.exec(src);
    if (m && m[0].length) {
      out.push({ k: 'atom', v: m[0] });
      i += m[0].length;
      continue;
    }
    const two = src.slice(i, i + 2);
    const op = ['<=', '>=', '<>'].includes(two) ? two : c;
    out.push({ k: 'op', v: op });
    i += op.length;
  }
  return out;
}

/**
 * True when a `^` would be grouped differently: Excel works `^` out left to right and its
 * minus sign before the power (`-2^2` is 4), the grid right to left and after it.
 */
function ambiguousPower(src: string): boolean {
  if (!outsideQuotes(src).includes('^')) return false;
  const t = lex(src);
  const isOp = (i: number, ...ops: string[]) => t[i]?.k === 'op' && ops.includes(t[i].v);
  const close = (i: number) => {
    // index after the `)` that closes the `(` at i
    for (let depth = 0; i < t.length; i++) {
      if (t[i].k === '(') depth++;
      else if (t[i].k === ')' && --depth === 0) return i + 1;
    }
    return t.length;
  };
  const open = (i: number) => {
    // index of the `(` that the `)` at i closes
    for (let depth = 0; i >= 0; i--) {
      if (t[i].k === ')') depth++;
      else if (t[i].k === '(' && --depth === 0) return i;
    }
    return 0;
  };
  /** The index after the operand that starts at j (a range, a call, a bracket). */
  const after = (j: number) => {
    if (t[j]?.k === '(') return close(j);
    if (t[j]?.k !== 'atom') return j + 1;
    j++;
    if (t[j]?.k === '(') return close(j);
    while (isOp(j, ':') && t[j + 1]?.k === 'atom') j += 2;
    return j;
  };
  /** The index of the first token of the operand that ends at k. */
  const start = (k: number) => {
    if (t[k]?.k === ')') {
      const o = open(k);
      return t[o - 1]?.k === 'atom' ? o - 1 : o;
    }
    while (isOp(k - 1, ':') && t[k - 2]?.k === 'atom') k -= 2;
    return k;
  };
  for (let i = 0; i < t.length; i++) {
    if (!isOp(i, '^')) continue;
    let j = i + 1;
    while (isOp(j, '+', '-')) j++;
    j = after(j);
    while (isOp(j, '%')) j++;
    if (isOp(j, '^')) return true;
    let k = i - 1;
    while (isOp(k, '%')) k--;
    k = start(k);
    // a sign right before the operand, after an operator, a bracket, a comma or the start
    if (isOp(k - 1, '+', '-') && (k - 1 === 0 || t[k - 2].k !== 'atom') && t[k - 2]?.k !== ')')
      return true;
  }
  return false;
}
