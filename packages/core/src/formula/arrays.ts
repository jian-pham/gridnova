/**
 * Excel 365's array shaping and text splitting functions: `TAKE`, `DROP`, `CHOOSEROWS`,
 * `CHOOSECOLS`, `VSTACK`, `HSTACK`, `TOCOL`, `TOROW`, `WRAPROWS`, `WRAPCOLS`, `TEXTSPLIT`,
 * `TEXTBEFORE` and `TEXTAFTER`, with Excel's arguments and error values. Arrays arrive as rows
 * of values (`unknown[][]`); a value given alone is a 1×1 array. A result with no cells is
 * `#CALC!`, as in Excel.
 */
import {
  cells,
  check,
  fail,
  FormulaError,
  int,
  isBlank,
  matrix,
  text,
  truthy,
  type Matrix,
} from './values';

type Fn = (...args: unknown[]) => unknown;

/** An argument Excel lets you leave out (`TAKE(A1:C9,,2)`): empty, or not given. */
const omitted = (v: unknown): boolean => v === undefined || v === null;

const width = (m: Matrix): number => m[0]?.length ?? 0;

/** The array with no cells: Excel's `#CALC!`. */
const empty = (): never => fail('#CALC!');

/** `n` rows (or columns) from the start, or from the end when negative. */
function slice<X>(list: X[], n: number): X[] {
  if (n === 0) return empty();
  return n > 0 ? list.slice(0, n) : list.slice(Math.max(0, list.length + n));
}

/** All but `n` rows (or columns) from the start, or from the end when negative. */
function cut<X>(list: X[], n: number): X[] {
  const out = n >= 0 ? list.slice(n) : list.slice(0, Math.max(0, list.length + n));
  return out.length ? out : empty();
}

const columnsOf = (m: Matrix, pick: (cols: number[]) => number[]): Matrix => {
  const keep = pick(Array.from({ length: width(m) }, (_, i) => i));
  return m.map((r) => keep.map((c) => r[c]));
};

/** 1-based positions (negative from the end), each a value or an array of them. */
function positions(args: unknown[], size: number): number[] {
  if (!args.length) fail('#VALUE!');
  const out: number[] = [];
  for (const a of args) {
    for (const v of cells(a)) {
      const i = int(check(v));
      if (i === 0 || Math.abs(i) > size) fail('#VALUE!');
      out.push(i > 0 ? i - 1 : size + i);
    }
  }
  return out;
}

/** `TOCOL` / `TOROW`'s `ignore`: 0 keep all, 1 skip blanks, 2 skip errors, 3 skip both. */
function flatten(array: unknown, ignore: unknown, byColumn: unknown): unknown[] {
  const m = matrix(array);
  const how = omitted(ignore) ? 0 : int(ignore);
  if (how < 0 || how > 3) fail('#VALUE!');
  const values: unknown[] = [];
  if (truthy(byColumn ?? false)) {
    for (let c = 0; c < width(m); c++) for (const r of m) values.push(r[c]);
  } else for (const r of m) values.push(...r);
  const out = values.filter(
    (v) => !((how & 1 && isBlank(v)) || (how & 2 && v instanceof FormulaError)),
  );
  return out.length ? out : empty();
}

/** The values of a list that `WRAPROWS` / `WRAPCOLS` take: one row or one column. */
function line(v: unknown): unknown[] {
  const m = matrix(v);
  if (m.length > 1 && width(m) > 1) fail('#VALUE!');
  return m.length === 1 ? m[0] : m.map((r) => r[0]);
}

function wrap(values: unknown[], count: unknown, pad: unknown): Matrix {
  const n = int(count);
  if (n < 1) fail('#NUM!');
  const filler = pad === undefined ? new FormulaError('#N/A') : pad;
  const out: Matrix = [];
  for (let i = 0; i < values.length; i += n) {
    const part = values.slice(i, i + n);
    while (part.length < n) part.push(filler);
    out.push(part);
  }
  return out;
}

/** The arrays `VSTACK` / `HSTACK` join, padded with `#N/A` to the widest / tallest. */
function stack(args: unknown[], across: boolean): Matrix {
  if (!args.length) fail('#VALUE!');
  const parts = args.map((a) => matrix(a));
  const na = () => new FormulaError('#N/A');
  if (!across) {
    const w = Math.max(...parts.map(width));
    return parts.flatMap((m) => m.map((r) => [...r, ...Array.from({ length: w - r.length }, na)]));
  }
  const h = Math.max(...parts.map((m) => m.length));
  return Array.from({ length: h }, (_, i) =>
    parts.flatMap((m) => (i < m.length ? m[i] : Array.from({ length: width(m) }, na))),
  );
}

/** Delimiters of a text function: one text or an array of them. */
function delimiters(v: unknown): string[] {
  return cells(v).map((d) => text(check(d)));
}

/** Where the delimiters occur, left to right, without overlapping: [start, end] pairs. */
function occurrences(s: string, delims: string[], ignoreCase: boolean): Array<[number, number]> {
  const hay = ignoreCase ? s.toLowerCase() : s;
  const needles = delims.filter((d) => d !== '').map((d) => (ignoreCase ? d.toLowerCase() : d));
  const out: Array<[number, number]> = [];
  let i = 0;
  while (i <= hay.length && needles.length) {
    let best = -1;
    let len = 0;
    for (const d of needles) {
      const at = hay.indexOf(d, i);
      // the first delimiter to occur; the longest of those starting there
      if (at >= 0 && (best < 0 || at < best || (at === best && d.length > len))) {
        best = at;
        len = d.length;
      }
    }
    if (best < 0) break;
    out.push([best, best + len]);
    i = best + len;
  }
  return out;
}

/**
 * The delimiter `TEXTBEFORE` / `TEXTAFTER` cut at: the `nth` one (from the end when
 * negative), with the end of the text (start, from the end) counted as one when `matchEnd`.
 */
function cutPoint(
  s: string,
  delim: unknown,
  nth: unknown,
  mode: unknown,
  matchEnd: unknown,
): [number, number] | null {
  const delims = delimiters(delim);
  const n = omitted(nth) ? 1 : int(nth);
  if (n === 0 || Math.abs(n) > Math.max(1, s.length)) fail('#VALUE!');
  // an empty delimiter matches at once: at the start reading forward, at the end backward
  if (delims.includes('') && Math.abs(n) === 1) return n > 0 ? [0, 0] : [s.length, s.length];
  const found = occurrences(s, delims, !omitted(mode) && int(mode) === 1);
  const end = !omitted(matchEnd) && truthy(matchEnd);
  if (n > 0) {
    if (end) found.push([s.length, s.length]);
    return found[n - 1] ?? null;
  }
  if (end) found.unshift([0, 0]);
  return found[found.length + n] ?? null;
}

const notFound = (ifNotFound: unknown) => (ifNotFound === undefined ? fail('#N/A') : ifNotFound);

export const ARRAY_SHAPE_FUNCTIONS: Record<string, Fn> = {
  TAKE: (array, rows, cols) => {
    let m = matrix(array);
    if (!omitted(rows)) m = slice(m, int(rows));
    if (!omitted(cols)) m = columnsOf(m, (c) => slice(c, int(cols)));
    return m;
  },
  DROP: (array, rows, cols) => {
    let m = matrix(array);
    if (!omitted(rows)) m = cut(m, int(rows));
    if (!omitted(cols)) m = columnsOf(m, (c) => cut(c, int(cols)));
    return m;
  },
  CHOOSEROWS: (array, ...rows) => {
    const m = matrix(array);
    return positions(rows, m.length).map((r) => m[r]);
  },
  CHOOSECOLS: (array, ...cols) => {
    const m = matrix(array);
    const keep = positions(cols, width(m));
    return m.map((r) => keep.map((c) => r[c]));
  },
  VSTACK: (...arrays) => stack(arrays, false),
  HSTACK: (...arrays) => stack(arrays, true),
  TOCOL: (array, ignore, byColumn) => flatten(array, ignore, byColumn).map((v) => [v]),
  TOROW: (array, ignore, byColumn) => [flatten(array, ignore, byColumn)],
  WRAPROWS: (vector, count, pad) => wrap(line(vector), count, pad),
  WRAPCOLS: (vector, count, pad) => {
    const rows = wrap(line(vector), count, pad);
    return rows[0].map((_, r) => rows.map((col) => col[r]));
  },
  TEXTSPLIT: (value, colDelim, rowDelim, ignoreEmpty, mode, pad) => {
    const s = text(value);
    const ignoreCase = !omitted(mode) && int(mode) === 1;
    const skip = !omitted(ignoreEmpty) && truthy(ignoreEmpty);
    const split = (t: string, delim: unknown): string[] => {
      if (omitted(delim)) return [t];
      const ds = delimiters(delim);
      if (!ds.length || ds.every((d) => d === '')) fail('#VALUE!');
      const parts: string[] = [];
      let from = 0;
      for (const [a, b] of occurrences(t, ds, ignoreCase)) {
        parts.push(t.slice(from, a));
        from = b;
      }
      parts.push(t.slice(from));
      return skip ? parts.filter((p) => p !== '') : parts;
    };
    if (omitted(colDelim) && omitted(rowDelim)) fail('#VALUE!');
    const rows = split(s, rowDelim).map((r) => split(r, colDelim));
    const kept = rows.filter((r) => r.length);
    if (!kept.length) return empty();
    const w = Math.max(...kept.map((r) => r.length));
    const filler = pad === undefined ? new FormulaError('#N/A') : pad;
    return kept.map((r) => [...r, ...Array.from({ length: w - r.length }, () => filler)]);
  },
  TEXTBEFORE: (value, delim, nth, mode, matchEnd, ifNotFound) => {
    const s = text(value);
    const at = cutPoint(s, delim, nth, mode, matchEnd);
    return at ? s.slice(0, at[0]) : notFound(ifNotFound);
  },
  TEXTAFTER: (value, delim, nth, mode, matchEnd, ifNotFound) => {
    const s = text(value);
    const at = cutPoint(s, delim, nth, mode, matchEnd);
    return at ? s.slice(at[1]) : notFound(ifNotFound);
  },
};
