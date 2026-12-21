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
  withSerialDates,
} from './values';
import { FUNCTIONS, LAZY_FUNCTIONS } from './library';
import type { LazyContext } from './functions';
import { Lambda, LAMBDA_FUNCTIONS, REFERENCE_FUNCTIONS } from './lambda';
import { columnLetter, MAX_COLUMNS, parseAddress, type CellAddress } from './a1';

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
 * - cells of another sheet of a workbook: `Sheet2!B3`, `'Q1 sales'!A1:C4`
 * - named ranges and constants (`defineName`): `SUM(Prices)`, `total * TaxRate`
 * - function calls, names in any case: `ROUND(total, 2)`; an argument may be left out
 *   (`TAKE(A1:C9,,2)`); a call of what a call gives: `LAMBDA(x, x * 2)(5)`
 * - array constants: `{1,2;3,4}` (rows split by `;`)
 *
 * Arithmetic and comparisons on ranges work cell by cell (`B1:B3 * C1:C3`), as in Excel's
 * dynamic arrays; a result with more than one cell spills into the cells below and to the right.
 */

/**
 * A function formulas can call (`registerFunction`). It gets cell values, ranges as rows of
 * values. Its parameters may name the types it expects (`(v: number) => v * 2`): written as a
 * method, the type accepts them, as the engine cannot check what a formula passes.
 */
export type FormulaFunction = { fn(...args: unknown[]): unknown }['fn'];

export type Node =
  /** A value; rows of values for an array constant `{1,2;3,4}`, undefined for a left-out argument. */
  | { t: 'lit'; v: unknown }
  | { t: 'ref'; name: string; bracket: boolean }
  | { t: 'cell'; name: string; at: CellAddress; sheet?: string }
  | { t: 'range'; from: CellAddress; to: CellAddress; sheet?: string }
  | { t: 'call'; name: string; args: Node[] }
  /** A call of the function a tree gives: `LAMBDA(x, x * 2)(5)`. */
  | { t: 'apply'; fn: Node; args: Node[] }
  | { t: 'un'; op: string; a: Node }
  | { t: 'pct'; a: Node }
  | { t: 'bin'; op: string; a: Node; b: Node }
  | { t: 'logic'; op: 'AND' | 'OR'; a: Node; b: Node }
  /** `#REF!` written where a reference was deleted or moved off the sheet. */
  | { t: 'err'; code: '#REF!' };

interface Token {
  /** `sheet` is a sheet name with its `!` (`Sheet2!`, `'Q1 sales'!`), before an address. */
  k: 'num' | 'str' | 'id' | 'br' | 'op' | 'sheet' | 'err' | 'end';
  v: string;
  /** Where the token starts and ends in the source, for `rewriteReferences`. */
  s: number;
  e: number;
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
  // array constants: {1,2;3,4}
  '{',
  '}',
  ';',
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
      out.push({ k: 'num', v: num[0], s: i, e: i + num[0].length });
      i += num[0].length;
      continue;
    }
    if (c === '"') {
      let s = '';
      const from = i;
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
      out.push({ k: 'str', v: s, s: from, e: i });
      continue;
    }
    if (c === "'") {
      // a quoted sheet name: 'Q1 sales'!A1, with '' for a quote inside
      let name = '';
      const from = i;
      i++;
      for (;;) {
        if (i >= src.length) fail();
        if (src[i] === "'") {
          if (src[i + 1] === "'") {
            name += "'";
            i += 2;
            continue;
          }
          i++;
          break;
        }
        name += src[i++];
      }
      if (src[i] !== '!' || !name) fail();
      i++;
      out.push({ k: 'sheet', v: name, s: from, e: i });
      continue;
    }
    if (c === '#' && src.startsWith('#REF!', i)) {
      // a reference that no longer exists (a deleted column, a fill off the sheet)
      out.push({ k: 'err', v: '#REF!', s: i, e: i + 5 });
      i += 5;
      continue;
    }
    if (c === '[') {
      const end = src.indexOf(']', i);
      if (end < 0) fail();
      out.push({ k: 'br', v: src.slice(i + 1, end).trim(), s: i, e: end + 1 });
      i = end + 1;
      continue;
    }
    IDENT.lastIndex = i;
    const id = IDENT.exec(src);
    if (id) {
      const end = i + id[0].length;
      if (src[end] === '!' && src[end + 1] !== '=') {
        out.push({ k: 'sheet', v: id[0], s: i, e: end + 1 });
        i = end + 1;
        continue;
      }
      out.push({ k: 'id', v: id[0], s: i, e: end });
      i = end;
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (!op) fail();
    out.push({ k: 'op', v: op!, s: i, e: i + op!.length });
    i += op!.length;
  }
  out.push({ k: 'end', v: '', s: src.length, e: src.length });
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
  const rangeEnd = (from: CellAddress, sheet?: string): Node => {
    p++; // ':'
    // `Sheet2!A1:Sheet2!B4` names the sheet twice; it must be the same one
    if (peek().k === 'sheet') {
      if (sheet === undefined || tokens[p].v.toLowerCase() !== sheet.toLowerCase()) fail();
      p++;
    }
    const tok = tokens[p++];
    const to = tok?.k === 'id' ? parseAddress(tok.v, from.row < 0) : null;
    if (!to || from.row < 0 !== to.row < 0) return fail();
    return sheet === undefined ? { t: 'range', from, to } : { t: 'range', from, to, sheet };
  };
  /** `(a, b, …)` after a function name; an argument may be left out, as in `TAKE(A1:C9,,2)`. */
  const argumentList = (): Node[] => {
    expect('(');
    const args: Node[] = [];
    const one = (): Node => (isOp(',', ')') ? { t: 'lit', v: undefined } : logicalOr());
    if (!isOp(')')) {
      args.push(one());
      while (isOp(',')) {
        p++;
        args.push(one());
      }
    }
    expect(')');
    return args;
  };
  /** `{1,2;3,4}`: rows split by `;`, values by `,`; numbers, text, TRUE / FALSE only. */
  const arrayConstant = (): Node => {
    const rows: unknown[][] = [[]];
    for (;;) {
      const tok = tokens[p++];
      let v: unknown;
      if (tok.k === 'op' && (tok.v === '-' || tok.v === '+') && peek().k === 'num') {
        v = Number(tokens[p++].v) * (tok.v === '-' ? -1 : 1);
      } else if (tok.k === 'num') v = Number(tok.v);
      else if (tok.k === 'str') v = tok.v;
      else if (tok.k === 'id' && /^(TRUE|FALSE)$/i.test(tok.v)) v = tok.v.toUpperCase() === 'TRUE';
      else return fail();
      rows[rows.length - 1].push(v);
      if (isOp(',')) p++;
      else if (isOp(';')) {
        p++;
        rows.push([]);
      } else break;
    }
    expect('}');
    if (rows.some((r) => r.length !== rows[0].length)) fail();
    return { t: 'lit', v: rows };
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
      case 'err':
        return { t: 'err', code: '#REF!' };
      case 'sheet': {
        const at = tokens[p++];
        if (at?.k !== 'id') return fail();
        const range = isOp(':');
        const from = parseAddress(at.v, range);
        if (!from) return fail();
        if (range) return rangeEnd(from, tok.v);
        if (from.row < 0) return fail();
        return { t: 'cell', name: at.v, at: from, sheet: tok.v };
      }
      case 'id': {
        const upper = tok.v.toUpperCase();
        if (isOp('(')) {
          let call: Node = { t: 'call', name: upper, args: argumentList() };
          // a call of what a call gives: LAMBDA(x, x + 1)(5)
          while (isOp('(')) call = { t: 'apply', fn: call, args: argumentList() };
          return call;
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
        if (tok.v === '{') return arrayConstant();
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
      // INDIRECT and OFFSET read cells known only when they run
      return n.name === 'INDIRECT' || n.name === 'OFFSET' || n.args.some(readsCells);
    case 'apply':
      return readsCells(n.fn) || n.args.some(readsCells);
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

/** Functions whose result is a range of values: their result spills over the cells around. */
export const ARRAY_FUNCTIONS = new Set([
  'TRANSPOSE',
  'UNIQUE',
  'SORT',
  'FILTER',
  'SEQUENCE',
  // round 7
  'TAKE',
  'DROP',
  'CHOOSEROWS',
  'CHOOSECOLS',
  'VSTACK',
  'HSTACK',
  'TOCOL',
  'TOROW',
  'WRAPROWS',
  'WRAPCOLS',
  'TEXTSPLIT',
  'MAP',
  'SCAN',
  'BYROW',
  'BYCOL',
  'MAKEARRAY',
  'INDIRECT',
  'OFFSET',
]);

/** Functions whose result is whatever their arguments or lambda give: maybe a range. */
const PASSING_FUNCTIONS = new Set(['LET', 'LAMBDA', 'REDUCE']);

/** True when a tree may give more than one value (a range, an array function): it may spill. */
function mayGiveArray(n: Node, known: (name: string) => boolean): boolean {
  switch (n.t) {
    case 'lit':
      return Array.isArray(n.v);
    case 'range':
      return true;
    case 'apply':
      return true;
    case 'call':
      if (ARRAY_FUNCTIONS.has(n.name)) return true;
      if (PASSING_FUNCTIONS.has(n.name)) return n.args.some((a) => mayGiveArray(a, known));
      // a name holding a LAMBDA, called as a function
      return !known(n.name);
    case 'un':
    case 'pct':
      return mayGiveArray(n.a, known);
    case 'bin':
      return mayGiveArray(n.a, known) || mayGiveArray(n.b, known);
    default:
      return false;
  }
}

/** Functions every grid knows. Names are upper case; formulas may use any case. */
export const BUILTIN_FUNCTIONS: Record<string, FormulaFunction> = FUNCTIONS;

// ------------------------------------------------------------ engine

export interface FormulaScope {
  /** Value of a name in the formula (a field, or another column). */
  get(name: string, bracket: boolean): unknown;
  /**
   * Whether a name that looks like a cell address (`ab1`) is a column or field instead: then
   * it is read as one. Without it such names are always fields.
   */
  has?(name: string): boolean;
  /**
   * Whether a name is a column or a field of the row: then it wins over a named range of the
   * same spelling. Without it named ranges always win.
   */
  defines?(name: string): boolean;
  /**
   * Value of the cell at a 0-based sheet column and row; `sheet` names another sheet of the
   * workbook. Without it addresses give `#REF!`.
   */
  cell?(col: number, row: number, sheet?: string): unknown;
  /** Values of a range, rows of cells; `row: -1` means the whole column. */
  range?(from: CellAddress, to: CellAddress, sheet?: string): unknown[][];
  /** The sheet cell the formula belongs to, 0-based, for `ROW()` / `COLUMN()`. */
  here?(): { row: number; col: number } | null;
}

const MAX_CACHED = 5000;

/** A name `defineName` accepts: letters, digits, `_` and `.`, not a cell address or TRUE / FALSE. */
export function isValidName(name: string): boolean {
  if (!/^[\p{L}_][\p{L}\p{N}_.]*$/u.test(name)) return false;
  const upper = name.toUpperCase();
  if (upper === 'TRUE' || upper === 'FALSE' || upper === 'AND' || upper === 'OR') return false;
  // `A1`, `XFD3` and plain column letters followed by digits are cells, not names
  return !parseAddress(name, false);
}

const isMatrix = (v: unknown): v is unknown[][] => Array.isArray(v) && Array.isArray(v[0]);

/** Parses (with a cache) and evaluates formulas. One per grid, for its functions. */
export class FormulaEngine {
  readonly functions = new Map<string, FormulaFunction>(Object.entries(BUILTIN_FUNCTIONS));
  private cache = new Map<string, Node | FormulaError>();
  /**
   * Set once any formula read cells by address, or may give a range that spills: views then
   * redraw every row after a change, and results are kept per data version.
   */
  usesCells = false;
  /** Formulas read dates as Excel serial numbers (`dateSerials`). */
  serialDates = false;
  /** Named ranges and constants of this grid: upper-case name → formula without `=`. */
  readonly names = new Map<string, string>();
  /** Names shared by every sheet of a workbook; the grid's own names win. */
  sharedNames?: () => ReadonlyMap<string, string> | undefined;
  /** Names being worked out right now, to catch a name that uses itself. */
  private activeNames = new Set<string>();
  /** Names bound by the `LET` / `LAMBDA` being worked out, innermost first. */
  private bound: Bound | null = null;

  /** Whether a function name is one the grid has (else it may be a name holding a LAMBDA). */
  private readonly known = (name: string): boolean =>
    name in LAZY_FUNCTIONS || this.functions.has(name);

  compile(src: string): Node {
    let tree = this.cache.get(src);
    if (!tree) {
      try {
        tree = parseFormula(src);
        if (!this.usesCells && (readsCells(tree) || mayGiveArray(tree, this.known)))
          this.usesCells = true;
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

  /** The formula a name stands for (without `=`), the grid's own before the workbook's. */
  nameFormula(name: string): string | undefined {
    const upper = name.toUpperCase();
    return this.names.get(upper) ?? this.sharedNames?.()?.get(upper);
  }

  /**
   * The value of a formula, or its error code (`#VALUE!`, …) as text. With `keepArray` a
   * result of more than one cell comes back as rows of values (errors as their codes), for
   * spilling; otherwise such a result gives its first value.
   */
  evaluate(src: string, scope: FormulaScope, keepArray = false): unknown {
    // another cell worked out while a LET runs does not see its names
    const outer = this.bound;
    this.bound = null;
    return withSerialDates(this.serialDates, () => {
      try {
        let v = this.run(this.compile(src), scope);
        if (isMatrix(v)) {
          if (keepArray && (v.length > 1 || v[0].length > 1)) return v.map((r) => r.map(settle));
          v = v[0][0] ?? null;
        }
        return settle(v);
      } catch (e) {
        if (e instanceof FormulaError) return e.code;
        return '#VALUE!'; // a custom function threw, or a chain of cells too deep
      } finally {
        this.bound = outer;
      }
    });
  }

  private run(n: Node, scope: FormulaScope): unknown {
    switch (n.t) {
      case 'lit':
        return Array.isArray(n.v) ? n.v.map((r: unknown[]) => [...r]) : n.v;
      case 'err':
        throw new FormulaError(n.code);
      case 'ref':
        if (this.bound && !n.bracket) {
          const v = lookup(this.bound, n.name.toUpperCase());
          if (v !== UNBOUND) return v;
        }
        if (!n.bracket && !scope.defines?.(n.name)) {
          const formula = this.nameFormula(n.name);
          if (formula !== undefined) return this.runName(n.name.toUpperCase(), formula, scope);
        }
        return scope.get(n.name, n.bracket);
      case 'cell':
        if (n.sheet === undefined && (!scope.cell || scope.has?.(n.name)))
          return scope.get(n.name, false);
        if (!scope.cell) throw new FormulaError('#REF!');
        return n.sheet === undefined
          ? scope.cell(n.at.col, n.at.row)
          : scope.cell(n.at.col, n.at.row, n.sheet);
      case 'range':
        if (!scope.range) throw new FormulaError('#REF!');
        return n.sheet === undefined
          ? scope.range(n.from, n.to)
          : scope.range(n.from, n.to, n.sheet);
      case 'un':
        return lift1(this.run(n.a, scope), (x) => {
          const v = num(x);
          return n.op === '-' ? -v : v;
        });
      case 'pct':
        return lift1(this.run(n.a, scope), (x) => num(x) / 100);
      case 'logic': {
        const a = truthy(this.run(n.a, scope));
        if (n.op === 'AND' ? !a : a) return a;
        return truthy(this.run(n.b, scope));
      }
      case 'bin':
        return lift2(this.run(n.a, scope), this.run(n.b, scope), (a, b) => this.binary(n.op, a, b));
      case 'call':
        return this.call(n, scope);
      case 'apply':
        return this.invoke(
          this.run(n.fn, scope),
          n.args.map((a) => this.value(a, scope)),
          scope,
        );
    }
  }

  /** Works out a tree, an error kept as a `FormulaError` value (an argument of a LAMBDA). */
  private value(n: Node, scope: FormulaScope): unknown {
    try {
      return this.run(n, scope);
    } catch (e) {
      if (e instanceof FormulaError) return e;
      throw e;
    }
  }

  /** Calls a LAMBDA: its body with its parameters bound, inside the names it was made in. */
  private invoke(fn: unknown, args: unknown[], scope: FormulaScope): unknown {
    if (!(fn instanceof Lambda) || fn.params.length !== args.length)
      throw new FormulaError('#VALUE!');
    const names = new Map<string, unknown>();
    fn.params.forEach((p, i) => names.set(p, args[i]));
    const outer = this.bound;
    this.bound = { names, parent: fn.scope as Bound | null };
    try {
      return this.run(fn.body, scope);
    } finally {
      this.bound = outer;
    }
  }

  /**
   * The cells a tree stands for (an address, a range, a name holding one, `INDIRECT`,
   * `OFFSET`), or null when it is a value. `text` reads addresses as addresses even where a
   * field is spelled the same (the text of `INDIRECT`).
   */
  private reference(n: Node, scope: FormulaScope, text = false): FormulaReference | null {
    switch (n.t) {
      case 'cell':
        if (!text && n.sheet === undefined && scope.has?.(n.name)) return null;
        return n.sheet === undefined ? { from: n.at } : { sheet: n.sheet, from: n.at };
      case 'range':
        return n.sheet === undefined
          ? { from: n.from, to: n.to }
          : { sheet: n.sheet, from: n.from, to: n.to };
      case 'ref': {
        if (n.bracket || (this.bound && lookup(this.bound, n.name.toUpperCase()) !== UNBOUND))
          return null;
        if (!text && scope.defines?.(n.name)) return null;
        const formula = this.nameFormula(n.name);
        if (formula === undefined) return null;
        const key = n.name.toUpperCase();
        if (this.activeNames.has(key)) throw new FormulaError('#CYCLE!');
        this.activeNames.add(key);
        const outer = this.bound;
        this.bound = null;
        try {
          return this.reference(this.compile(formula), scope);
        } finally {
          this.bound = outer;
          this.activeNames.delete(key);
        }
      }
      case 'call': {
        if (!(n.name in REFERENCE_FUNCTIONS) || this.functions.has(n.name)) return null;
        return REFERENCE_FUNCTIONS[n.name](this.context(n, scope));
      }
      default:
        return null;
    }
  }

  /** The value of the cells of a reference. */
  private read(ref: FormulaReference, scope: FormulaScope): unknown {
    if (!ref.to) {
      if (!scope.cell) throw new FormulaError('#REF!');
      return ref.sheet === undefined
        ? scope.cell(ref.from.col, ref.from.row)
        : scope.cell(ref.from.col, ref.from.row, ref.sheet);
    }
    if (!scope.range) throw new FormulaError('#REF!');
    return ref.sheet === undefined
      ? scope.range(ref.from, ref.to)
      : scope.range(ref.from, ref.to, ref.sheet);
  }

  /** What a function that works out its own arguments (`IF`, `LET`, `OFFSET`…) gets. */
  private context(n: Extract<Node, { t: 'call' }>, scope: FormulaScope): LazyContext {
    return {
      count: n.args.length,
      arg: (i) => (i < n.args.length ? this.run(n.args[i], scope) : null),
      value: (i) => (i < n.args.length ? this.value(n.args[i], scope) : null),
      node: (i) => n.args[i],
      here: () => scope.here?.() ?? null,
      withNames: (names, fn) => {
        const outer = this.bound;
        this.bound = { names, parent: outer };
        try {
          return fn();
        } finally {
          this.bound = outer;
        }
      },
      closure: (params, body) => new Lambda(params, body, this.bound),
      invoke: (fn, args) => this.invoke(fn, args, scope),
      reference: (i) => (i < n.args.length ? this.reference(n.args[i], scope) : null),
      parseReference: (src) => {
        let tree: Node;
        try {
          tree = parseFormula(src.trim());
        } catch {
          return null;
        }
        return tree.t === 'cell' || tree.t === 'range' || tree.t === 'ref'
          ? this.reference(tree, scope, true)
          : null;
      },
      read: (ref) => this.read(ref, scope),
    };
  }

  /** Works out a named range or constant where it is used. */
  private runName(key: string, formula: string, scope: FormulaScope): unknown {
    if (this.activeNames.has(key)) throw new FormulaError('#CYCLE!');
    this.activeNames.add(key);
    try {
      return this.run(this.compile(formula), scope);
    } finally {
      this.activeNames.delete(key);
    }
  }

  private binary(op: string, a: unknown, b: unknown): unknown {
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

  private call(n: Extract<Node, { t: 'call' }>, scope: FormulaScope): unknown {
    // a LAMBDA bound by LET, called by its name
    if (this.bound) {
      const v = lookup(this.bound, n.name);
      if (v instanceof Lambda)
        return this.invoke(
          v,
          n.args.map((a) => this.value(a, scope)),
          scope,
        );
    }
    const lazy = LAZY_FUNCTIONS[n.name];
    // a function an app registered before LET, OFFSET… were built in keeps working
    if (lazy && !(n.name in LAMBDA_FUNCTIONS && this.functions.has(n.name)))
      return lazy(this.context(n, scope));
    const fn = this.functions.get(n.name);
    if (!fn) {
      // a name holding a LAMBDA, called as a function: =Tax(B2)
      const formula = this.nameFormula(n.name);
      if (formula === undefined) throw new FormulaError('#NAME?');
      const outer = this.bound;
      this.bound = null;
      let lambda: unknown;
      try {
        lambda = this.runName(n.name, formula, scope);
      } finally {
        this.bound = outer;
      }
      if (!(lambda instanceof Lambda)) throw new FormulaError('#NAME?');
      return this.invoke(
        lambda,
        n.args.map((a) => this.value(a, scope)),
        scope,
      );
    }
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

/** Names bound by a `LET` or a `LAMBDA` call, inside the ones around it. */
interface Bound {
  names: Map<string, unknown>;
  parent: Bound | null;
}

const UNBOUND = Symbol('unbound');

/** The value bound to an upper-case name, innermost first, or `UNBOUND`. */
function lookup(b: Bound | null, name: string): unknown {
  for (; b; b = b.parent) if (b.names.has(name)) return b.names.get(name);
  return UNBOUND;
}

/**
 * A result as a cell shows it: errors as their code, a number too large as `#NUM!`, a
 * LAMBDA that was not called as `#CALC!` (as in Excel).
 */
function settle(v: unknown): unknown {
  if (v instanceof FormulaError) return v.code;
  if (v instanceof Lambda) return '#CALC!';
  if (typeof v === 'number' && !Number.isFinite(v)) return '#NUM!';
  return v;
}

/** `f` on a value, or on each value of a range (an error stays in its cell). */
function lift1(a: unknown, f: (x: unknown) => unknown): unknown {
  if (!isMatrix(a)) return f(a);
  return a.map((row) => row.map((x) => attempt(() => f(x))));
}

/**
 * `f` on two values, or cell by cell on ranges, as Excel's arrays do: a single value, row or
 * column is repeated to the other's size; cells past the smaller range give `#N/A`.
 */
function lift2(a: unknown, b: unknown, f: (x: unknown, y: unknown) => unknown): unknown {
  const ma = isMatrix(a);
  const mb = isMatrix(b);
  if (!ma && !mb) return f(a, b);
  const A: unknown[][] = ma ? a : [[a]];
  const B: unknown[][] = mb ? b : [[b]];
  const rows = Math.max(A.length, B.length);
  const cols = Math.max(A[0].length, B[0].length);
  const at = (m: unknown[][], r: number, c: number): unknown => {
    const rr = m.length === 1 ? 0 : r;
    const cc = m[0].length === 1 ? 0 : c;
    return rr < m.length && cc < m[0].length ? m[rr][cc] : NOT_AVAILABLE;
  };
  const out: unknown[][] = [];
  for (let r = 0; r < rows; r++) {
    const line: unknown[] = [];
    for (let c = 0; c < cols; c++) {
      const x = at(A, r, c);
      const y = at(B, r, c);
      line.push(
        x === NOT_AVAILABLE || y === NOT_AVAILABLE
          ? new FormulaError('#N/A')
          : attempt(() => f(x, y)),
      );
    }
    out.push(line);
  }
  return out;
}

const NOT_AVAILABLE = Symbol('n/a');

/** The value `f` gives, or the error it throws as a value (for one cell of a range). */
function attempt(f: () => unknown): unknown {
  try {
    return f();
  } catch (e) {
    if (e instanceof FormulaError) return e;
    throw e;
  }
}

// ------------------------------------------------------------ rewriting references

/** A reference found in a formula by `rewriteReferences`. */
export interface FormulaReference {
  /** The sheet named before `!`, if any. */
  sheet?: string;
  from: CellAddress;
  /** The end of a range; absent for a single cell. */
  to?: CellAddress;
}

/**
 * Rewrites the cell references of a formula (without its `=`): `fn` gets each reference and
 * returns it changed, `null` to leave it alone, or `'#REF!'` when it no longer exists. Text in
 * quotes, names and functions are kept as written. A formula that does not parse comes back
 * unchanged. `isName` tells names that look like addresses (a column `ab1`) apart.
 */
export function rewriteReferences(
  src: string,
  fn: (ref: FormulaReference) => FormulaReference | '#REF!' | null,
  isName?: (name: string) => boolean,
): string {
  let tokens: Token[];
  try {
    tokens = tokenize(src);
  } catch {
    return src;
  }
  let out = '';
  let last = 0;
  for (let i = 0; i < tokens.length; i++) {
    const start = tokens[i];
    let sheet: string | undefined;
    let j = i;
    if (start.k === 'sheet') {
      sheet = start.v;
      j++;
    }
    const first = tokens[j];
    if (first?.k !== 'id') continue;
    const next = tokens[j + 1];
    if (next?.k === 'op' && next.v === '(') continue; // a function
    const isRange = next?.k === 'op' && next.v === ':';
    if (sheet === undefined && !isRange && isName?.(first.v)) continue;
    const from = parseAddress(first.v, isRange);
    if (!from) continue;
    let to: CellAddress | undefined;
    let end = j;
    if (isRange) {
      let k = j + 2;
      if (tokens[k]?.k === 'sheet') k++;
      const tok = tokens[k];
      const parsed = tok?.k === 'id' ? parseAddress(tok.v, from.row < 0) : null;
      if (!parsed || parsed.row < 0 !== from.row < 0) continue;
      to = parsed;
      end = k;
    } else if (from.row < 0) continue;
    const changed = fn(to ? { sheet, from, to } : { sheet, from });
    if (changed !== null) {
      out += src.slice(last, start.s) + (changed === '#REF!' ? '#REF!' : formatReference(changed));
      last = tokens[end].e;
    }
    i = end;
  }
  return last ? out + src.slice(last) : src;
}

/**
 * Moves the relative parts of a formula's cell references by `rows` and `cols`, as Excel does
 * when a formula is copied or filled: `B1*$C$1` one row down is `B2*$C$1`. Parts marked with
 * `$` stay. A reference moved off the sheet (above row 1, left of column A, past column XFD)
 * becomes `#REF!`. References to other sheets move too; names, functions, text and field
 * names (`isName`, as for `rewriteReferences`) are kept as written.
 */
export function shiftReferences(
  src: string,
  rows: number,
  cols: number,
  isName?: (name: string) => boolean,
): string {
  if (!rows && !cols) return src;
  const move = (a: CellAddress): CellAddress | null => {
    const col = a.absCol ? a.col : a.col + cols;
    const row = a.row < 0 || a.absRow ? a.row : a.row + rows;
    if (col < 0 || col >= MAX_COLUMNS || (a.row >= 0 && row < 0)) return null;
    return { ...a, col, row };
  };
  return rewriteReferences(
    src,
    (ref) => {
      const from = move(ref.from);
      const to = ref.to ? move(ref.to) : undefined;
      if (!from || (ref.to && !to)) return '#REF!';
      return to ? { ...ref, from, to } : { ...ref, from };
    },
    isName,
  );
}

/** The text of a reference: `Sheet2!$B$3:C4`, sheet names quoted when they need it. */
export function formatReference(ref: FormulaReference): string {
  const part = (a: CellAddress) =>
    `${a.absCol ? '$' : ''}${columnLetter(a.col)}${a.row < 0 ? '' : `${a.absRow ? '$' : ''}${a.row + 1}`}`;
  const sheet = ref.sheet === undefined ? '' : `${quoteSheet(ref.sheet)}!`;
  return `${sheet}${part(ref.from)}${ref.to ? `:${part(ref.to)}` : ''}`;
}

/** A sheet name as a formula writes it: quoted unless it is a plain word. */
export function quoteSheet(name: string): string {
  return /^[\p{L}_][\p{L}\p{N}_.]*$/u.test(name) && !parseAddress(name, true)
    ? name
    : `'${name.replace(/'/g, "''")}'`;
}
