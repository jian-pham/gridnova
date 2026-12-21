import { fromSerial, isBlank, toDate, toNumber, toSerial } from '../utils/value';

/** A formula that cannot give a value. Shows as its code (`#DIV/0!`, …). */
export class FormulaError extends Error {
  constructor(readonly code: FormulaErrorCode) {
    super(code);
  }
}

export type FormulaErrorCode =
  | '#ERROR!'
  | '#NAME?'
  | '#VALUE!'
  | '#DIV/0!'
  | '#CYCLE!'
  | '#N/A'
  | '#NUM!'
  | '#REF!'
  /** An empty array (`TAKE(A1:A3, 0)`) or a `LAMBDA` left uncalled in a cell, as in Excel. */
  | '#CALC!';

const CODES = new Set<string>([
  '#ERROR!',
  '#NAME?',
  '#VALUE!',
  '#DIV/0!',
  '#CYCLE!',
  '#N/A',
  '#NUM!',
  '#REF!',
  '#CALC!',
]);

/** True for the text a failed formula gives. */
export function isErrorCode(v: unknown): v is FormulaErrorCode {
  return typeof v === 'string' && CODES.has(v);
}

export const fail = (code: FormulaErrorCode = '#VALUE!'): never => {
  throw new FormulaError(code);
};

/** Throws the error a value stands for (an error kept inside a range, or its code). */
export function check<T>(v: T): T {
  if (v instanceof FormulaError) throw v;
  return v;
}

export const DAY = 86_400_000;

/**
 * Whether formulas read dates as Excel serial numbers (`dateSerials`): set by the engine for
 * the length of one evaluation, so the helpers below need no extra argument.
 */
let serialDates = false;

/** Runs `fn` with serial dates on or off, and puts the previous setting back. */
export function withSerialDates<R>(on: boolean, fn: () => R): R {
  const prev = serialDates;
  serialDates = on;
  try {
    return fn();
  } finally {
    serialDates = prev;
  }
}

/** Whether the evaluation running now reads dates as serial numbers. */
export const usesSerialDates = (): boolean => serialDates;

/** The number a date stands for: its Excel serial (`dateSerials`), else its time in ms. */
export const dateNumber = (d: Date): number => (serialDates ? toSerial(d) : d.getTime());

/** A number for arithmetic: blanks are 0, text must read as a number. */
export function num(v: unknown): number {
  if (v instanceof FormulaError) throw v;
  if (isBlank(v)) return 0;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v instanceof Date) return dateNumber(v);
  if (Array.isArray(v)) return num(first(v));
  const n = typeof v === 'number' ? v : toNumber(v);
  if (n === null || Number.isNaN(n)) {
    const pct =
      typeof v === 'string' && /^\s*-?[\d.,]+\s*%\s*$/.test(v)
        ? toNumber(v.replace('%', ''))
        : null;
    if (pct !== null) return pct / 100;
    throw new FormulaError('#VALUE!');
  }
  return n;
}

/** A whole number argument (count, index): truncated toward zero. */
export const int = (v: unknown): number => Math.trunc(num(v));

export function text(v: unknown): string {
  if (v instanceof FormulaError) throw v;
  if (isBlank(v)) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (Array.isArray(v)) return text(first(v));
  return String(v);
}

export function truthy(v: unknown): boolean {
  if (v instanceof FormulaError) throw v;
  if (Array.isArray(v)) return truthy(first(v));
  if (typeof v === 'string') return v !== '' && v.toUpperCase() !== 'FALSE';
  return !!v;
}

const isNumberLike = (v: unknown) =>
  typeof v === 'number' || typeof v === 'boolean' || v instanceof Date;

/** Compares as a spreadsheet does: numbers by value, text without case. */
export function compare(a: unknown, b: unknown): number {
  check(a);
  check(b);
  if (Array.isArray(a)) a = first(a);
  if (Array.isArray(b)) b = first(b);
  if (isBlank(a) && isBlank(b)) return 0;
  const na = isNumberLike(a);
  const nb = isNumberLike(b);
  if ((na || isBlank(a)) && (nb || isBlank(b))) return num(a) - num(b);
  // a number against text compares as text, so `qty = "3"` holds for 3 (as in 1.0)
  return text(a).localeCompare(text(b), undefined, { sensitivity: 'accent' });
}

/** The top-left value of a range (or the value itself). */
export function first(v: unknown): unknown {
  while (Array.isArray(v)) v = v[0];
  return v ?? null;
}

/** A range as rows of values: a list becomes one column, a value a 1×1 range. */
export type Matrix = unknown[][];
export function matrix(v: unknown): Matrix {
  if (Array.isArray(v)) {
    if (v.length && Array.isArray(v[0])) return v as Matrix;
    return v.map((x) => [x]);
  }
  return [[v]];
}

/** Every value of a range (row by row), or the value alone. */
export function cells(v: unknown): unknown[] {
  return Array.isArray(v) ? v.flat(Infinity) : [v];
}

/** A list of values (one row or one column of a range). */
export function vector(v: unknown): unknown[] {
  const m = matrix(v);
  if (m.length === 1) return m[0];
  if (m[0]?.length === 1) return m.map((r) => r[0]);
  return m.flat();
}

/**
 * Numbers of the arguments, as SUM reads them: a value given directly must read as a
 * number (blanks skipped); in a range, text and true / false are skipped, errors thrown.
 */
export function numbers(args: unknown[]): number[] {
  const out: number[] = [];
  for (const a of args) {
    if (Array.isArray(a)) {
      for (const v of a.flat(Infinity)) {
        if (v instanceof FormulaError) throw v;
        if (typeof v === 'number') out.push(v);
        else if (v instanceof Date) out.push(dateNumber(v));
        else if (typeof v === 'string' && v.trim() !== '') {
          const n = toNumber(v);
          if (n !== null) out.push(n);
        }
      }
    } else if (!isBlank(a)) out.push(num(a));
  }
  return out;
}

/** Numbers as the `…A` functions read them: text counts as 0 and TRUE as 1. */
export function numbersA(args: unknown[]): number[] {
  const out: number[] = [];
  for (const a of args) {
    for (const v of cells(a)) {
      if (v instanceof FormulaError) throw v;
      if (isBlank(v)) continue;
      if (typeof v === 'number') out.push(v);
      else if (typeof v === 'boolean') out.push(v ? 1 : 0);
      else if (v instanceof Date) out.push(dateNumber(v));
      else out.push(Array.isArray(a) ? 0 : num(v));
    }
  }
  return out;
}

export function date(v: unknown): Date {
  check(v);
  if (Array.isArray(v)) v = first(v);
  // with `dateSerials` a plain number is a day count, as in Excel (45292 is 2024-01-01)
  const d = serialDates && typeof v === 'number' ? fromSerial(v) : toDate(v);
  if (!d || Number.isNaN(d.getTime())) throw new FormulaError('#VALUE!');
  return d;
}

/** Midnight of a date's day, local time. */
export const dayOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** Whole days from `a` to `b`, safe across daylight saving changes. */
export const daysBetween = (a: Date, b: Date) =>
  Math.round((dayOf(b).getTime() - dayOf(a).getTime()) / DAY);

export const addDays = (d: Date, n: number) =>
  new Date(
    d.getFullYear(),
    d.getMonth(),
    d.getDate() + n,
    d.getHours(),
    d.getMinutes(),
    d.getSeconds(),
  );

export { isBlank };
