/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  addDays,
  check,
  compare,
  DAY,
  dayOf,
  daysBetween,
  FormulaError,
  num,
  text,
  truthy,
} from './values';
import { FUNCTIONS, LAZY_FUNCTIONS, type LazyContext } from './functions';
import { parseAddress, type CellAddress } from './a1';

export { FormulaError, isErrorCode } from './values';
export type { FormulaErrorCode } from './values';

/**
 * Formulas: expressions over the fields of one row, such as `qty * price` or
 * `IF(status = "paid", total, 0)`, and over cells by address (`B3`, `SUM(C1:C10)`). They are
 * parsed by hand and evaluated on a tree, never with `eval` / `Function`, so a formula typed
 * by a user cannot run code.
 *
 * Syntax, lowest precedence first:
 * - `OR`, then `AND` (as words: `a > 1 AND b = "x"`)
 * - comparison `=` `==` `<>` `!=` `<` `>` `<=` `>=`
 * - text joining `&`
 * - `+` `-`, then `*` `/`, then `^` (right to left), then unary `-` `+`, then `%` after a value
 * - numbers (`1.5`, `2e3`), text in double quotes (`"a ""quoted"" word"`), `TRUE`, `FALSE`
 * - field names and dotted paths (`qty`, `customer.name`), `[Any column name]`
 * - cell addresses `B3`, `$B$3`, ranges `B1:C10`, whole columns `B:B`
 * - function calls, names in any case: `ROUND(total, 2)`
 */

export type FormulaFunction = (...args: any[]) => any;

export type Node =
  | { t: 'lit'; v: any }
  | { t: 'ref'; name: string; bracket: boolean }
  | { t: 'cell'; name: string; at: CellAddress }
  | { t: 'range'; from: CellAddress; to: CellAddress }
  | { t: 'call'; name: string; args: Node[] }
  | { t: 'un'; op: string; a: Node }
  | { t: 'pct'; a: Node }
  | { t: 'bin'; op: string; a: Node; b: Node }
  | { t: 'logic'; op: 'AND' | 'OR'; a: Node; b: Node };

interface Token {
  k: 'num' | 'str' | 'id' | 'br' | 'op' | 'end';
  v: string;
}

const OPS = [
  '<=',
  '>=',
  '<>',
  '!=',
  '==',
  '=',
  '<',
  '>',
  '&',
  '+',
  '-',
  '*',
  '/',
  '^',
  '%',
  ':',
  '(',
  ')',
  ',',
];
const IDENT = /[\p{L}_$][\p{L}\p{N}_$.]*/uy;
const NUMBER = /(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  const fail = () => {
    throw new FormulaError('#ERROR!');
  };
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    NUMBER.lastIndex = i;
    const num = /[\d.]/.test(c) ? NUMBER.exec(src) : null;
    if (num) {
      // `1:3` style row ranges are not supported; a number never runs into letters
      out.push({ k: 'num', v: num[0] });
      i += num[0].length;
      continue;
    }
    if (c === '"') {
      let s = '';
      i++;
      for (;;) {
        if (i >= src.length) fail();
        if (src[i] === '"') {
          if (src[i + 1] === '"') {
            s += '"';
            i += 2;
            continue;
          }
          i++;
          break;
        }
        s += src[i++];
      }
      out.push({ k: 'str', v: s });
      continue;
    }
    if (c === '[') {
      const end = src.indexOf(']', i);
      if (end < 0) fail();
      out.push({ k: 'br', v: src.slice(i + 1, end).trim() });
      i = end + 1;
      continue;
    }
    IDENT.lastIndex = i;
    const id = IDENT.exec(src);
    if (id) {
      out.push({ k: 'id', v: id[0] });
      i += id[0].length;
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (!op) fail();
    out.push({ k: 'op', v: op! });
    i += op!.length;
  }
  out.push({ k: 'end', v: '' });
  return out;
}

/** Parses a formula (without its leading `=`) into a tree. Throws `#ERROR!` on bad syntax. */
export function parseFormula(src: string): Node {
  const tokens = tokenize(src);
  let p = 0;
  const peek = () => tokens[p];
  const isOp = (...ops: string[]) => peek().k === 'op' && ops.includes(peek().v);
  const fail = (): never => {
    throw new FormulaError('#ERROR!');
  };
  const expect = (op: string) => {
    if (!isOp(op)) fail();
    p++;
  };

  // `a AND b`, `a OR b` as words (AND binds tighter), besides the AND() / OR() functions
  const isWord = (w: string) =>
    peek().k === 'id' &&
    peek().v.toUpperCase() === w &&
    !(tokens[p + 1]?.k === 'op' && tokens[p + 1].v === '(');
  const logicalOr = (): Node => {
    let a = logicalAnd();
    while (isWord('OR')) {
      p++;
      a = { t: 'logic', op: 'OR', a, b: logicalAnd() };
    }
    return a;
  };
  const logicalAnd = (): Node => {
    let a = comparison();
    while (isWord('AND')) {
      p++;
      a = { t: 'logic', op: 'AND', a, b: comparison() };
    }
    return a;
  };
  const comparison = (): Node => {
    let a = concat();
    while (isOp('=', '==', '<>', '!=', '<', '>', '<=', '>=')) {
      const op = tokens[p++].v;
      a = { t: 'bin', op, a, b: concat() };
    }
    return a;
  };
  const concat = (): Node => {
    let a = additive();
    while (isOp('&')) {
      p++;
      a = { t: 'bin', op: '&', a, b: additive() };
    }
    return a;
  };
  const additive = (): Node => {
    let a = multiplicative();
    while (isOp('+', '-')) {
      const op = tokens[p++].v;
      a = { t: 'bin', op, a, b: multiplicative() };
    }
    return a;
  };
  const multiplicative = (): Node => {
    let a = unary();
    while (isOp('*', '/')) {
      const op = tokens[p++].v;
      a = { t: 'bin', op, a, b: unary() };
    }
    return a;
  };
  const unary = (): Node => {
    if (isOp('-', '+')) {
      const op = tokens[p++].v;
      return { t: 'un', op, a: unary() };
    }
    return power();
  };
  const power = (): Node => {
    const a = percent();
    if (isOp('^')) {
      p++;
      return { t: 'bin', op: '^', a, b: unary() };
    }
    return a;
  };
  const percent = (): Node => {
    let a = primary();
    while (isOp('%')) {
      p++;
      a = { t: 'pct', a };
    }
    return a;
  };
  /** The end of a range after `:`: an address, or a column alone for `B:B`. */
  const rangeEnd = (from: CellAddress): Node => {
    p++; // ':'
    const tok = tokens[p++];
    const to = tok?.k === 'id' ? parseAddress(tok.v, from.row < 0) : null;
    if (!to || from.row < 0 !== to.row < 0) return fail();
    return { t: 'range', from, to };
  };
  const primary = (): Node => {
    const tok = tokens[p++];
    switch (tok.k) {
      case 'num':
        return { t: 'lit', v: Number(tok.v) };
      case 'str':
        return { t: 'lit', v: tok.v };
      case 'br':
        return { t: 'ref', name: tok.v, bracket: true };
      case 'id': {
        const upper = tok.v.toUpperCase();
        if (isOp('(')) {
          p++;
          const args: Node[] = [];
          if (!isOp(')')) {
            args.push(logicalOr());
            while (isOp(',')) {
              p++;
              args.push(logicalOr());
            }
          }
          expect(')');
          return { t: 'call', name: upper, args };
        }
        if (isOp(':')) {
          const from = parseAddress(tok.v, true);
          if (!from) return fail();
          return rangeEnd(from);
        }
        if (upper === 'TRUE' || upper === 'FALSE') return { t: 'lit', v: upper === 'TRUE' };
        const at = parseAddress(tok.v, false);
        if (at) return { t: 'cell', name: tok.v, at };
        return { t: 'ref', name: tok.v, bracket: false };
      }
      case 'op':
        if (tok.v === '(') {
          const e = logicalOr();
          expect(')');
          return e;
        }
        return fail();
      default:
        return fail();
    }
  };

  const tree = logicalOr();
  if (peek().k !== 'end') fail();
  return tree;
}

/** True when a tree reads cells by address (`B3`, `A1:C4`) anywhere. */
function readsCells(n: Node): boolean {
  switch (n.t) {
    case 'cell':
    case 'range':
      return true;
    case 'call':
      return n.args.some(readsCells);
    case 'un':
    case 'pct':
      return readsCells(n.a);
    case 'bin':
    case 'logic':
      return readsCells(n.a) || readsCells(n.b);
    default:
      return false;
  }
}

/** Functions every grid knows. Names are upper case; formulas may use any case. */
export const BUILTIN_FUNCTIONS: Record<string, FormulaFunction> = FUNCTIONS;

// ------------------------------------------------------------ engine

export interface FormulaScope {
  /** Value of a name in the formula (a field, or another column). */
  get(name: string, bracket: boolean): any;
  /**
   * Whether a name that looks like a cell address (`ab1`) is a column or field instead: then
   * it is read as one. Without it such names are always fields.
   */
  has?(name: string): boolean;
  /** Value of the cell at a 0-based sheet column and row. Without it addresses give `#REF!`. */
  cell?(col: number, row: number): any;
  /** Values of a range, rows of cells; `row: -1` means the whole column. */
  range?(from: CellAddress, to: CellAddress): any[][];
  /** The sheet cell the formula belongs to, 0-based, for `ROW()` / `COLUMN()`. */
  here?(): { row: number; col: number } | null;
}

const MAX_CACHED = 5000;

/** Parses (with a cache) and evaluates formulas. One per grid, for its functions. */
export class FormulaEngine {
  readonly functions = new Map<string, FormulaFunction>(Object.entries(BUILTIN_FUNCTIONS));
  private cache = new Map<string, Node | FormulaError>();
  /** Set once any formula read cells by address: views then redraw every row after a change. */
  usesCells = false;

  compile(src: string): Node {
    let tree = this.cache.get(src);
    if (!tree) {
      try {
        tree = parseFormula(src);
        if (!this.usesCells && readsCells(tree)) this.usesCells = true;
      } catch (e) {
        tree = e instanceof FormulaError ? e : new FormulaError('#ERROR!');
      }
      if (this.cache.size >= MAX_CACHED) this.cache.clear();
      this.cache.set(src, tree);
    }
    if (tree instanceof FormulaError) throw tree;
    return tree;
  }

  /** Checks a formula's syntax. Returns null when it parses, else the error code. */
  check(src: string): import('./values').FormulaErrorCode | null {
    try {
      this.compile(src);
      return null;
    } catch (e) {
      return e instanceof FormulaError ? e.code : '#ERROR!';
    }
  }

  /** The value of a formula, or its error code (`#VALUE!`, …) as text. */
  evaluate(src: string, scope: FormulaScope): any {
    try {
      let v = this.run(this.compile(src), scope);
      // a range in a cell shows its first value (no spilling into other cells)
      if (Array.isArray(v) && Array.isArray(v[0])) v = v[0][0] ?? null;
      if (v instanceof FormulaError) throw v;
      if (typeof v === 'number' && !Number.isFinite(v)) throw new FormulaError('#NUM!');
      return v;
    } catch (e) {
      if (e instanceof FormulaError) return e.code;
      return '#VALUE!'; // a custom function threw, or a chain of cells too deep
    }
  }

  private run(n: Node, scope: FormulaScope): any {
    switch (n.t) {
      case 'lit':
        return n.v;
      case 'ref':
        return scope.get(n.name, n.bracket);
      case 'cell':
        if (!scope.cell || scope.has?.(n.name)) return scope.get(n.name, false);
        return scope.cell(n.at.col, n.at.row);
      case 'range':
        if (!scope.range) throw new FormulaError('#REF!');
        return scope.range(n.from, n.to);
      case 'un': {
        const v = num(this.run(n.a, scope));
        return n.op === '-' ? -v : v;
      }
      case 'pct':
        return num(this.run(n.a, scope)) / 100;
      case 'logic': {
        const a = truthy(this.run(n.a, scope));
        if (n.op === 'AND' ? !a : a) return a;
        return truthy(this.run(n.b, scope));
      }
      case 'bin':
        return this.binary(n.op, this.run(n.a, scope), this.run(n.b, scope));
      case 'call':
        return this.call(n, scope);
    }
  }

  private binary(op: string, a: any, b: any): any {
    switch (op) {
      case '+':
      case '-': {
        // dates move by days; a date from a date gives days
        const da = a instanceof Date;
        const db = b instanceof Date;
        if (da && db && op === '-') return dateDiff(a, b);
        if (da !== db) {
          const d = (da ? a : b) as Date;
          const n = num(da ? b : a);
          if (op === '+') return addFraction(d, n);
          if (da) return addFraction(d, -n);
        }
        return op === '+' ? num(a) + num(b) : num(a) - num(b);
      }
      case '*':
        return num(a) * num(b);
      case '/': {
        const d = num(b);
        if (d === 0) throw new FormulaError('#DIV/0!');
        return num(a) / d;
      }
      case '^':
        return num(a) ** num(b);
      case '&':
        return text(a) + text(b);
      case '=':
      case '==':
        return compare(a, b) === 0;
      case '<>':
      case '!=':
        return compare(a, b) !== 0;
      case '<':
        return compare(a, b) < 0;
      case '>':
        return compare(a, b) > 0;
      case '<=':
        return compare(a, b) <= 0;
      case '>=':
        return compare(a, b) >= 0;
    }
    throw new FormulaError('#ERROR!');
  }

  private call(n: Extract<Node, { t: 'call' }>, scope: FormulaScope): any {
    const lazy = LAZY_FUNCTIONS[n.name];
    if (lazy) {
      const ctx: LazyContext = {
        count: n.args.length,
        arg: (i) => (i < n.args.length ? this.run(n.args[i], scope) : null),
        node: (i) => n.args[i],
        here: () => scope.here?.() ?? null,
      };
      return lazy(ctx);
    }
    const fn = this.functions.get(n.name);
    if (!fn) throw new FormulaError('#NAME?');
    const args = n.args.map((a) => this.run(a, scope));
    // a value standing for an error stops the call, except inside ranges (functions decide)
    for (const a of args) check(a);
    return fn(...args);
  }
}

/** Days from `b` to `a`: whole days for dates without a time (safe across clock changes). */
function dateDiff(a: Date, b: Date): number {
  const midnight = (d: Date) => d.getTime() === dayOf(d).getTime();
  return midnight(a) && midnight(b) ? daysBetween(b, a) : (a.getTime() - b.getTime()) / DAY;
}

/** A date moved by a number of days (fractions move the time too). */
function addFraction(d: Date, days: number): Date {
  const whole = Math.trunc(days);
  const moved = addDays(d, whole);
  return days === whole ? moved : new Date(moved.getTime() + (days - whole) * DAY);
}
