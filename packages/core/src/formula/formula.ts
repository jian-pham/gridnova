/* eslint-disable @typescript-eslint/no-explicit-any */
import { isBlank, toDate, toNumber } from '../utils/value';

/**
 * Row formulas: expressions over the fields of one row, such as `qty * price` or
 * `IF(status = "paid", total, 0)`. They are parsed by hand and evaluated on a tree, never
 * with `eval` / `Function`, so a formula typed by a user cannot run code.
 *
 * Syntax, lowest precedence first:
 * - `OR`, then `AND` (as words: `a > 1 AND b = "x"`)
 * - comparison `=` `==` `<>` `!=` `<` `>` `<=` `>=`
 * - text joining `&`
 * - `+` `-`, then `*` `/`, then `^` (right to left), then unary `-` `+`
 * - numbers (`1.5`, `2e3`), text in double quotes (`"a ""quoted"" word"`), `TRUE`, `FALSE`
 * - field names and dotted paths (`qty`, `customer.name`), `[Any column name]`
 * - function calls, names in any case: `ROUND(total, 2)`
 */

/** A formula that cannot give a value. Shows as its code (`#DIV/0!`, …). */
export class FormulaError extends Error {
  constructor(readonly code: FormulaErrorCode) {
    super(code);
  }
}

export type FormulaErrorCode = '#ERROR!' | '#NAME?' | '#VALUE!' | '#DIV/0!' | '#CYCLE!';

export type FormulaFunction = (...args: any[]) => any;

type Node =
  | { t: 'lit'; v: any }
  | { t: 'ref'; name: string; bracket: boolean }
  | { t: 'call'; name: string; args: Node[] }
  | { t: 'un'; op: string; a: Node }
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

function parse(src: string): Node {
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
    const a = primary();
    if (isOp('^')) {
      p++;
      return { t: 'bin', op: '^', a, b: unary() };
    }
    return a;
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
        if (upper === 'TRUE' || upper === 'FALSE') return { t: 'lit', v: upper === 'TRUE' };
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

// ------------------------------------------------------------ values

/** A number for arithmetic: blanks are 0, text must read as a number. */
function num(v: any): number {
  if (v instanceof FormulaError) throw v;
  if (isBlank(v)) return 0;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v instanceof Date) return v.getTime();
  const n = typeof v === 'number' ? v : toNumber(v);
  if (n === null || Number.isNaN(n)) throw new FormulaError('#VALUE!');
  return n;
}

function text(v: any): string {
  if (isBlank(v)) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v);
}

function truthy(v: any): boolean {
  if (typeof v === 'string') return v !== '' && v.toUpperCase() !== 'FALSE';
  return !!v;
}

function compare(a: any, b: any): number {
  if (isBlank(a) && isBlank(b)) return 0;
  const na = typeof a === 'number' || typeof a === 'boolean' || a instanceof Date;
  const nb = typeof b === 'number' || typeof b === 'boolean' || b instanceof Date;
  if ((na || isBlank(a)) && (nb || isBlank(b))) return num(a) - num(b);
  return text(a).localeCompare(text(b), undefined, { sensitivity: 'accent' });
}

/** Arguments, with any lists spread (`SUM(a, b, c)`). */
const flat = (args: any[]): any[] => args.flat(Infinity);
const numbers = (args: any[]) =>
  flat(args)
    .filter((v) => !isBlank(v))
    .map(num);

function date(v: any): Date {
  const d = toDate(v);
  if (!d) throw new FormulaError('#VALUE!');
  return d;
}

const DAY = 86_400_000;

/** Functions every grid knows. Names are upper case; formulas may use any case. */
export const BUILTIN_FUNCTIONS: Record<string, FormulaFunction> = {
  SUM: (...a) => numbers(a).reduce((s, n) => s + n, 0),
  AVERAGE: (...a) => {
    const n = numbers(a);
    if (!n.length) throw new FormulaError('#DIV/0!');
    return n.reduce((s, x) => s + x, 0) / n.length;
  },
  MIN: (...a) => {
    const n = numbers(a);
    return n.length ? Math.min(...n) : 0;
  },
  MAX: (...a) => {
    const n = numbers(a);
    return n.length ? Math.max(...n) : 0;
  },
  COUNT: (...a) => flat(a).filter((v) => !isBlank(v)).length,
  ROUND: (x, digits = 0) => {
    const f = 10 ** Math.trunc(num(digits));
    const v = num(x) * f;
    return (Math.sign(v) * Math.round(Math.abs(v) + Number.EPSILON * Math.abs(v))) / f;
  },
  FLOOR: (x) => Math.floor(num(x)),
  CEILING: (x) => Math.ceil(num(x)),
  ABS: (x) => Math.abs(num(x)),
  SQRT: (x) => {
    const n = num(x);
    if (n < 0) throw new FormulaError('#VALUE!');
    return Math.sqrt(n);
  },
  MOD: (a, b) => {
    const d = num(b);
    if (d === 0) throw new FormulaError('#DIV/0!');
    const r = num(a) % d;
    return r !== 0 && Math.sign(r) !== Math.sign(d) ? r + d : r;
  },
  NOT: (v) => !truthy(v),
  ISBLANK: (v) => isBlank(v),
  COALESCE: (...a) => flat(a).find((v) => !isBlank(v)) ?? null,
  CONCAT: (...a) => flat(a).map(text).join(''),
  LEN: (v) => text(v).length,
  UPPER: (v) => text(v).toUpperCase(),
  LOWER: (v) => text(v).toLowerCase(),
  TRIM: (v) => text(v).trim().replace(/\s+/g, ' '),
  LEFT: (v, n = 1) => text(v).slice(0, Math.max(0, num(n))),
  RIGHT: (v, n = 1) => {
    const s = text(v);
    return s.slice(Math.max(0, s.length - num(n)));
  },
  TODAY: () => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  },
  YEAR: (v) => date(v).getFullYear(),
  MONTH: (v) => date(v).getMonth() + 1,
  DAY: (v) => date(v).getDate(),
  /** Whole days from `start` to `end`. */
  DAYS: (end, start) => Math.round((date(end).getTime() - date(start).getTime()) / DAY),
};
BUILTIN_FUNCTIONS.AVG = BUILTIN_FUNCTIONS.AVERAGE;

/** Functions that look at their arguments one by one (and may skip the others). */
const LAZY = new Set(['IF', 'IFERROR', 'AND', 'OR']);

// ------------------------------------------------------------ engine

export interface FormulaScope {
  /** Value of a name in the formula (a field, or another column). */
  get(name: string, bracket: boolean): any;
}

const MAX_CACHED = 5000;

/** Parses (with a cache) and evaluates formulas. One per grid, for its functions. */
export class FormulaEngine {
  readonly functions = new Map<string, FormulaFunction>(Object.entries(BUILTIN_FUNCTIONS));
  private cache = new Map<string, Node | FormulaError>();

  compile(src: string): Node {
    let tree = this.cache.get(src);
    if (!tree) {
      try {
        tree = parse(src);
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
  check(src: string): FormulaErrorCode | null {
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
      const v = this.run(this.compile(src), scope);
      if (typeof v === 'number' && !Number.isFinite(v)) throw new FormulaError('#VALUE!');
      return v;
    } catch (e) {
      if (e instanceof FormulaError) return e.code;
      return '#VALUE!'; // a custom function threw
    }
  }

  private run(n: Node, scope: FormulaScope): any {
    switch (n.t) {
      case 'lit':
        return n.v;
      case 'ref':
        return scope.get(n.name, n.bracket);
      case 'un': {
        const v = num(this.run(n.a, scope));
        return n.op === '-' ? -v : v;
      }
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
        return num(a) + num(b);
      case '-':
        return num(a) - num(b);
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
    const arg = (i: number) => (i < n.args.length ? this.run(n.args[i], scope) : null);
    if (LAZY.has(n.name)) {
      switch (n.name) {
        case 'IF':
          return truthy(arg(0)) ? arg(1) : n.args.length > 2 ? arg(2) : false;
        case 'IFERROR':
          try {
            const v = arg(0);
            return typeof v === 'string' && v.startsWith('#') && isErrorCode(v) ? arg(1) : v;
          } catch (e) {
            if (e instanceof FormulaError) return arg(1);
            throw e;
          }
        case 'AND':
          return n.args.every((_, i) => truthy(arg(i)));
        case 'OR':
          return n.args.some((_, i) => truthy(arg(i)));
      }
    }
    const fn = this.functions.get(n.name);
    if (!fn) throw new FormulaError('#NAME?');
    return fn(...n.args.map((a) => this.run(a, scope)));
  }
}

const CODES = new Set<string>(['#ERROR!', '#NAME?', '#VALUE!', '#DIV/0!', '#CYCLE!']);

/** True for the text a failed formula gives. */
export function isErrorCode(v: unknown): v is FormulaErrorCode {
  return typeof v === 'string' && CODES.has(v);
}
