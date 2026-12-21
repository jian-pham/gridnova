/**
 * The built-in formula functions, written for gridnova and checked against the results a
 * spreadsheet gives. Names are upper case; formulas call them in any case.
 *
 * Arguments arrive worked out, ranges as rows of values (`unknown[][]`), dates as `Date`.
 * A function fails by throwing a `FormulaError` (`fail('#N/A')`).
 */
import { toDate, toNumber } from '../utils/value';
import { formatNumber, formatText, roundHalfUp } from './textformat';
import {
  addDays,
  cells,
  check,
  compare,
  date,
  dateNumber,
  dayOf,
  daysBetween,
  fail,
  first,
  FormulaError,
  int,
  isBlank,
  isErrorCode,
  matrix,
  num,
  numbers,
  numbersA,
  text,
  truthy,
  usesSerialDates,
  vector,
  type FormulaErrorCode,
  type Matrix,
} from './values';
import type { FormulaReference, Node } from './formula';
import { ARRAY_SHAPE_FUNCTIONS } from './arrays';
import { LAMBDA_FUNCTIONS, type Lambda } from './lambda';

type Fn = (...args: unknown[]) => unknown;

// ------------------------------------------------------------ helpers

const sum = (n: number[]) => n.reduce((s, x) => s + x, 0);
const mean = (n: number[]) => (n.length ? sum(n) / n.length : fail('#DIV/0!'));
const sorted = (n: number[]) => [...n].sort((a, b) => a - b);

function variance(n: number[], sample: boolean): number {
  if (n.length < (sample ? 2 : 1)) fail('#DIV/0!');
  const m = mean(n);
  return sum(n.map((x) => (x - m) ** 2)) / (n.length - (sample ? 1 : 0));
}

/** Numbers of two ranges taken in pairs; pairs with a non-number on either side are skipped. */
function pairs(a: unknown, b: unknown): [number[], number[]] {
  const xs = cells(a);
  const ys = cells(b);
  if (xs.length !== ys.length) fail('#N/A');
  const ox: number[] = [];
  const oy: number[] = [];
  xs.forEach((x, i) => {
    check(x);
    check(ys[i]);
    if (typeof x === 'number' && typeof ys[i] === 'number') {
      ox.push(x);
      oy.push(ys[i]);
    }
  });
  return [ox, oy];
}

function percentileInc(values: number[], k: number): number {
  const n = sorted(values);
  if (!n.length || k < 0 || k > 1) fail('#NUM!');
  const rank = k * (n.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.min(lo + 1, n.length - 1);
  return n[lo] + (rank - lo) * (n[hi] - n[lo]);
}

function percentileExc(values: number[], k: number): number {
  const n = sorted(values);
  const rank = k * (n.length + 1) - 1;
  if (!n.length || rank < 0 || rank > n.length - 1) fail('#NUM!');
  const lo = Math.floor(rank);
  const hi = Math.min(lo + 1, n.length - 1);
  return n[lo] + (rank - lo) * (n[hi] - n[lo]);
}

function roundTo(x: number, digits: number, mode: 'half' | 'up' | 'down'): number {
  const f = 10 ** Math.trunc(digits);
  if (mode === 'half') {
    if (digits >= 0) return roundHalfUp(x, Math.trunc(digits));
    return roundHalfUp(x * f, 0) / f;
  }
  // away from zero (up) or toward zero (down), with the float noise of x * f removed
  const v = Number((Math.abs(x) * f).toPrecision(15));
  const r = mode === 'up' ? Math.ceil(v) : Math.floor(v);
  return (Math.sign(x) * r) / f;
}

const gcd2 = (a: number, b: number): number => (b ? gcd2(b, a % b) : a);

function factorial(n: number): number {
  if (n < 0) fail('#NUM!');
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}

function combin(n: number, k: number): number {
  if (n < 0 || k < 0 || k > n) fail('#NUM!');
  k = Math.min(k, n - k);
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return Math.round(r);
}

/**
 * A test from a criteria argument, as in COUNTIF: `5`, `">5"`, `"<>x"`, `"a*"` (with `*` and
 * `?` wildcards, `~` escaping them), `""` for blanks.
 */
export function criterion(c: unknown): (v: unknown) => boolean {
  check(c);
  if (Array.isArray(c)) c = first(c);
  if (typeof c === 'number' || typeof c === 'boolean' || c instanceof Date) {
    return (v) => !isBlank(v) && !(v instanceof FormulaError) && compare(v, c) === 0;
  }
  const s = text(c);
  const m = /^(<=|>=|<>|=|<|>)?([\s\S]*)$/.exec(s)!;
  const op = m[1] ?? '=';
  const rest = m[2];
  const n = rest.trim() === '' ? null : toNumber(rest);
  const asDate = n === null ? toDate(rest) : null;
  const value = (v: unknown): number | null =>
    typeof v === 'number'
      ? v
      : v instanceof Date
        ? dateNumber(v)
        : typeof v === 'string'
          ? toNumber(v)
          : null;
  if (op === '=' || op === '<>') {
    let eq: (v: unknown) => boolean;
    if (rest === '') eq = (v) => isBlank(v);
    else if (n !== null) eq = (v) => value(v) === n;
    else if (asDate && /\d/.test(rest))
      eq = (v) => v instanceof Date && v.getTime() === asDate.getTime();
    else {
      const re = wildcard(rest);
      eq = (v) => !(v instanceof FormulaError) && !isBlank(v) && re.test(text(v));
    }
    return op === '=' ? eq : (v) => !eq(v);
  }
  const cmp = (d: number) =>
    op === '<' ? d < 0 : op === '>' ? d > 0 : op === '<=' ? d <= 0 : d >= 0;
  if (n !== null) {
    return (v) => {
      const x =
        typeof v === 'number' ? v : v instanceof Date && usesSerialDates() ? dateNumber(v) : null;
      return x !== null && cmp(x - n);
    };
  }
  if (asDate && /\d/.test(rest))
    return (v) => v instanceof Date && cmp(v.getTime() - asDate.getTime());
  return (v) => typeof v === 'string' && v !== '' && cmp(compare(v, rest));
}

/** A pattern with `*` / `?` wildcards (escaped with `~`) as a whole-text, case-blind regex. */
function wildcard(p: string): RegExp {
  let re = '';
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === '~' && i + 1 < p.length) re += p[++i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    else if (c === '*') re += '[\\s\\S]*';
    else if (c === '?') re += '[\\s\\S]';
    else re += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`, 'i');
}

/** Cells of the ranges in the `…IFS` order: (range, criteria) pairs, all of one size. */
function matching(pairsArgs: unknown[], size: number): boolean[] {
  if (pairsArgs.length % 2) fail('#VALUE!');
  const keep = new Array<boolean>(size).fill(true);
  for (let i = 0; i < pairsArgs.length; i += 2) {
    const range = cells(pairsArgs[i]);
    if (range.length !== size) fail('#VALUE!');
    const test = criterion(pairsArgs[i + 1]);
    range.forEach((v, j) => {
      if (keep[j] && !test(v)) keep[j] = false;
    });
  }
  return keep;
}

function picked(values: unknown, keep: boolean[]): number[] {
  const out: number[] = [];
  cells(values).forEach((v, i) => {
    if (!keep[i]) return;
    check(v);
    if (typeof v === 'number') out.push(v);
    else if (v instanceof Date) out.push(dateNumber(v));
  });
  return out;
}

/** Index of a value in a list. `mode`: 0 exact (wildcards in text), 1 next larger, -1 next smaller. */
function findIndex(list: unknown[], value: unknown, mode: 0 | 1 | -1 | 2, reverse = false): number {
  check(value);
  const order = list.map((_, i) => i);
  if (reverse) order.reverse();
  const re =
    mode === 2 || (mode === 0 && typeof value === 'string' && /[*?~]/.test(value))
      ? // a value that is not text gives no pattern, so matches no cell
        wildcard(typeof value === 'string' ? value : '')
      : null;
  let best = -1;
  for (const i of order) {
    const v = list[i];
    if (v instanceof FormulaError || isBlank(v)) continue;
    if (re ? typeof v === 'string' && re.test(v) : sameType(v, value) && compare(v, value) === 0)
      return i;
    if (mode === 1 || mode === -1) {
      if (!sameType(v, value)) continue;
      const d = compare(v, value);
      if (mode === -1 && d < 0 && (best < 0 || compare(v, list[best]) > 0)) best = i;
      if (mode === 1 && d > 0 && (best < 0 || compare(v, list[best]) < 0)) best = i;
    }
  }
  return best;
}

const sameType = (a: unknown, b: unknown) => (typeof a === 'string') === (typeof b === 'string');

/**
 * Sorted lookup (VLOOKUP / MATCH type 1 and -1): the last value not past `value`, read in
 * order as a spreadsheet does over a sorted list.
 */
function sortedIndex(list: unknown[], value: unknown, descending = false): number {
  check(value);
  let best = -1;
  for (let i = 0; i < list.length; i++) {
    const v = list[i];
    if (isBlank(v) || v instanceof FormulaError || !sameType(v, value)) continue;
    const d = compare(v, value);
    if (descending ? d >= 0 : d <= 0) best = i;
    else break;
  }
  return best;
}

function weekday(d: Date, type: number): number {
  const day = d.getDay(); // 0 Sunday
  switch (type) {
    case 1:
    case 17:
      return day + 1;
    case 2:
    case 11:
      return ((day + 6) % 7) + 1;
    case 3:
      return (day + 6) % 7;
    case 12:
    case 13:
    case 14:
    case 15:
    case 16:
      // 12: Tuesday = 1 … 16: Saturday = 1
      return ((day - (type - 10) + 7) % 7) + 1;
    default:
      return fail('#NUM!');
  }
}

function isoWeek(d: Date): number {
  const t = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = (t.getDay() + 6) % 7; // Monday 0
  t.setDate(t.getDate() - day + 3); // the Thursday of this week
  const firstThursday = new Date(t.getFullYear(), 0, 4);
  return (
    1 + Math.round((daysBetween(firstThursday, t) - 3 + ((firstThursday.getDay() + 6) % 7)) / 7)
  );
}

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const daysInMonth = (y: number, m: number) => new Date(y, m + 1, 0).getDate();

function addMonths(d: Date, months: number): Date {
  const y = d.getFullYear();
  const m = d.getMonth() + months;
  const last = daysInMonth(y, m);
  return new Date(y, m, Math.min(d.getDate(), last));
}

function holidaySet(h: unknown): Set<number> {
  const out = new Set<number>();
  if (h == null) return out;
  for (const v of cells(h)) if (!isBlank(v)) out.add(dayOf(date(v)).getTime());
  return out;
}

const isWorkday = (d: Date, holidays: Set<number>) =>
  d.getDay() !== 0 && d.getDay() !== 6 && !holidays.has(dayOf(d).getTime());

function days360(start: Date, end: Date, european: boolean): number {
  let d1 = start.getDate();
  let d2 = end.getDate();
  if (european) {
    if (d1 === 31) d1 = 30;
    if (d2 === 31) d2 = 30;
  } else {
    const lastFeb = (d: Date) =>
      d.getMonth() === 1 && d.getDate() === daysInMonth(d.getFullYear(), 1);
    if (lastFeb(start) && lastFeb(end)) d2 = 30;
    if (lastFeb(start)) d1 = 30;
    if (d2 === 31 && d1 >= 30) d2 = 30;
    if (d1 === 31) d1 = 30;
  }
  return (
    (end.getFullYear() - start.getFullYear()) * 360 +
    (end.getMonth() - start.getMonth()) * 30 +
    d2 -
    d1
  );
}

/** Time of day as a fraction (0.5 is noon) of a Date, a number or a time text. */
function timeFraction(v: unknown): number {
  check(v);
  if (v instanceof Date)
    return (v.getHours() * 3600 + v.getMinutes() * 60 + v.getSeconds()) / 86400;
  if (typeof v === 'number') return v - Math.floor(v);
  const s = text(v).trim();
  const m = /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i.exec(s);
  if (!m) return timeFraction(date(s));
  let h = Number(m[1]) % (m[4] ? 12 : 24);
  if (m[4]?.toUpperCase() === 'PM') h += 12;
  return (h * 3600 + Number(m[2]) * 60 + Number(m[3] ?? 0)) / 86400;
}

/** Hours, minutes and seconds of a time fraction, rounded to the second. */
function clock(v: unknown): [number, number, number] {
  const secs = Math.round(timeFraction(v) * 86400) % 86400;
  return [Math.floor(secs / 3600), Math.floor(secs / 60) % 60, secs % 60];
}

function yearFrac(a: Date, b: Date, basis: number): number {
  if (a > b) [a, b] = [b, a];
  const days = daysBetween(a, b);
  switch (basis) {
    case 0:
      return days360(a, b, false) / 360;
    case 1: {
      const y1 = a.getFullYear();
      const y2 = b.getFullYear();
      const oneYear = addMonths(a, 12) >= b;
      if (oneYear) {
        const feb29 =
          (isLeap(y1) && a <= new Date(y1, 1, 29)) ||
          (isLeap(y2) && b >= new Date(y2, 1, 29) && y1 !== y2) ||
          (y1 === y2 && isLeap(y1) && b >= new Date(y1, 1, 29) && a <= new Date(y1, 1, 29));
        return days / (feb29 && (y1 === y2 ? isLeap(y1) : true) ? 366 : 365);
      }
      let total = 0;
      for (let y = y1; y <= y2; y++) total += isLeap(y) ? 366 : 365;
      return days / (total / (y2 - y1 + 1));
    }
    case 2:
      return days / 360;
    case 3:
      return days / 365;
    case 4:
      return days360(a, b, true) / 360;
    default:
      return fail('#NUM!');
  }
}

/** Newton's method for IRR and RATE. */
function solve(f: (x: number) => number, guess: number): number {
  let x = guess;
  for (let i = 0; i < 100; i++) {
    const y = f(x);
    if (Math.abs(y) < 1e-10) return x;
    const h = 1e-7;
    const d = (f(x + h) - y) / h;
    if (!d || !Number.isFinite(d)) break;
    const next = x - y / d;
    if (!Number.isFinite(next)) break;
    if (Math.abs(next - x) < 1e-12) return next;
    x = next;
  }
  return fail('#NUM!');
}

function fv(rate: number, n: number, pmt: number, pv: number, type: number): number {
  if (rate === 0) return -(pv + pmt * n);
  const g = (1 + rate) ** n;
  return -(pv * g + (pmt * (1 + rate * type) * (g - 1)) / rate);
}

function pmt(rate: number, n: number, pv: number, fvv: number, type: number): number {
  if (n === 0) fail('#NUM!');
  if (rate === 0) return -(pv + fvv) / n;
  const g = (1 + rate) ** n;
  return -(rate * (fvv + pv * g)) / ((1 + rate * type) * (g - 1));
}

function ipmt(rate: number, per: number, n: number, pv: number, fvv: number, type: number): number {
  if (per < 1 || per > n) fail('#NUM!');
  const p = pmt(rate, n, pv, fvv, type);
  if (type === 1) return per === 1 ? 0 : (fv(rate, per - 1, p, pv, 1) - p) * rate;
  return fv(rate, per - 1, p, pv, 0) * rate;
}

/** Text of a number as the spreadsheet shows it in joined text (no float noise). */
function plain(v: unknown): string {
  if (typeof v === 'number') return String(Number(v.toPrecision(15)));
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return text(v);
}

function lookupResult(ret: Matrix, i: number, vertical: boolean): unknown {
  if (vertical) {
    if (i >= ret.length) fail('#REF!');
    return ret[i].length === 1 ? ret[i][0] : [ret[i]];
  }
  if (!ret.length || i >= ret[0].length) fail('#REF!');
  return ret.length === 1 ? ret[0][i] : ret.map((r) => [r[i]]);
}

// ------------------------------------------------------------ functions

const MATH: Record<string, Fn> = {
  SUM: (...a) => sum(numbers(a)),
  SUMSQ: (...a) => sum(numbers(a).map((x) => x * x)),
  PRODUCT: (...a) => {
    const n = numbers(a);
    return n.length ? n.reduce((p, x) => p * x, 1) : 0;
  },
  SUMPRODUCT: (...a) => {
    const lists = a.map(cells);
    const len = lists[0]?.length ?? 0;
    if (lists.some((l) => l.length !== len)) fail('#VALUE!');
    let s = 0;
    for (let i = 0; i < len; i++) {
      let p = 1;
      for (const l of lists) {
        const v = check(l[i]);
        p *= typeof v === 'number' ? v : typeof v === 'boolean' && lists.length === 1 ? +v : 0;
      }
      s += p;
    }
    return s;
  },
  ABS: (x) => Math.abs(num(x)),
  SIGN: (x) => Math.sign(num(x)),
  SQRT: (x) => {
    const n = num(x);
    if (n < 0) fail('#NUM!');
    return Math.sqrt(n);
  },
  SQRTPI: (x) => {
    const n = num(x);
    if (n < 0) fail('#NUM!');
    return Math.sqrt(n * Math.PI);
  },
  POWER: (x, y) => {
    const r = num(x) ** num(y);
    if (Number.isNaN(r)) fail('#NUM!');
    if (!Number.isFinite(r)) fail('#DIV/0!');
    return r;
  },
  EXP: (x) => Math.exp(num(x)),
  LN: (x) => {
    const n = num(x);
    if (n <= 0) fail('#NUM!');
    return Math.log(n);
  },
  LOG: (x, base = 10) => {
    const n = num(x);
    const b = num(base);
    if (n <= 0 || b <= 0) fail('#NUM!');
    if (b === 1) fail('#DIV/0!');
    return Math.log(n) / Math.log(b);
  },
  LOG10: (x) => {
    const n = num(x);
    if (n <= 0) fail('#NUM!');
    return Math.log10(n);
  },
  PI: () => Math.PI,
  MOD: (a, b) => {
    const d = num(b);
    if (d === 0) fail('#DIV/0!');
    const r = num(a) % d;
    return r !== 0 && Math.sign(r) !== Math.sign(d) ? r + d : r;
  },
  QUOTIENT: (a, b) => {
    const d = num(b);
    if (d === 0) fail('#DIV/0!');
    return Math.trunc(num(a) / d);
  },
  INT: (x) => Math.floor(num(x)),
  TRUNC: (x, digits = 0) => roundTo(num(x), num(digits), 'down'),
  ROUND: (x, digits = 0) => roundTo(num(x), num(digits), 'half'),
  ROUNDUP: (x, digits = 0) => roundTo(num(x), num(digits), 'up'),
  ROUNDDOWN: (x, digits = 0) => roundTo(num(x), num(digits), 'down'),
  MROUND: (x, m) => {
    const n = num(x);
    const s = num(m);
    if (s === 0) return 0;
    if (Math.sign(n) * Math.sign(s) < 0) fail('#NUM!');
    return roundHalfUp(n / s, 0) * s;
  },
  CEILING: (x, sig = 1) => {
    const n = num(x);
    const s = num(sig);
    if (s === 0) return 0;
    if (n > 0 && s < 0) fail('#NUM!');
    return Number((Math.ceil(Number((n / s).toPrecision(15))) * s).toPrecision(15));
  },
  FLOOR: (x, sig = 1) => {
    const n = num(x);
    const s = num(sig);
    if (s === 0) return n === 0 ? 0 : fail('#DIV/0!');
    if (n > 0 && s < 0) fail('#NUM!');
    return Number((Math.floor(Number((n / s).toPrecision(15))) * s).toPrecision(15));
  },
  'CEILING.MATH': (x, sig = 1, mode = 0) => {
    const n = num(x);
    const s = Math.abs(num(sig)) || 1;
    const q = Number((n / s).toPrecision(15));
    const r = n < 0 && num(mode) !== 0 ? Math.floor(q) : Math.ceil(q);
    return Number((r * s).toPrecision(15));
  },
  'FLOOR.MATH': (x, sig = 1, mode = 0) => {
    const n = num(x);
    const s = Math.abs(num(sig)) || 1;
    const q = Number((n / s).toPrecision(15));
    const r = n < 0 && num(mode) !== 0 ? Math.ceil(q) : Math.floor(q);
    return Number((r * s).toPrecision(15));
  },
  EVEN: (x) => {
    const n = num(x);
    const r = Math.ceil(Math.abs(n) / 2) * 2;
    return n < 0 ? -r : r;
  },
  ODD: (x) => {
    const n = num(x);
    let r = Math.ceil(Math.abs(n));
    if (r % 2 === 0) r += 1;
    return n < 0 ? -r : r;
  },
  GCD: (...a) => {
    const n = numbers(a).map(Math.trunc);
    if (n.some((x) => x < 0)) fail('#NUM!');
    return n.reduce((g, x) => gcd2(g, x), 0);
  },
  LCM: (...a) => {
    const n = numbers(a).map(Math.trunc);
    if (n.some((x) => x < 0)) fail('#NUM!');
    return n.reduce((l, x) => (l === 0 || x === 0 ? 0 : (l * x) / gcd2(l, x)), 1);
  },
  FACT: (x) => factorial(int(x)),
  FACTDOUBLE: (x) => {
    const n = int(x);
    if (n < -1) fail('#NUM!');
    let r = 1;
    for (let i = n; i > 1; i -= 2) r *= i;
    return r;
  },
  COMBIN: (n, k) => combin(int(n), int(k)),
  COMBINA: (n, k) => combin(int(n) + int(k) - 1, int(k)),
  PERMUT: (n, k) => {
    const a = int(n);
    const b = int(k);
    if (a < 0 || b < 0 || b > a) fail('#NUM!');
    return factorial(a) / factorial(a - b);
  },
  MULTINOMIAL: (...a) => {
    const n = numbers(a).map(Math.trunc);
    return factorial(sum(n)) / n.reduce((p, x) => p * factorial(x), 1);
  },
  RAND: () => Math.random(),
  RANDBETWEEN: (lo, hi) => {
    const a = Math.ceil(num(lo));
    const b = Math.floor(num(hi));
    if (a > b) fail('#NUM!');
    return a + Math.floor(Math.random() * (b - a + 1));
  },
  SIN: (x) => Math.sin(num(x)),
  COS: (x) => Math.cos(num(x)),
  TAN: (x) => Math.tan(num(x)),
  ASIN: (x) => {
    const n = num(x);
    if (n < -1 || n > 1) fail('#NUM!');
    return Math.asin(n);
  },
  ACOS: (x) => {
    const n = num(x);
    if (n < -1 || n > 1) fail('#NUM!');
    return Math.acos(n);
  },
  ATAN: (x) => Math.atan(num(x)),
  /** Excel order: ATAN2(x, y). */
  ATAN2: (x, y) => {
    const a = num(x);
    const b = num(y);
    if (a === 0 && b === 0) fail('#DIV/0!');
    return Math.atan2(b, a);
  },
  SINH: (x) => Math.sinh(num(x)),
  COSH: (x) => Math.cosh(num(x)),
  TANH: (x) => Math.tanh(num(x)),
  DEGREES: (x) => (num(x) * 180) / Math.PI,
  RADIANS: (x) => (num(x) * Math.PI) / 180,
  SUMIF: (range, crit, sumRange) => {
    const test = criterion(crit);
    const keep = cells(range).map((v) => test(v));
    return sum(picked(sumRange ?? range, keep));
  },
  SUMIFS: (sumRange, ...conds) => sum(picked(sumRange, matching(conds, cells(sumRange).length))),
  SUBTOTAL: (fn, ...a) => {
    const code = int(fn) % 100;
    const name = [
      '',
      'AVERAGE',
      'COUNT',
      'COUNTA',
      'MAX',
      'MIN',
      'PRODUCT',
      'STDEV.S',
      'STDEV.P',
      'SUM',
      'VAR.S',
      'VAR.P',
    ][code];
    if (!name) fail('#VALUE!');
    return FUNCTIONS[name](...a);
  },
};

function correl(a: unknown, b: unknown): number {
  const [x, y] = pairs(a, b);
  const mx = mean(x);
  const my = mean(y);
  const sxy = sum(x.map((v, i) => (v - mx) * (y[i] - my)));
  const sxx = sum(x.map((v) => (v - mx) ** 2));
  const syy = sum(y.map((v) => (v - my) ** 2));
  if (!sxx || !syy) fail('#DIV/0!');
  return sxy / Math.sqrt(sxx * syy);
}

/** SLOPE(known_y, known_x). */
function slope(ys: unknown, xs: unknown): number {
  const [y, x] = pairs(ys, xs);
  const mx = mean(x);
  const my = mean(y);
  const sxx = sum(x.map((v) => (v - mx) ** 2));
  if (!sxx) fail('#DIV/0!');
  return sum(x.map((v, i) => (v - mx) * (y[i] - my))) / sxx;
}

function intercept(ys: unknown, xs: unknown): number {
  const [y, x] = pairs(ys, xs);
  return mean(y) - slope(ys, xs) * mean(x);
}

const STATS: Record<string, Fn> = {
  AVERAGE: (...a) => mean(numbers(a)),
  AVERAGEA: (...a) => mean(numbersA(a)),
  /** Counts numbers in ranges; a value given directly counts when not blank (as in 1.0). */
  COUNT: (...a) => {
    let n = 0;
    for (const x of a) {
      if (Array.isArray(x)) {
        for (const v of x.flat(Infinity)) if (typeof v === 'number' || v instanceof Date) n++;
      } else if (!isBlank(x)) n++;
    }
    return n;
  },
  COUNTA: (...a) => a.flatMap(cells).filter((v) => !isBlank(v)).length,
  COUNTBLANK: (...a) => a.flatMap(cells).filter((v) => isBlank(v)).length,
  COUNTIF: (range, crit) => {
    const test = criterion(crit);
    return cells(range).filter((v) => test(v)).length;
  },
  COUNTIFS: (...conds) => {
    const size = cells(conds[0]).length;
    return matching(conds, size).filter(Boolean).length;
  },
  AVERAGEIF: (range, crit, avgRange) => {
    const test = criterion(crit);
    return mean(
      picked(
        avgRange ?? range,
        cells(range).map((v) => test(v)),
      ),
    );
  },
  AVERAGEIFS: (avgRange, ...conds) =>
    mean(picked(avgRange, matching(conds, cells(avgRange).length))),
  MAXIFS: (maxRange, ...conds) => {
    const n = picked(maxRange, matching(conds, cells(maxRange).length));
    return n.length ? Math.max(...n) : 0;
  },
  MINIFS: (minRange, ...conds) => {
    const n = picked(minRange, matching(conds, cells(minRange).length));
    return n.length ? Math.min(...n) : 0;
  },
  MIN: (...a) => {
    const n = numbers(a);
    return n.length ? Math.min(...n) : 0;
  },
  MAX: (...a) => {
    const n = numbers(a);
    return n.length ? Math.max(...n) : 0;
  },
  MINA: (...a) => {
    const n = numbersA(a);
    return n.length ? Math.min(...n) : 0;
  },
  MAXA: (...a) => {
    const n = numbersA(a);
    return n.length ? Math.max(...n) : 0;
  },
  MEDIAN: (...a) => {
    const n = sorted(numbers(a));
    if (!n.length) fail('#NUM!');
    const m = n.length >> 1;
    return n.length % 2 ? n[m] : (n[m - 1] + n[m]) / 2;
  },
  'MODE.SNGL': (...a) => {
    const n = numbers(a);
    const counts = new Map<number, number>();
    let best: number | null = null;
    let bestCount = 1;
    for (const x of n) {
      const c = (counts.get(x) ?? 0) + 1;
      counts.set(x, c);
      if (c > bestCount) {
        bestCount = c;
        best = x;
      }
    }
    // ties go to the value seen first
    if (best !== null) {
      for (const x of n) if (counts.get(x) === bestCount) return x;
    }
    return fail('#N/A');
  },
  LARGE: (range, k) => {
    const n = sorted(numbers([range])).reverse();
    const i = Math.ceil(num(k)) - 1;
    if (i < 0 || i >= n.length) fail('#NUM!');
    return n[i];
  },
  SMALL: (range, k) => {
    const n = sorted(numbers([range]));
    const i = Math.ceil(num(k)) - 1;
    if (i < 0 || i >= n.length) fail('#NUM!');
    return n[i];
  },
  'RANK.EQ': (v, range, order = 0) => {
    const x = num(v);
    const n = numbers([range]);
    if (!n.includes(x)) fail('#N/A');
    const asc = num(order) !== 0;
    return 1 + n.filter((y) => (asc ? y < x : y > x)).length;
  },
  'RANK.AVG': (v, range, order = 0) => {
    const x = num(v);
    const n = numbers([range]);
    const same = n.filter((y) => y === x).length;
    if (!same) fail('#N/A');
    const asc = num(order) !== 0;
    const before = n.filter((y) => (asc ? y < x : y > x)).length;
    return before + (same + 1) / 2;
  },
  'PERCENTILE.INC': (range, k) => percentileInc(numbers([range]), num(k)),
  'PERCENTILE.EXC': (range, k) => percentileExc(numbers([range]), num(k)),
  'QUARTILE.INC': (range, q) => {
    const i = int(q);
    if (i < 0 || i > 4) fail('#NUM!');
    return percentileInc(numbers([range]), i / 4);
  },
  'QUARTILE.EXC': (range, q) => {
    const i = int(q);
    if (i < 1 || i > 3) fail('#NUM!');
    return percentileExc(numbers([range]), i / 4);
  },
  'PERCENTRANK.INC': (range, x, digits = 3) => {
    const n = sorted(numbers([range]));
    const v = num(x);
    if (!n.length || v < n[0] || v > n[n.length - 1]) fail('#N/A');
    let below = n.filter((y) => y < v).length;
    if (!n.includes(v)) {
      // between two values: interpolate
      const hi = n.findIndex((y) => y > v);
      const lo = hi - 1;
      below = lo + (v - n[lo]) / (n[hi] - n[lo]);
      return roundTo(below / (n.length - 1), num(digits), 'down');
    }
    return roundTo(below / (n.length - 1), num(digits), 'down');
  },
  'STDEV.S': (...a) => Math.sqrt(variance(numbers(a), true)),
  'STDEV.P': (...a) => Math.sqrt(variance(numbers(a), false)),
  STDEVA: (...a) => Math.sqrt(variance(numbersA(a), true)),
  STDEVPA: (...a) => Math.sqrt(variance(numbersA(a), false)),
  'VAR.S': (...a) => variance(numbers(a), true),
  'VAR.P': (...a) => variance(numbers(a), false),
  VARA: (...a) => variance(numbersA(a), true),
  VARPA: (...a) => variance(numbersA(a), false),
  AVEDEV: (...a) => {
    const n = numbers(a);
    const m = mean(n);
    return mean(n.map((x) => Math.abs(x - m)));
  },
  DEVSQ: (...a) => {
    const n = numbers(a);
    if (!n.length) return 0;
    const m = mean(n);
    return sum(n.map((x) => (x - m) ** 2));
  },
  GEOMEAN: (...a) => {
    const n = numbers(a);
    if (!n.length || n.some((x) => x <= 0)) fail('#NUM!');
    return Math.exp(sum(n.map(Math.log)) / n.length);
  },
  HARMEAN: (...a) => {
    const n = numbers(a);
    if (!n.length || n.some((x) => x <= 0)) fail('#NUM!');
    return n.length / sum(n.map((x) => 1 / x));
  },
  CORREL: correl,
  'COVARIANCE.P': (a, b) => {
    const [x, y] = pairs(a, b);
    const mx = mean(x);
    const my = mean(y);
    return sum(x.map((v, i) => (v - mx) * (y[i] - my))) / x.length;
  },
  'COVARIANCE.S': (a, b) => {
    const [x, y] = pairs(a, b);
    if (x.length < 2) fail('#DIV/0!');
    const mx = mean(x);
    const my = mean(y);
    return sum(x.map((v, i) => (v - mx) * (y[i] - my))) / (x.length - 1);
  },
  SLOPE: slope,
  INTERCEPT: intercept,
  RSQ: (ys, xs) => correl(ys, xs) ** 2,
  'FORECAST.LINEAR': (x, ys, xs) => intercept(ys, xs) + slope(ys, xs) * num(x),
  STANDARDIZE: (x, m, sd) => {
    const s = num(sd);
    if (s <= 0) fail('#NUM!');
    return (num(x) - num(m)) / s;
  },
};

const TEXT: Record<string, Fn> = {
  CONCAT: (...a) => a.flatMap(cells).map(plain).join(''),
  TEXTJOIN: (sep, ignoreEmpty, ...a) => {
    const skip = truthy(ignoreEmpty);
    return a
      .flatMap(cells)
      .map((v) => (check(v), v))
      .filter((v) => !(skip && (isBlank(v) || v === '')))
      .map(plain)
      .join(text(sep));
  },
  LEN: (v) => text(v).length,
  UPPER: (v) => text(v).toUpperCase(),
  LOWER: (v) => text(v).toLowerCase(),
  PROPER: (v) =>
    text(v)
      .toLowerCase()
      .replace(/(^|[^\p{L}])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()),
  TRIM: (v) =>
    text(v)
      .trim()
      .replace(/ {2,}|\s{2,}/g, ' '),
  CLEAN: (v) => text(v).replace(/[\x00-\x1f]/g, ''), // eslint-disable-line no-control-regex
  LEFT: (v, n = 1) => {
    const k = num(n);
    if (k < 0) fail('#VALUE!');
    return text(v).slice(0, k);
  },
  RIGHT: (v, n = 1) => {
    const s = text(v);
    const k = num(n);
    if (k < 0) fail('#VALUE!');
    return k === 0 ? '' : s.slice(Math.max(0, s.length - k));
  },
  MID: (v, start, n) => {
    const s = int(start);
    const k = int(n);
    if (s < 1 || k < 0) fail('#VALUE!');
    return text(v).substr(s - 1, k);
  },
  /** Position of text, case-sensitive, no wildcards. */
  FIND: (find, within, start = 1) => {
    const s = int(start);
    const hay = text(within);
    if (s < 1 || s > hay.length + 1) fail('#VALUE!');
    const i = hay.indexOf(text(find), s - 1);
    return i < 0 ? fail('#VALUE!') : i + 1;
  },
  /** Position of text, without case, with `*` / `?` wildcards. */
  SEARCH: (find, within, start = 1) => {
    const s = int(start);
    const hay = text(within);
    if (s < 1 || s > hay.length + 1) fail('#VALUE!');
    const pattern = wildcard(text(find)).source.slice(1, -1);
    const m = new RegExp(pattern, 'i').exec(hay.slice(s - 1));
    return m ? m.index + s : fail('#VALUE!');
  },
  SUBSTITUTE: (v, from, to, nth) => {
    const s = text(v);
    const f = text(from);
    const t = text(to);
    if (!f) return s;
    if (nth == null) return s.split(f).join(t);
    const k = int(nth);
    if (k < 1) fail('#VALUE!');
    let i = -1;
    for (let c = 0; c < k; c++) {
      i = s.indexOf(f, i + 1);
      if (i < 0) return s;
    }
    return s.slice(0, i) + t + s.slice(i + f.length);
  },
  REPLACE: (v, start, n, by) => {
    const s = text(v);
    const i = int(start);
    const k = int(n);
    if (i < 1 || k < 0) fail('#VALUE!');
    return s.slice(0, i - 1) + text(by) + s.slice(i - 1 + k);
  },
  REPT: (v, n) => {
    const k = int(n);
    if (k < 0) fail('#VALUE!');
    return text(v).repeat(k);
  },
  EXACT: (a, b) => text(a) === text(b),
  TEXT: (v, code) => {
    check(v);
    const value = typeof v === 'string' && toNumber(v) !== null ? toNumber(v) : v;
    return formatText(value, text(code));
  },
  VALUE: (v) => {
    check(v);
    if (typeof v === 'number') return v;
    if (v instanceof Date) return dateNumber(v);
    const s = text(v).trim();
    if (/%$/.test(s)) return num(s.slice(0, -1)) / 100;
    const n = toNumber(s.replace(/^\$/, ''));
    if (n === null) {
      if (/^\d{1,2}:\d{2}/.test(s)) return timeFraction(s);
      return fail('#VALUE!');
    }
    return n;
  },
  NUMBERVALUE: (v, decimal = '.', group = ',') => {
    let s = text(v).replace(/\s/g, '');
    const g = text(group);
    const d = text(decimal);
    if (g) s = s.split(g).join('');
    if (d && d !== '.') s = s.replace(d, '.');
    let pct = 0;
    while (s.endsWith('%')) {
      s = s.slice(0, -1);
      pct++;
    }
    const n = Number(s);
    if (s === '' || Number.isNaN(n)) fail('#VALUE!');
    return n / 100 ** pct;
  },
  FIXED: (v, decimals = 2, noCommas = false) => {
    const d = int(decimals);
    const n = roundTo(num(v), d, 'half');
    const code = `${truthy(noCommas) ? '0' : '#,##0'}${d > 0 ? `.${'0'.repeat(d)}` : ''}`;
    return formatNumber(n, code);
  },
  DOLLAR: (v, decimals = 2) => {
    const d = int(decimals);
    const n = roundTo(num(v), d, 'half');
    const body = formatNumber(Math.abs(n), `#,##0${d > 0 ? `.${'0'.repeat(d)}` : ''}`);
    return n < 0 ? `($${body})` : `$${body}`;
  },
  CHAR: (n) => {
    const c = int(n);
    if (c < 1 || c > 255) fail('#VALUE!');
    return String.fromCharCode(c);
  },
  CODE: (v) => {
    const s = text(v);
    if (!s) fail('#VALUE!');
    return s.charCodeAt(0);
  },
  UNICHAR: (n) => {
    const c = int(n);
    if (c < 1 || c > 0x10ffff) fail('#VALUE!');
    return String.fromCodePoint(c);
  },
  UNICODE: (v) => {
    const s = text(v);
    if (!s) fail('#VALUE!');
    return s.codePointAt(0)!;
  },
  T: (v) => (typeof first(v) === 'string' ? first(v) : ''),
  N: (v) => {
    const x = first(v);
    return typeof x === 'number'
      ? x
      : typeof x === 'boolean'
        ? +x
        : x instanceof Date
          ? dateNumber(x)
          : 0;
  },
  /** Kept from 1.0: the first value that is not blank. */
  COALESCE: (...a) => a.flatMap(cells).find((v) => !isBlank(v)) ?? null,
  /**
   * HYPERLINK(url, [label]): the label (else the address), as Excel gives it. A cell whose
   * formula is a HYPERLINK call shows it as a link to `url` (see `export/links.ts`).
   */
  HYPERLINK: (url, label) => (label === undefined ? text(check(first(url))) : check(first(label))),
};

const DATES: Record<string, Fn> = {
  DATE: (y, m, d) => {
    let year = int(y);
    if (year >= 0 && year < 1900) year += 1900;
    if (year < 0 || year > 9999) fail('#NUM!');
    return new Date(year, int(m) - 1, int(d));
  },
  /** A time of day as a fraction of a day (0.5 is noon), as in a spreadsheet. */
  TIME: (h, m, s) => {
    const secs = int(h) * 3600 + int(m) * 60 + int(s);
    if (secs < 0) fail('#NUM!');
    return (secs % 86400) / 86400;
  },
  TODAY: () => dayOf(new Date()),
  NOW: () => new Date(),
  YEAR: (v) => date(v).getFullYear(),
  MONTH: (v) => date(v).getMonth() + 1,
  DAY: (v) => date(v).getDate(),
  HOUR: (v) => clock(v)[0],
  MINUTE: (v) => clock(v)[1],
  SECOND: (v) => clock(v)[2],
  WEEKDAY: (v, type = 1) => weekday(date(v), int(type)),
  WEEKNUM: (v, type = 1) => {
    const d = date(v);
    const t = int(type);
    if (t === 21) return isoWeek(d);
    // the week holding 1 January is week 1; weeks start on Sunday (1, 17) or Monday (2, 11) …
    const start =
      t === 1 || t === 17 ? 0 : t === 2 || t === 11 ? 1 : t >= 12 && t <= 16 ? t - 10 : -1;
    if (start < 0) fail('#NUM!');
    const jan1 = new Date(d.getFullYear(), 0, 1);
    const offset = (jan1.getDay() - start + 7) % 7;
    return Math.floor((daysBetween(jan1, d) + offset) / 7) + 1;
  },
  ISOWEEKNUM: (v) => isoWeek(date(v)),
  EDATE: (v, months) => addMonths(dayOf(date(v)), int(months)),
  EOMONTH: (v, months) => {
    const d = date(v);
    return new Date(d.getFullYear(), d.getMonth() + int(months) + 1, 0);
  },
  /** Kept from 1.0: whole days from `start` to `end`. */
  DAYS: (end, start) => daysBetween(date(start), date(end)),
  DAYS360: (start, end, european = false) => days360(date(start), date(end), truthy(european)),
  DATEDIF: (start, end, unit) => {
    const a = dayOf(date(start));
    const b = dayOf(date(end));
    if (a > b) fail('#NUM!');
    const u = text(unit).toUpperCase();
    let months = (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth();
    if (b.getDate() < a.getDate()) months--;
    switch (u) {
      case 'Y':
        return Math.floor(months / 12);
      case 'M':
        return months;
      case 'D':
        return daysBetween(a, b);
      case 'MD': {
        let d = b.getDate() - a.getDate();
        if (d < 0) d += daysInMonth(b.getFullYear(), b.getMonth() - 1);
        return d;
      }
      case 'YM':
        return months % 12;
      case 'YD': {
        let anniversary = new Date(b.getFullYear(), a.getMonth(), a.getDate());
        if (anniversary > b) anniversary = new Date(b.getFullYear() - 1, a.getMonth(), a.getDate());
        return daysBetween(anniversary, b);
      }
      default:
        return fail('#NUM!');
    }
  },
  NETWORKDAYS: (start, end, holidays) => {
    const a = dayOf(date(start));
    const b = dayOf(date(end));
    const h = holidaySet(holidays);
    const step = a <= b ? 1 : -1;
    let n = 0;
    for (let d = a; step > 0 ? d <= b : d >= b; d = addDays(d, step)) if (isWorkday(d, h)) n++;
    return n * step;
  },
  WORKDAY: (start, days, holidays) => {
    let d = dayOf(date(start));
    let left = int(days);
    const h = holidaySet(holidays);
    const step = left >= 0 ? 1 : -1;
    while (left !== 0) {
      d = addDays(d, step);
      if (isWorkday(d, h)) left -= step;
    }
    return d;
  },
  YEARFRAC: (start, end, basis = 0) => yearFrac(dayOf(date(start)), dayOf(date(end)), int(basis)),
  DATEVALUE: (v) => {
    const s = text(v).trim();
    const d = toDate(s);
    if (!d) fail('#VALUE!');
    return dayOf(d!);
  },
  TIMEVALUE: (v) => timeFraction(text(v)),
};

const LOGIC: Record<string, Fn> = {
  NOT: (v) => !truthy(v),
  XOR: (...a) =>
    a
      .flatMap(cells)
      .filter((v) => !isBlank(v) && typeof v !== 'string')
      .reduce((x, v) => x !== truthy(v), false),
  TRUE: () => true,
  FALSE: () => false,
};

const INFO: Record<string, Fn> = {
  ISBLANK: (v) => isBlank(first(v)),
  ISNUMBER: (v) => typeof first(v) === 'number' || first(v) instanceof Date,
  ISTEXT: (v) => typeof first(v) === 'string',
  ISNONTEXT: (v) => typeof first(v) !== 'string',
  ISLOGICAL: (v) => typeof first(v) === 'boolean',
  ISEVEN: (v) => Math.trunc(num(v)) % 2 === 0,
  ISODD: (v) => Math.abs(Math.trunc(num(v)) % 2) === 1,
  NA: () => fail('#N/A'),
  /** 1 number, 2 text, 4 logical, 16 error, 64 range. */
  TYPE: (v) =>
    Array.isArray(v) && Array.isArray(v[0])
      ? 64
      : typeof v === 'number' || v instanceof Date || isBlank(v)
        ? 1
        : typeof v === 'boolean'
          ? 4
          : 2,
};

const LOOKUP: Record<string, Fn> = {
  VLOOKUP: (value, table, col, approx = true) => {
    const m = matrix(table);
    const c = int(col);
    if (c < 1) fail('#VALUE!');
    if (c > (m[0]?.length ?? 0)) fail('#REF!');
    const keys = m.map((r) => r[0]);
    const i = truthy(approx) ? sortedIndex(keys, value) : findIndex(keys, value, 0);
    if (i < 0) fail('#N/A');
    return m[i][c - 1] ?? null;
  },
  HLOOKUP: (value, table, row, approx = true) => {
    const m = matrix(table);
    const r = int(row);
    if (r < 1) fail('#VALUE!');
    if (r > m.length) fail('#REF!');
    const keys = m[0] ?? [];
    const i = truthy(approx) ? sortedIndex(keys, value) : findIndex(keys, value, 0);
    if (i < 0) fail('#N/A');
    return m[r - 1][i] ?? null;
  },
  XLOOKUP: (value, lookup, ret, notFound, matchMode = 0, searchMode = 1) => {
    const lm = matrix(lookup);
    const vertical = lm.length > 1 || (lm[0]?.length ?? 0) === 1;
    const list = vector(lookup);
    const mode = int(matchMode) as 0 | 1 | -1 | 2;
    if (![0, 1, -1, 2].includes(mode)) fail('#VALUE!');
    const i = findIndex(list, value, mode, int(searchMode) < 0);
    if (i < 0) return notFound === undefined ? fail('#N/A') : notFound;
    return lookupResult(matrix(ret), i, vertical);
  },
  LOOKUP: (value, lookup, result) => {
    const m = matrix(lookup);
    // a wide range without a result looks along its first row, else down its first column
    const wide = (m[0]?.length ?? 0) > m.length;
    const keys = wide ? m[0] : m.map((r) => r[0]);
    const i = sortedIndex(keys, value);
    if (i < 0) fail('#N/A');
    if (result === undefined) return wide ? m[m.length - 1][i] : m[i][m[i].length - 1];
    const out = vector(result);
    return i < out.length ? out[i] : fail('#REF!');
  },
  MATCH: (value, lookup, type = 1) => {
    const list = vector(lookup);
    const t = int(type);
    const i = t === 0 ? findIndex(list, value, 0) : sortedIndex(list, value, t < 0);
    return i < 0 ? fail('#N/A') : i + 1;
  },
  XMATCH: (value, lookup, matchMode = 0, searchMode = 1) => {
    const mode = int(matchMode) as 0 | 1 | -1 | 2;
    const i = findIndex(vector(lookup), value, mode, int(searchMode) < 0);
    return i < 0 ? fail('#N/A') : i + 1;
  },
  INDEX: (range, row, col) => {
    const m = matrix(range);
    let r = int(row ?? 0);
    let c = col === undefined || col === null ? 0 : int(col);
    // one row given a single index: it picks the column
    if (m.length === 1 && col === undefined) [r, c] = [1, r];
    if (r < 0 || c < 0 || r > m.length || c > (m[0]?.length ?? 0)) fail('#REF!');
    if (r === 0 && c === 0) return m;
    if (r === 0) return m.map((x) => [x[c - 1]]);
    if (c === 0) return m[r - 1].length === 1 ? m[r - 1][0] : [m[r - 1]];
    return m[r - 1][c - 1] ?? null;
  },
  ROWS: (range) => matrix(range).length,
  COLUMNS: (range) => matrix(range)[0]?.length ?? 0,
  TRANSPOSE: (range) => {
    const m = matrix(range);
    return (m[0] ?? []).map((_, c) => m.map((r) => r[c]));
  },
  UNIQUE: (range) => {
    const m = matrix(range);
    const seen = new Set<string>();
    return m.filter((r) => {
      const k = JSON.stringify(r.map((v) => (typeof v === 'string' ? v.toLowerCase() : v)));
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  },
  SORT: (range, index = 1, order = 1) => {
    const m = matrix(range);
    const i = int(index) - 1;
    const dir = int(order) < 0 ? -1 : 1;
    if (i < 0 || i >= (m[0]?.length ?? 0)) fail('#VALUE!');
    return [...m].sort((a, b) => dir * compare(a[i], b[i]));
  },
  FILTER: (range, include, ifEmpty) => {
    const m = matrix(range);
    const keep = cells(include).map(truthy);
    if (keep.length !== m.length) fail('#VALUE!');
    const out = m.filter((_, i) => keep[i]);
    if (!out.length) return ifEmpty === undefined ? fail('#N/A') : ifEmpty;
    return out;
  },
  SEQUENCE: (rows, cols = 1, start = 1, step = 1) => {
    const r = int(rows);
    const c = int(cols);
    if (r < 1 || c < 1 || r * c > 100_000) fail('#VALUE!');
    return Array.from({ length: r }, (_, i) =>
      Array.from({ length: c }, (_, j) => num(start) + (i * c + j) * num(step)),
    );
  },
};

const FINANCE: Record<string, Fn> = {
  PMT: (rate, n, pv, fvv = 0, type = 0) =>
    pmt(num(rate), num(n), num(pv), num(fvv), num(type) ? 1 : 0),
  IPMT: (rate, per, n, pv, fvv = 0, type = 0) =>
    ipmt(num(rate), num(per), num(n), num(pv), num(fvv), num(type) ? 1 : 0),
  PPMT: (rate, per, n, pv, fvv = 0, type = 0) => {
    const t = num(type) ? 1 : 0;
    return (
      pmt(num(rate), num(n), num(pv), num(fvv), t) -
      ipmt(num(rate), num(per), num(n), num(pv), num(fvv), t)
    );
  },
  FV: (rate, n, p, pv = 0, type = 0) => fv(num(rate), num(n), num(p), num(pv), num(type) ? 1 : 0),
  PV: (rate, n, p, fvv = 0, type = 0) => {
    const r = num(rate);
    const t = num(type) ? 1 : 0;
    if (r === 0) return -(num(fvv) + num(p) * num(n));
    const g = (1 + r) ** num(n);
    return -(num(fvv) + (num(p) * (1 + r * t) * (g - 1)) / r) / g;
  },
  NPER: (rate, p, pv, fvv = 0, type = 0) => {
    const r = num(rate);
    const t = num(type) ? 1 : 0;
    const a = num(p);
    if (r === 0) {
      if (a === 0) fail('#NUM!');
      return -(num(pv) + num(fvv)) / a;
    }
    const x = (a * (1 + r * t) - num(fvv) * r) / (a * (1 + r * t) + num(pv) * r);
    if (x <= 0) fail('#NUM!');
    return Math.log(x) / Math.log(1 + r);
  },
  NPV: (rate, ...values) => {
    const r = num(rate);
    return numbers(values).reduce((s, v, i) => s + v / (1 + r) ** (i + 1), 0);
  },
  IRR: (values, guess = 0.1) => {
    const flows = numbers([values]);
    if (!flows.some((v) => v > 0) || !flows.some((v) => v < 0)) fail('#NUM!');
    return solve((r) => flows.reduce((s, v, i) => s + v / (1 + r) ** i, 0), num(guess));
  },
  RATE: (n, p, pv, fvv = 0, type = 0, guess = 0.1) => {
    const t = num(type) ? 1 : 0;
    return solve((r) => {
      if (Math.abs(r) < 1e-12) return num(pv) + num(p) * num(n) + num(fvv);
      const g = (1 + r) ** num(n);
      return num(pv) * g + (num(p) * (1 + r * t) * (g - 1)) / r + num(fvv);
    }, num(guess));
  },
  /** Straight-line depreciation for one period. */
  SLN: (cost, salvage, life) => {
    const l = num(life);
    if (l === 0) fail('#DIV/0!');
    return (num(cost) - num(salvage)) / l;
  },
};

/** Every built-in function that gets worked-out arguments. */
export const FUNCTIONS: Record<string, Fn> = {
  ...MATH,
  ...STATS,
  ...TEXT,
  ...DATES,
  ...LOGIC,
  ...INFO,
  ...LOOKUP,
  ...FINANCE,
  // arrays shaped and text split, in Excel 365's way (TAKE, VSTACK, TEXTSPLIT, TEXTBEFORE…)
  ...ARRAY_SHAPE_FUNCTIONS,
};

// names kept for older spreadsheets and for 1.0
const ALIASES: Record<string, string> = {
  AVG: 'AVERAGE',
  CONCATENATE: 'CONCAT',
  MODE: 'MODE.SNGL',
  RANK: 'RANK.EQ',
  PERCENTILE: 'PERCENTILE.INC',
  QUARTILE: 'QUARTILE.INC',
  STDEV: 'STDEV.S',
  STDEVP: 'STDEV.P',
  VAR: 'VAR.S',
  VARP: 'VAR.P',
  FORECAST: 'FORECAST.LINEAR',
  PEARSON: 'CORREL',
  'CEILING.PRECISE': 'CEILING.MATH',
  'FLOOR.PRECISE': 'FLOOR.MATH',
  COVAR: 'COVARIANCE.P',
  PERCENTRANK: 'PERCENTRANK.INC',
};
for (const [alias, name] of Object.entries(ALIASES)) FUNCTIONS[alias] = FUNCTIONS[name];

// ------------------------------------------------------------ functions that choose what to work out

export interface LazyContext {
  count: number;
  /** Works out argument `i` (null past the end). Throws its error. */
  arg(i: number): unknown;
  /** The tree of argument `i`, for ROW / COLUMN. */
  node(i: number): Node | undefined;
  here(): { row: number; col: number } | null;
  /** Works out argument `i`, an error kept as a `FormulaError` value (for `LET`). */
  value(i: number): unknown;
  /** Runs `fn` with `names` (upper case) bound for the arguments it works out (`LET`). */
  withNames<R>(names: Map<string, unknown>, fn: () => R): R;
  /** A `LAMBDA` over `body`, keeping the names bound where it is made. */
  closure(params: string[], body: Node): Lambda;
  /** Calls a lambda with worked-out arguments; `#VALUE!` for another value or count. */
  invoke(fn: unknown, args: unknown[]): unknown;
  /** The cells argument `i` stands for (an address, a range, a name, `OFFSET`…), or null. */
  reference(i: number): FormulaReference | null;
  /** A reference written as text (`"B3"`, `"Sheet2!A1:C4"`, a name), or null (`INDIRECT`). */
  parseReference(text: string): FormulaReference | null;
  /** The value of a cell, or the rows of values of a range. */
  read(ref: FormulaReference): unknown;
}

/** Works out an argument, turning a failure into its error code. */
function attempt(ctx: LazyContext, i: number): { error: FormulaErrorCode | null; value: unknown } {
  try {
    const v = ctx.arg(i);
    const f = first(v);
    if (f instanceof FormulaError) return { error: f.code, value: v };
    if (isErrorCode(f)) return { error: f, value: v };
    return { error: null, value: v };
  } catch (e) {
    if (e instanceof FormulaError) return { error: e.code, value: null };
    throw e;
  }
}

/** Truth of every value of a range (blanks and text skipped), of a value directly. */
function truths(v: unknown): boolean[] {
  if (!Array.isArray(v)) return [truthy(v)];
  return v
    .flat(Infinity)
    .filter((x) => (check(x), !isBlank(x) && typeof x !== 'string'))
    .map(truthy);
}

const ERROR_TYPES: FormulaErrorCode[] = [
  '#ERROR!',
  '#DIV/0!',
  '#VALUE!',
  '#REF!',
  '#NAME?',
  '#NUM!',
  '#N/A',
];

/** An array of more than one cell holding an error: IFERROR / IFNA then work cell by cell. */
const isArrayWithErrors = (v: unknown): v is Matrix =>
  Array.isArray(v) &&
  Array.isArray(v[0]) &&
  (v.length > 1 || v[0].length > 1) &&
  v.some((r: unknown[]) => r.some((x) => x instanceof FormulaError));

/** The errors of an array that `which` picks, each replaced by the fallback (as Excel does). */
function replaceErrors(m: Matrix, which: (e: FormulaErrorCode) => boolean, c: LazyContext): Matrix {
  let fallback: unknown;
  let got = false;
  return m.map((r) =>
    r.map((x) => {
      if (!(x instanceof FormulaError) || !which(x.code)) return x;
      if (!got) {
        fallback = first(c.arg(1));
        got = true;
      }
      return fallback;
    }),
  );
}

/** The cells the argument of ROW / COLUMN stands for otherwise (a name, INDIRECT, OFFSET). */
const reference = (c: LazyContext): FormulaReference => c.reference(0) ?? fail('#VALUE!');

export const LAZY_FUNCTIONS: Record<string, (ctx: LazyContext) => unknown> = {
  IF: (c) => (truthy(c.arg(0)) ? c.arg(1) : c.count > 2 ? c.arg(2) : false),
  IFS: (c) => {
    for (let i = 0; i + 1 < c.count; i += 2) if (truthy(c.arg(i))) return c.arg(i + 1);
    return fail('#N/A');
  },
  IFERROR: (c) => {
    const r = attempt(c, 0);
    if (isArrayWithErrors(r.value)) return replaceErrors(r.value, () => true, c);
    return r.error ? c.arg(1) : r.value;
  },
  IFNA: (c) => {
    const r = attempt(c, 0);
    if (isArrayWithErrors(r.value)) return replaceErrors(r.value, (e) => e === '#N/A', c);
    if (r.error === '#N/A') return c.arg(1);
    if (r.error) fail(r.error);
    return r.value;
  },
  AND: (c) => {
    for (let i = 0; i < c.count; i++) if (!truths(c.arg(i)).every(Boolean)) return false;
    return true;
  },
  OR: (c) => {
    for (let i = 0; i < c.count; i++) if (truths(c.arg(i)).some(Boolean)) return true;
    return false;
  },
  SWITCH: (c) => {
    const v = c.arg(0);
    let i = 1;
    for (; i + 1 < c.count; i += 2) if (compare(v, c.arg(i)) === 0) return c.arg(i + 1);
    return i < c.count ? c.arg(i) : fail('#N/A');
  },
  CHOOSE: (c) => {
    const i = int(c.arg(0));
    if (i < 1 || i >= c.count) fail('#VALUE!');
    return c.arg(i);
  },
  ISERROR: (c) => !!attempt(c, 0).error,
  ISERR: (c) => {
    const e = attempt(c, 0).error;
    return !!e && e !== '#N/A';
  },
  ISNA: (c) => attempt(c, 0).error === '#N/A',
  'ERROR.TYPE': (c) => {
    const e = attempt(c, 0).error;
    if (!e) return fail('#N/A');
    if (e === '#CALC!') return 14; // Excel's number for it
    const i = ERROR_TYPES.indexOf(e);
    return i < 0 ? 1 : i + 1;
  },
  ROW: (c) => {
    const n = c.node(0);
    if (n?.t === 'cell') return n.at.row + 1;
    if (n?.t === 'range') return n.from.row < 0 ? 1 : n.from.row + 1;
    if (n) return Math.max(0, reference(c).from.row) + 1;
    const here = c.here();
    return here ? here.row + 1 : fail('#REF!');
  },
  COLUMN: (c) => {
    const n = c.node(0);
    if (n?.t === 'cell') return n.at.col + 1;
    if (n?.t === 'range') return n.from.col + 1;
    if (n) return reference(c).from.col + 1;
    const here = c.here();
    return here ? here.col + 1 : fail('#REF!');
  },
  // LET, LAMBDA and the functions that call one; INDIRECT and OFFSET
  ...LAMBDA_FUNCTIONS,
};

/** Every function name a formula can call (lazy ones included), sorted. */
export function functionNames(): string[] {
  return [...Object.keys(FUNCTIONS), ...Object.keys(LAZY_FUNCTIONS)].sort();
}
