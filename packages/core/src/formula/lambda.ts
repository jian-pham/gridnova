/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Functions that bind names or read cells by a reference worked out at run time: `LET`,
 * `LAMBDA` and the functions that call one (`MAP`, `REDUCE`, `SCAN`, `BYROW`, `BYCOL`,
 * `MAKEARRAY`), `INDIRECT` and `OFFSET`. They get their arguments unevaluated, as the other
 * lazy functions (`IF`, `IFERROR`), through a `LazyContext` the engine fills in.
 */
import { check, fail, FormulaError, int, matrix, text, truthy, type Matrix } from './values';
import { MAX_COLUMNS, type CellAddress } from './a1';
import type { LazyContext } from './functions';
import type { FormulaReference, Node } from './formula';

/**
 * A function made with `LAMBDA`: its parameter names (upper case), its body and the names
 * bound where it was made (a `LET` around it), which it keeps.
 */
export class Lambda {
  constructor(
    readonly params: string[],
    readonly body: Node,
    readonly scope: unknown,
  ) {}
}

/** Most cells a function may make (`MAKEARRAY`), as `SEQUENCE` allows. */
const MAX_CELLS = 100_000;

/** The name a `LET` or `LAMBDA` binds: a plain name, not an address, field in brackets or text. */
function paramName(n: Node | undefined): string {
  if (n?.t !== 'ref' || n.bracket || !/^[\p{L}_][\p{L}\p{N}_.]*$/u.test(n.name)) fail('#VALUE!');
  const upper = (n as { name: string }).name.toUpperCase();
  if (upper === 'TRUE' || upper === 'FALSE') fail('#VALUE!');
  return upper;
}

/** The lambda in the last argument, which must take `arity` parameters. */
function lambdaArg(c: LazyContext, arity: number): Lambda {
  const fn = c.arg(c.count - 1);
  if (!(fn instanceof Lambda) || fn.params.length !== arity) fail('#VALUE!');
  return fn;
}

/** A value a lambda gave for one cell of a result: an array there is `#CALC!`, as in Excel. */
function single(v: any): any {
  if (!Array.isArray(v)) return v;
  const m = matrix(v);
  return m.length === 1 && m[0].length === 1 ? m[0][0] : new FormulaError('#CALC!');
}

/** Calls a lambda for one cell; its error stays in that cell. */
function cell(c: LazyContext, fn: Lambda, args: any[]): any {
  try {
    return single(c.invoke(fn, args));
  } catch (e) {
    if (e instanceof FormulaError) return e;
    throw e;
  }
}

/** Arrays of the same size, single values repeated; cells past a smaller array are `#N/A`. */
function sameSize(arrays: any[]): {
  rows: number;
  cols: number;
  at(i: number, r: number, c: number): any;
} {
  const ms = arrays.map((a) => matrix(a));
  const rows = Math.max(...ms.map((m) => m.length));
  const cols = Math.max(...ms.map((m) => m[0]?.length ?? 0));
  return {
    rows,
    cols,
    at: (i, r, c) => {
      const m = ms[i];
      const rr = m.length === 1 ? 0 : r;
      const cc = m[0].length === 1 ? 0 : c;
      return rr < m.length && cc < m[0].length ? m[rr][cc] : new FormulaError('#N/A');
    },
  };
}

/** `REDUCE` / `SCAN`'s start value (`[initial_value]`, blank when left out) and array. */
function folding(c: LazyContext): { start: any; values: any[] } {
  if (c.count !== 3) fail('#VALUE!');
  const start = c.arg(0) ?? 0;
  return { start, values: matrix(c.arg(1)).flat() };
}

// ------------------------------------------------------------ references worked out at run time

/** A reference in R1C1 style (`R2C3`, `R[-1]C`, `Sheet2!R1C1:R3C2`) as cells, or null. */
function r1c1(textRef: string, here: { row: number; col: number } | null): FormulaReference | null {
  const m = /^(?:(?:'((?:[^']|'')+)'|([^'!]+))!)?([^!]+)$/.exec(textRef.trim());
  if (!m) return null;
  const sheet = m[1] !== undefined ? m[1].replace(/''/g, "'") : m[2];
  const parts = m[3].split(':');
  if (parts.length > 2) return null;
  const at = (part: string): CellAddress | null => {
    const p = /^R(\[-?\d+\]|\d+)?C(\[-?\d+\]|\d+)?$/i.exec(part);
    if (!p) return null;
    const one = (s: string | undefined, base: number | undefined): number | null => {
      if (s === undefined || s.startsWith('[')) {
        if (base === undefined) return null;
        return base + (s ? Number(s.slice(1, -1)) : 0);
      }
      return Number(s) - 1;
    };
    const row = one(p[1], here?.row);
    const col = one(p[2], here?.col);
    if (row === null || col === null || row < 0 || col < 0 || col >= MAX_COLUMNS) return null;
    return { row, col, absRow: !p[1]?.startsWith('['), absCol: !p[2]?.startsWith('[') };
  };
  const from = at(parts[0]);
  const to = parts[1] === undefined ? undefined : at(parts[1]);
  if (!from || to === null) return null;
  const ref: FormulaReference = to ? { from, to } : { from };
  if (sheet !== undefined) ref.sheet = sheet;
  return ref;
}

/** The cells `INDIRECT` stands for: its text read as a reference, A1 or R1C1 style. */
export function indirectReference(c: LazyContext): FormulaReference {
  if (c.count < 1 || c.count > 2) fail('#VALUE!');
  const src = text(check(c.arg(0)));
  const style = c.count < 2 ? undefined : c.arg(1);
  const a1 = style === undefined || style === null || truthy(style);
  const ref = a1 ? c.parseReference(src) : r1c1(src, c.here());
  return ref ?? fail('#REF!');
}

/** The cells `OFFSET` stands for: a reference moved and resized. */
export function offsetReference(c: LazyContext): FormulaReference {
  if (c.count < 3 || c.count > 5) fail('#VALUE!');
  const base = c.reference(0) ?? fail('#VALUE!');
  const whole = base.from.row < 0;
  const to = base.to ?? base.from;
  const r0 = Math.min(base.from.row, to.row);
  const c0 = Math.min(base.from.col, to.col);
  const baseRows = whole ? 0 : Math.abs(to.row - base.from.row) + 1;
  const baseCols = Math.abs(to.col - base.from.col) + 1;
  const dr = int(c.arg(1));
  const dc = int(c.arg(2));
  const height = c.count > 3 ? c.arg(3) : undefined;
  const widthArg = c.count > 4 ? c.arg(4) : undefined;
  const sized = height !== undefined && height !== null;
  const h = sized ? int(height) : baseRows;
  const w = widthArg !== undefined && widthArg !== null ? int(widthArg) : baseCols;
  if (w === 0 || (h === 0 && !(whole && !sized))) fail('#REF!');
  // a negative height or width runs up or left from the moved corner, as Excel 365 does
  const col = w > 0 ? c0 + dc : c0 + dc + w + 1;
  const cols = Math.abs(w);
  if (col < 0 || col + cols > MAX_COLUMNS) fail('#REF!');
  const part = (row: number, column: number): CellAddress => ({
    row,
    col: column,
    absRow: false,
    absCol: false,
  });
  if (whole && !sized) {
    // a whole column moves sideways only
    if (dr !== 0) fail('#REF!');
    return { sheet: base.sheet, from: part(-1, col), to: part(-1, col + cols - 1) };
  }
  const top = whole ? dr : h > 0 ? r0 + dr : r0 + dr + h + 1;
  const rows = Math.abs(h);
  if (top < 0) fail('#REF!');
  const from = part(top, col);
  const ref: FormulaReference =
    rows === 1 && cols === 1 ? { from } : { from, to: part(top + rows - 1, col + cols - 1) };
  if (base.sheet !== undefined) ref.sheet = base.sheet;
  return ref;
}

/** The functions above that stand for cells: `OFFSET(INDIRECT("B2"), 1, 0)` reads C… */
export const REFERENCE_FUNCTIONS: Record<string, (c: LazyContext) => FormulaReference> = {
  INDIRECT: indirectReference,
  OFFSET: offsetReference,
};

// ------------------------------------------------------------ the functions

export const LAMBDA_FUNCTIONS: Record<string, (c: LazyContext) => any> = {
  LET: (c) => {
    if (c.count < 3 || c.count % 2 === 0) fail('#VALUE!');
    const names = new Map<string, any>();
    return c.withNames(names, () => {
      for (let i = 0; i + 1 < c.count; i += 2) {
        const name = paramName(c.node(i));
        if (names.has(name)) fail('#VALUE!');
        names.set(name, c.value(i + 1));
      }
      return c.arg(c.count - 1);
    });
  },
  LAMBDA: (c) => {
    if (c.count < 1) fail('#VALUE!');
    const params: string[] = [];
    for (let i = 0; i < c.count - 1; i++) {
      const p = paramName(c.node(i));
      if (params.includes(p)) fail('#VALUE!');
      params.push(p);
    }
    return c.closure(params, c.node(c.count - 1)!);
  },
  MAP: (c) => {
    if (c.count < 2) fail('#VALUE!');
    const arrays = Array.from({ length: c.count - 1 }, (_, i) => c.arg(i));
    const fn = lambdaArg(c, arrays.length);
    const s = sameSize(arrays);
    if (s.rows * s.cols > MAX_CELLS) fail('#NUM!');
    return Array.from({ length: s.rows }, (_, r) =>
      Array.from({ length: s.cols }, (_, col) =>
        cell(
          c,
          fn,
          arrays.map((_, i) => s.at(i, r, col)),
        ),
      ),
    );
  },
  REDUCE: (c) => {
    const { start, values } = folding(c);
    const fn = lambdaArg(c, 2);
    let acc = start;
    for (const v of values) acc = c.invoke(fn, [acc, v]);
    return acc;
  },
  SCAN: (c) => {
    const { start } = folding(c);
    const m = matrix(c.arg(1));
    const fn = lambdaArg(c, 2);
    let acc = start;
    return m.map((row) =>
      row.map((v) => {
        acc = cell(c, fn, [acc, v]);
        return acc;
      }),
    );
  },
  BYROW: (c) => {
    if (c.count !== 2) fail('#VALUE!');
    const m = matrix(c.arg(0));
    const fn = lambdaArg(c, 1);
    return m.map((row) => [cell(c, fn, [[row]])]);
  },
  BYCOL: (c) => {
    if (c.count !== 2) fail('#VALUE!');
    const m = matrix(c.arg(0));
    const fn = lambdaArg(c, 1);
    return [(m[0] ?? []).map((_, col) => cell(c, fn, [m.map((row) => [row[col]])]))];
  },
  MAKEARRAY: (c) => {
    if (c.count !== 3) fail('#VALUE!');
    const rows = int(c.arg(0));
    const cols = int(c.arg(1));
    if (rows < 1 || cols < 1) fail('#VALUE!');
    if (rows * cols > MAX_CELLS) fail('#NUM!');
    const fn = lambdaArg(c, 2);
    const out: Matrix = [];
    for (let r = 1; r <= rows; r++) {
      const line: any[] = [];
      for (let col = 1; col <= cols; col++) line.push(cell(c, fn, [r, col]));
      out.push(line);
    }
    return out;
  },
  INDIRECT: (c) => c.read(indirectReference(c)),
  OFFSET: (c) => c.read(offsetReference(c)),
};
