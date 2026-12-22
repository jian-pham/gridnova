import type {
  AggregateContext,
  AggregateFn,
  ColumnDef,
  DataSourceParams,
  DataSourceResult,
  PivotConfig,
  PivotResult,
  PivotRow,
  PivotShowAs,
  PivotValue,
  RowData,
  ServerPivotValue,
} from '../types';
import { Column } from './ColumnModel';
import { aggregates, runAggregate } from './aggregate';
import {
  DEFAULT_INTERVAL_CONTEXT,
  intervalColumn,
  isDateIntervalName,
  parseIntervalName,
} from './dateInterval';
import { compareValues, isBlank, toDate, toDateInputValue, toNumber } from '../utils/value';
import { FormulaEngine, FormulaError, isErrorCode } from '../formula/formula';
import type { FormulaHost } from '../formula/host';

/** Source rows behind each cell of a pivot row, keyed by column id (for exact subtotals). */
export const PIVOT_CELLS = Symbol('gridnova.pivotCells');
/** Source rows behind a whole pivot row, over every `columns` value. */
export const PIVOT_SOURCE = Symbol('gridnova.pivotSource');
/** Stable id of a pivot row, built from its row field values. */
export const PIVOT_ID = Symbol('gridnova.pivotId');
/** Values of the row fields of a pivot row, in order. */
export const PIVOT_KEYS = Symbol('gridnova.pivotKeys');
/** What a pivot result knows beyond its data: for drill-down. Not enumerable. */
export const PIVOT_META = Symbol('gridnova.pivotMeta');

/** What a pivot row holds under the symbol keys (not enumerable). */
export interface PivotRowMarks<T = RowData> {
  [PIVOT_CELLS]?: Map<string, T[]>;
  [PIVOT_SOURCE]?: T[];
  [PIVOT_ID]?: string;
  [PIVOT_KEYS]?: unknown[];
}

/** The symbol-keyed data of a pivot row: its id, keys and source rows. */
export function pivotMarks<T = RowData>(row: PivotRow): PivotRowMarks<T> {
  return row as PivotRowMarks<T>;
}

/** The drill-down data of a pivot result (`PIVOT_META`); undefined for other objects. */
export function pivotMetaOf<T = RowData>(result: object): PivotMeta<T> | undefined {
  return (result as { [PIVOT_META]?: PivotMeta<T> })[PIVOT_META];
}

export interface PivotText {
  /** "Sum of Amount" */
  value(aggregate: string, column: string): string;
  total: string;
  blank: string;
  aggregate(name: string): string;
}

const DEFAULT_TEXT: PivotText = {
  value: (a, c) => `${a} of ${c}`,
  total: 'Total',
  blank: '(blank)',
  aggregate: (n) => n.charAt(0).toUpperCase() + n.slice(1),
};

/** How the `percentOf…` values show when the value sets no `numberFormat`. */
const PERCENT: Intl.NumberFormatOptions = { style: 'percent', maximumFractionDigits: 1 };
/** How ranks show when the value sets no `numberFormat`. */
const WHOLE: Intl.NumberFormatOptions = { maximumFractionDigits: 0 };

/**
 * A `showAs` that reads cells at other places of the pivot (a parent, another item of a
 * field): worked out from the cell's row and column keys, not from its rows alone.
 */
type Relative =
  | { kind: 'parentRow' }
  | { kind: 'parentColumn' }
  | { kind: 'difference'; field: string; item: unknown; percent: boolean }
  | { kind: 'rank'; field: string | undefined; ascending: boolean };

function relativeOf(showAs: PivotShowAs | undefined): Relative | null {
  if (showAs === 'percentOfParentRow') return { kind: 'parentRow' };
  if (showAs === 'percentOfParentColumn') return { kind: 'parentColumn' };
  if (showAs === 'rank') return { kind: 'rank', field: undefined, ascending: false };
  if (showAs && typeof showAs === 'object') {
    if ('differenceFrom' in showAs)
      return {
        kind: 'difference',
        field: showAs.differenceFrom,
        item: showAs.item === undefined ? 'previous' : showAs.item,
        percent: !!showAs.percent,
      };
    if ('rank' in showAs)
      return { kind: 'rank', field: showAs.field, ascending: showAs.rank === 'ascending' };
  }
  return null;
}

/** True when a `showAs` shows a share or a percent difference. */
function isPercent(showAs: PivotShowAs | undefined): boolean {
  if (!showAs) return false;
  if (typeof showAs === 'object') return 'differenceFrom' in showAs && !!showAs.percent;
  return showAs !== 'runningTotal' && showAs !== 'rank';
}

interface ValueSpec<T> {
  index: number;
  /** Name for `calculate` of other values. */
  id: string;
  def: PivotValue<T>;
  col?: Column<T>;
  agg?: string | AggregateFn<T>;
  calc?: (values: Record<string, number | null>) => unknown;
  header: string;
  showAs?: PivotShowAs;
  /** Set for a `showAs` that reads other places of the pivot. */
  relative: Relative | null;
  hidden: boolean;
}

/** A generated value column: which value, and which `columns` values (null: the total). */
export interface PivotCellInfo<T = RowData> {
  value: PivotValue<T>;
  valueIndex: number;
  columnKeys: unknown[] | null;
}

/** Drill-down data of a pivot result (`PIVOT_META`). */
export interface PivotMeta<T = RowData> {
  /** The value and column keys of a generated column; undefined for other columns. */
  cell(colId: string): PivotCellInfo<T> | undefined;
  /**
   * The source rows behind a cell: of the given pivot rows (a row, or the rows of a group),
   * or of every row with null (the grand total).
   */
  rows(colId: string, pivotRows: PivotRow[] | null): T[];
  /** Column ids of the row fields, in order. */
  rowFields: string[];
}

/** Id of a generated pivot column: value index and the `columns` values (null: the total). */
export function pivotCellId(valueIndex: number, keys: unknown[] | null): string {
  return `pivot:${valueIndex}:${keys ? pathOf(keys) : '*'}`;
}

const keyOf = (v: unknown) => (isBlank(v) ? '' : v instanceof Date ? v.toISOString() : String(v));
const pathOf = (values: unknown[]) => values.map((v) => encodeURIComponent(keyOf(v))).join('/');

/** A number a calculated value can use: blank and text that is not a number give null. */
const numeric = (v: unknown): number | null => (typeof v === 'number' ? v : toNumber(v));

/** `part / whole`, blank when either is blank or the whole is 0. */
const share = (part: unknown, whole: unknown): number | null => {
  const a = numeric(part);
  const b = numeric(whole);
  return a === null || b === null || b === 0 ? null : a / b;
};

/** How many of `sorted` (ascending) are below `v`. */
function lowerBound(sorted: number[], v: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** How many of `sorted` (ascending) are at or below `v`. */
function upperBound(sorted: number[], v: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] <= v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

let sharedEngine: FormulaEngine | undefined;

/**
 * A calculated value given as an expression (`'revenue - cost'`): worked out by the formula
 * engine over the other values' ids, never with `eval`. Names are matched exactly, then
 * without case; an unknown name, a syntax error or an error result (`#DIV/0!`) give null,
 * as a `calculate` function that throws does.
 */
export function pivotExpression(
  src: string,
  engine: FormulaEngine = (sharedEngine ??= new FormulaEngine()),
): (values: Record<string, number | null>) => unknown {
  return (values) => {
    const find = (name: string): string | undefined => {
      if (name in values) return name;
      const lower = name.toLowerCase();
      return Object.keys(values).find((k) => k.toLowerCase() === lower);
    };
    const out = engine.evaluate(src, {
      get: (name) => {
        const key = find(name);
        if (key === undefined) throw new FormulaError('#NAME?');
        return values[key];
      },
      has: (name) => find(name) !== undefined,
      defines: (name) => find(name) !== undefined,
    });
    return isErrorCode(out) ? null : out;
  };
}

/** A column of a field by its name, with a date interval when it has one (`date:month`). */
function fieldColumn<T>(name: string): Column<T> {
  const parsed = parseIntervalName(name);
  if (!parsed) return new Column<T>({ field: name }, name, []);
  const base = new Column<T>({ field: parsed.base }, parsed.base, []);
  return intervalColumn(base, name, parsed.interval, () => DEFAULT_INTERVAL_CONTEXT);
}

/**
 * Builds a pivot of `source` rows. `resolve` finds a column by id or field (formula columns
 * work out as usual, date intervals included); unknown names read the field as is.
 */
export function buildPivot<T = RowData>(
  source: T[],
  config: PivotConfig<T>,
  resolve: (name: string) => Column<T> | undefined,
  registry: Record<string, AggregateFn<unknown>>,
  text: PivotText = DEFAULT_TEXT,
  locale?: string,
  /** Server pivot: the column keys from the server. Only the columns are built then. */
  serverKeys?: unknown[][],
  /** Works out calculated values given as expressions (the grid's, with its functions). */
  formulas?: FormulaHost,
): PivotResult {
  const colFor = (name: string) => resolve(name) ?? fieldColumn<T>(name);
  const rowCols = config.rows.map(colFor);
  const colCols = (config.columns ?? []).map(colFor);
  const values: ValueSpec<T>[] = config.values.map((v, index) => {
    const def: PivotValue<T> = typeof v === 'string' ? { field: v } : v;
    const id = def.id ?? def.field ?? `value${index}`;
    const base = {
      index,
      id,
      def,
      showAs: def.showAs,
      relative: relativeOf(def.showAs),
      hidden: !!def.hidden,
    };
    if (def.calculate) {
      const calc =
        typeof def.calculate === 'string'
          ? pivotExpression(def.calculate, formulas && new FormulaEngine(formulas))
          : def.calculate;
      return { ...base, calc, header: def.header ?? id };
    }
    const col = colFor(def.field ?? '');
    const agg = def.aggregate ?? (col.type === 'number' ? 'sum' : 'count');
    const aggName = typeof agg === 'string' ? text.aggregate(agg) : text.aggregate('value');
    return { ...base, col, agg, header: def.header ?? text.value(aggName, col.header) };
  });
  const shownValues = values.filter((v) => !v.hidden);
  const rows = config.filter ? source.filter(config.filter) : source;
  const label = (col: Column<T>, v: unknown) =>
    isBlank(v) ? text.blank : col.format(v, { value: v }, locale);

  // ------------------------------------------------ buckets
  interface Bucket {
    keys: unknown[];
    rows: T[];
    cells: Map<string, T[]>;
  }
  const buckets = new Map<string, Bucket>();
  const colKeys = new Map<string, unknown[]>();
  /** Every source row of each `columns` value: the column totals of `percentOfColumn`. */
  const columnRows = new Map<string, T[]>();
  for (const row of serverKeys ? [] : rows) {
    const keys = rowCols.map((c) => c.getValue(row));
    const id = pathOf(keys);
    let b = buckets.get(id);
    if (!b) buckets.set(id, (b = { keys, rows: [], cells: new Map() }));
    b.rows.push(row);
    if (colCols.length) {
      const ck = colCols.map((c) => c.getValue(row));
      const path = pathOf(ck);
      if (!colKeys.has(path)) colKeys.set(path, ck);
      let list = b.cells.get(path);
      if (!list) b.cells.set(path, (list = []));
      list.push(row);
      let all = columnRows.get(path);
      if (!all) columnRows.set(path, (all = []));
      all.push(row);
    }
  }
  const byKeys = (cols: Column<T>[]) => (a: unknown[], b: unknown[]) => {
    for (let i = 0; i < cols.length; i++) {
      const d = compareValues(a[i], b[i], cols[i].type);
      if (d) return d;
    }
    return 0;
  };
  const columnPaths: Array<[string, unknown[]]> = serverKeys
    ? serverKeys.map((k) => [pathOf(k), k])
    : [...colKeys.entries()].sort((a, b) => byKeys(colCols)(a[1], b[1]));
  const keysOfPath = new Map(columnPaths);

  // ------------------------------------------------ values
  // the aggregate of a value over a list of source rows, once per list: calculated values,
  // shares and totals ask for the same lists again and again
  const memo = new WeakMap<T[], Map<number, unknown>>();
  const raw = (vi: number, list: T[]): unknown => {
    let known = memo.get(list);
    if (known?.has(vi)) return known.get(vi);
    const spec = values[vi];
    let v: unknown;
    if (spec.calc) {
      // the values before this one, and every plain one
      const input: Record<string, number | null> = {};
      for (const o of values)
        if (o.index !== vi && (!o.calc || o.index < vi)) input[o.id] = numeric(raw(o.index, list));
      try {
        v = spec.calc(input);
      } catch {
        v = null;
      }
      if (typeof v === 'number' && !Number.isFinite(v)) v = null;
    } else
      v = runAggregate(
        spec.agg!,
        list.map((r) => spec.col!.getValue(r)),
        list,
        registry,
      );
    if (!known) memo.set(list, (known = new Map()));
    known.set(vi, v);
    return v;
  };
  /** A cell as shown: its value over `cell`, or its share of a total. */
  const shown = (vi: number, cell: T[], row: T[], path: string | null): unknown => {
    const v = raw(vi, cell);
    switch (values[vi].showAs) {
      case 'percentOfTotal':
        return share(v, raw(vi, rows));
      case 'percentOfColumn':
        return share(v, raw(vi, path === null ? rows : (columnRows.get(path) ?? [])));
      case 'percentOfRow':
        return share(v, raw(vi, row));
      default:
        return v;
    }
  };

  // ------------------------------------------------ relative show-as
  // cells read at other places: a parent, another item of a field. A place is the values of
  // the first row fields (all of them for a pivot row) and of the column fields (null: every
  // column, the Total; fewer: a parent of the columns).
  const sortedBuckets = [...buckets.values()].sort((a, b) => byKeys(rowCols)(a.keys, b.keys));
  let byPrefix: Map<string, Bucket[]> | null = null;
  /** The pivot rows under the first `keys.length` row field values `keys`, in key order. */
  const bucketsUnder = (keys: unknown[]): Bucket[] => {
    if (!byPrefix) {
      byPrefix = new Map();
      for (const b of sortedBuckets)
        for (let l = 0; l <= b.keys.length; l++) {
          const k = `${l}|${pathOf(b.keys.slice(0, l))}`;
          let list = byPrefix.get(k);
          if (!list) byPrefix.set(k, (list = []));
          list.push(b);
        }
    }
    return byPrefix.get(`${keys.length}|${pathOf(keys)}`) ?? [];
  };
  /** Column paths under the first column field values `keys`, in key order. */
  const pathsUnder = (keys: unknown[]): string[] =>
    columnPaths.filter(([, k]) => keys.every((v, i) => keyOf(v) === keyOf(k[i]))).map(([p]) => p);
  const placeRows = new Map<string, T[]>();
  const EMPTY: T[] = [];
  /** Source rows at a place; the same list for the same place, so `raw` remembers it. */
  const rowsAt = (rk: unknown[], ck: unknown[] | null): T[] => {
    if (ck && !ck.length) ck = null;
    const key = `${rk.length}|${pathOf(rk)}#${ck ? `${ck.length}|${pathOf(ck)}` : '*'}`;
    const known = placeRows.get(key);
    if (known) return known;
    const under = bucketsUnder(rk);
    let list: T[];
    if (!ck) list = under.length === 1 ? under[0].rows : under.flatMap((b) => b.rows);
    else if (ck.length === colCols.length && under.length === 1)
      list = under[0].cells.get(pathOf(ck)) ?? EMPTY;
    else {
      const paths = ck.length === colCols.length ? [pathOf(ck)] : pathsUnder(ck);
      list = [];
      for (const b of under)
        for (const p of paths) for (const r of b.cells.get(p) ?? EMPTY) list.push(r);
    }
    placeRows.set(key, list);
    return list;
  };
  /** The value at a place; null where no rows are (an item missing under a parent). */
  const valueAt = (vi: number, rk: unknown[], ck: unknown[] | null): number | null => {
    const list = rowsAt(rk, ck);
    return list.length ? numeric(raw(vi, list)) : null;
  };
  /** A field of the pivot by name or column id: which axis, which level. */
  const fieldAt = (name: string | undefined): { row: boolean; level: number } | null => {
    if (name === undefined)
      return rowCols.length
        ? { row: true, level: rowCols.length - 1 }
        : colCols.length
          ? { row: false, level: colCols.length - 1 }
          : null;
    let i = config.rows.indexOf(name);
    if (i < 0) i = rowCols.findIndex((c) => c.colId === name);
    if (i >= 0) return { row: true, level: i };
    i = (config.columns ?? []).indexOf(name);
    if (i < 0) i = colCols.findIndex((c) => c.colId === name);
    return i >= 0 ? { row: false, level: i } : null;
  };
  const itemMemo = new Map<string, unknown[]>();
  /** The items of a field under the same parent as `keys`, in the pivot's order. */
  const itemsOf = (row: boolean, level: number, keys: unknown[]): unknown[] => {
    const parent = keys.slice(0, level);
    const memoKey = `${row ? 'r' : 'c'}${level}|${pathOf(parent)}`;
    let items = itemMemo.get(memoKey);
    if (items) return items;
    const seen = new Set<string>();
    items = [];
    const take = (k: unknown[]) => {
      const id = keyOf(k[level]);
      if (!seen.has(id)) {
        seen.add(id);
        items!.push(k[level]);
      }
    };
    if (row) for (const b of bucketsUnder(parent)) take(b.keys);
    else
      for (const [, k] of columnPaths)
        if (parent.every((v, i) => keyOf(v) === keyOf(k[i]))) take(k);
    itemMemo.set(memoKey, items);
    return items;
  };
  /** The keys with the field's value at `level` replaced by `item`. */
  const swap = (keys: unknown[], level: number, item: unknown) => {
    const out = keys.slice();
    out[level] = item;
    return out;
  };
  const rankMemo = new Map<string, number[]>();
  /** A cell shown relative to other places (`spec.relative`), at row keys `rk` and column keys `ck`. */
  const relativeAt = (vi: number, rk: unknown[], ck: unknown[] | null): number | null => {
    const rel = values[vi].relative!;
    const v = valueAt(vi, rk, ck);
    switch (rel.kind) {
      case 'parentRow':
        return share(v, rk.length ? valueAt(vi, rk.slice(0, -1), ck) : v);
      case 'parentColumn':
        return share(v, ck ? valueAt(vi, rk, ck.length > 1 ? ck.slice(0, -1) : null) : v);
      case 'difference': {
        const at = fieldAt(rel.field);
        const keys = at ? (at.row ? rk : ck) : null;
        // a total over the field, or no such field: nothing to compare
        if (!at || !keys || at.level >= keys.length || v === null) return null;
        const own = keyOf(keys[at.level]);
        let item = rel.item;
        if (item === 'previous' || item === 'next') {
          const items = itemsOf(at.row, at.level, keys);
          const pos = items.findIndex((x) => keyOf(x) === own);
          const next = pos + (item === 'previous' ? -1 : 1);
          if (pos < 0 || next < 0 || next >= items.length) return null;
          item = items[next];
        } else if (keyOf(item) === own) return null;
        const base = at.row
          ? valueAt(vi, swap(rk, at.level, item), ck)
          : valueAt(vi, rk, swap(ck!, at.level, item));
        if (base === null) return null;
        return rel.percent ? (base === 0 ? null : (v - base) / base) : v - base;
      }
      case 'rank': {
        const at = fieldAt(rel.field);
        const keys = at ? (at.row ? rk : ck) : null;
        if (!at || !keys || at.level >= keys.length || v === null) return null;
        // every cell of the field's items, the other keys the same: once per such set
        const memoKey = `${at.row ? 'r' : 'c'}${at.level}|${pathOf(swap(rk, at.level, null))}#${
          ck ? pathOf(at.row ? ck : swap(ck, at.level, null)) : '*'
        }|${vi}`;
        let sorted = rankMemo.get(memoKey);
        if (!sorted) {
          sorted = [];
          for (const item of itemsOf(at.row, at.level, keys)) {
            const n = at.row
              ? valueAt(vi, swap(rk, at.level, item), ck)
              : valueAt(vi, rk, swap(ck!, at.level, item));
            if (n !== null) sorted.push(n);
          }
          sorted.sort((a, b) => a - b);
          rankMemo.set(memoKey, sorted);
        }
        // RANK: 1 + how many are better; ties share a rank
        const below = lowerBound(sorted, v);
        const above = sorted.length - upperBound(sorted, v);
        return 1 + (rel.ascending ? below : above);
      }
    }
  };

  const keysOf = (r: PivotRow): unknown[] => pivotMarks(r)[PIVOT_KEYS] ?? [];
  const rowFieldIds = rowCols.map((c) => c.colId);
  /**
   * How many row fields a total covers: the grid says which group it is; without that it is
   * the grand total, and grouped by other fields it is what the rows share.
   */
  const levelOf = (list: PivotRow[], context?: AggregateContext): number => {
    if (!context) return 0;
    const ids = context.groupColIds;
    if (ids.length < rowCols.length && ids.every((id, i) => id === rowFieldIds[i]))
      return ids.length;
    if (!list.length) return 0;
    const first = keysOf(list[0]);
    let n = Math.max(0, rowCols.length - 1);
    for (const r of list) {
      const k = keysOf(r);
      let i = 0;
      while (i < n && keyOf(k[i]) === keyOf(first[i])) i++;
      n = i;
    }
    return n;
  };

  // ------------------------------------------------ columns
  const cellId = (vi: number, path: string | null) => `pivot:${vi}:${path ?? '*'}`;
  const cellInfo = new Map<string, { vi: number; path: string | null }>();
  /** Source rows of the given pivot rows for a cell column. */
  const union = (list: PivotRow[], colId: string, whole: boolean): T[] => {
    const all: T[] = [];
    for (const r of list) {
      const part = whole
        ? pivotMarks<T>(r)[PIVOT_SOURCE]
        : pivotMarks<T>(r)[PIVOT_CELLS]?.get(colId);
      if (part) for (const x of part) all.push(x);
    }
    return all;
  };
  const valueDef = (vi: number, path: string | null, header: string): ColumnDef<PivotRow> => {
    const spec = values[vi];
    const colId = cellId(vi, path);
    cellInfo.set(colId, { vi, path });
    const counting = spec.agg === 'count';
    const src = spec.col?.def;
    const percent = isPercent(spec.showAs);
    const ranked = spec.relative?.kind === 'rank';
    const plain = !percent && !ranked && !spec.calc && !counting;
    const columnKeys = path === null ? null : (keysOfPath.get(path) ?? null);
    const memoRows = new WeakMap<object, Map<string, unknown>>();
    return {
      colId,
      header,
      type: 'number',
      width: 120,
      editable: false,
      numberFormat:
        spec.def.numberFormat ??
        (percent ? PERCENT : ranked ? WHOLE : plain ? src?.numberFormat : undefined),
      formatter:
        plain && src?.type === 'number' && !spec.def.numberFormat
          ? (src.formatter as ColumnDef<PivotRow>['formatter'])
          : undefined,
      valueGetter: (r) => r[colId],
      // subtotals and totals combine the source rows again: exact for avg, min, shares, …
      // (on a server they come with the rows: the name only marks the column as a total)
      aggregate: serverKeys
        ? typeof spec.agg === 'string'
          ? spec.agg
          : 'sum'
        : (_values, list, context) => {
            // relative show-as: the place of the group (its row keys), not just its rows
            const level = spec.relative ? levelOf(list, context) : 0;
            // the view asks again on every redraw, sort or expand: remember the answer for
            // the same pivot rows (rows of a new pivot are new objects, so they never match)
            const first = list[0] as object | undefined;
            const key = first
              ? `${level}|${list.map((r) => pivotMarks(r)[PIVOT_ID]).join('\u0001')}`
              : '';
            const seen = first ? memoRows.get(first) : undefined;
            if (seen?.has(key)) return seen.get(key);
            let v: unknown;
            if (spec.relative)
              v = relativeAt(vi, first ? keysOf(list[0]).slice(0, level) : [], columnKeys);
            else {
              // a running total of a group ends at the group's own total
              const cell = path === null ? union(list, colId, true) : union(list, colId, false);
              v =
                cell.length || counting
                  ? spec.showAs === 'runningTotal'
                    ? raw(vi, cell)
                    : shown(vi, cell, union(list, colId, true), path)
                  : null;
            }
            if (first) {
              let m = seen;
              if (!m) memoRows.set(first, (m = new Map()));
              m.set(key, v);
            }
            return v;
          },
    };
  };

  const rowDefs: ColumnDef<PivotRow>[] = rowCols.map((c, i) => ({
    colId: c.colId,
    header: c.header,
    type: c.type,
    width: Math.max(c.width, 120),
    pinned: 'left',
    editable: false,
    // pivot rows are not rows of the data: row-dependent options give the labels seen
    options: Array.isArray(c.def.options)
      ? c.def.options
      : c.dynamicOptions
        ? c.optionsFor()
        : undefined,
    numberFormat: c.def.numberFormat,
    dateFormat: c.def.dateFormat,
    formatter: c.def.formatter as ColumnDef<PivotRow>['formatter'],
    // a server may key the values by the names given in the config
    valueGetter: (r) => (r[c.colId] !== undefined ? r[c.colId] : r[config.rows[i]]),
  }));

  const valueDefs: ColumnDef<PivotRow>[] = [];
  const totalsWanted = config.rowTotals !== false && colCols.length > 0;
  if (!colCols.length) {
    shownValues.forEach((v) => valueDefs.push(valueDef(v.index, null, v.header)));
  } else if (shownValues.length) {
    // header groups: one level per column field; the values sit under the last one
    const single = shownValues.length === 1;
    const root: ColumnDef<PivotRow>[] = [];
    const groups = new Map<string, ColumnDef<PivotRow>>();
    for (const [path, keys] of columnPaths) {
      let siblings = root;
      const levels = single ? keys.length - 1 : keys.length;
      for (let i = 0; i < levels; i++) {
        const gid = pathOf(keys.slice(0, i + 1));
        let group = groups.get(gid);
        if (!group) {
          group = { header: label(colCols[i], keys[i]), children: [] };
          groups.set(gid, group);
          siblings.push(group);
        }
        siblings = group.children!;
      }
      if (single)
        siblings.push(valueDef(shownValues[0].index, path, label(colCols.at(-1)!, keys.at(-1))));
      else shownValues.forEach((v) => siblings.push(valueDef(v.index, path, v.header)));
    }
    if (totalsWanted) {
      if (single) root.push(valueDef(shownValues[0].index, null, text.total));
      else
        root.push({
          header: text.total,
          children: shownValues.map((v) => valueDef(v.index, null, v.header)),
        });
    }
    valueDefs.push(...(single ? [{ header: shownValues[0].header, children: root }] : root));
  }

  // ------------------------------------------------ rows
  const out: PivotRow[] = [];
  const sorted = [...buckets.entries()].sort((a, b) => byKeys(rowCols)(a[1].keys, b[1].keys));
  for (const [id, b] of sorted) {
    const row: PivotRow = {};
    rowCols.forEach((c, i) => (row[c.colId] = b.keys[i]));
    const cells = new Map<string, T[]>();
    for (const spec of shownValues) {
      const vi = spec.index;
      if (colCols.length) {
        for (const [path] of columnPaths) {
          const list = b.cells.get(path);
          if (!list) continue;
          const colId = cellId(vi, path);
          cells.set(colId, list);
          row[colId] = spec.relative
            ? relativeAt(vi, b.keys, keysOfPath.get(path) ?? null)
            : shown(vi, list, b.rows, path);
        }
      }
      if (!colCols.length || totalsWanted) {
        const colId = cellId(vi, null);
        cells.set(colId, b.rows);
        row[colId] = spec.relative ? relativeAt(vi, b.keys, null) : shown(vi, b.rows, b.rows, null);
      }
    }
    Object.defineProperty(row, PIVOT_CELLS, { value: cells });
    Object.defineProperty(row, PIVOT_SOURCE, { value: b.rows });
    Object.defineProperty(row, PIVOT_ID, { value: id || '(all)' });
    Object.defineProperty(row, PIVOT_KEYS, { value: b.keys });
    out.push(row);
  }

  // running totals: down the rows in key order, starting again in each group of rows
  const running = shownValues.filter((v) => v.showAs === 'runningTotal');
  if (running.length) {
    const paths: Array<string | null> = colCols.length ? columnPaths.map(([p]) => p) : [];
    if (!colCols.length || totalsWanted) paths.push(null);
    for (const spec of running)
      for (const path of paths) {
        const colId = cellId(spec.index, path);
        let group = '';
        let acc: number | null = null;
        sorted.forEach(([, b], i) => {
          const parent = pathOf(b.keys.slice(0, -1));
          if (parent !== group) {
            group = parent;
            acc = null;
          }
          const n = numeric(out[i][colId]);
          if (n !== null) acc = (acc ?? 0) + n;
          out[i][colId] = acc;
        });
      }
  }

  const totals: Record<string, unknown> = {};
  const leaves = (defs: ColumnDef<PivotRow>[]): ColumnDef<PivotRow>[] =>
    defs.flatMap((d) => (d.children ? leaves(d.children) : [d]));
  for (const d of leaves(valueDefs)) {
    if (config.grandTotals !== false && !serverKeys)
      totals[d.colId!] = (d.aggregate as AggregateFn<PivotRow>)([], out);
  }

  if (config.grandTotals === false) for (const d of leaves(valueDefs)) delete d.aggregate;

  const meta: PivotMeta<T> = {
    rowFields: rowCols.map((c) => c.colId),
    cell(colId) {
      const info = cellInfo.get(colId);
      if (!info) return undefined;
      return {
        value: values[info.vi].def,
        valueIndex: info.vi,
        columnKeys: info.path === null ? null : (keysOfPath.get(info.path) ?? null),
      };
    },
    rows(colId, pivotRows) {
      const info = cellInfo.get(colId);
      if (!info) return pivotRows ? union(pivotRows, colId, true) : [...rows];
      if (!pivotRows)
        return info.path === null ? [...rows] : [...(columnRows.get(info.path) ?? [])];
      return union(pivotRows, colId, info.path === null);
    },
  };
  const result: PivotResult = {
    columns: [...rowDefs, ...valueDefs],
    rows: out,
    totals,
    groupBy: rowCols.slice(0, -1).map((c) => c.colId),
  };
  Object.defineProperty(result, PIVOT_META, { value: meta });
  return result;
}

// ------------------------------------------------------------------ on the server

/** A date as its calendar day (`'2026-01-01'`); other values as they are. */
function dayOf(v: unknown): unknown {
  if (isBlank(v)) return v;
  const d = v instanceof Date ? v : typeof v === 'string' ? toDate(v) : null;
  return d && !Number.isNaN(d.getTime()) ? toDateInputValue(d) : v;
}

/**
 * A column of a field as a server answers it. Date interval keys are their calendar day
 * (`'2026-01-01'`): the same text in every time zone, where a `Date` goes over JSON as the
 * instant of the server's midnight, a day earlier for a browser west of it.
 */
function wireColumn<T>(name: string): Column<T> {
  const col = fieldColumn<T>(name);
  if (!isDateIntervalName(name)) return col;
  return new Column<T>({ ...col.def, valueGetter: (row) => dayOf(col.getValue(row)) }, name, []);
}

/** A key the grid sent, read as the server's own keys: dates of an interval as their day. */
const wireKey = (name: string | undefined, v: unknown): unknown =>
  name !== undefined && isDateIntervalName(name) ? dayOf(v) : v;

/** JSON with the keys of objects in order: the same text for the same query. */
function stableText(v: unknown): string {
  if (v instanceof Date) return JSON.stringify(v.toISOString());
  if (Array.isArray(v)) return `[${v.map(stableText).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableText(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/** What a `PivotCache` keeps of one query: the pivot built, and the levels cut from it. */
interface CachedPivot {
  result: PivotResult;
  pivotKeys: unknown[][];
  /** Rows of a level, sorted: by `groupKeys` and `sort`. */
  views: Map<string, PivotRow[]>;
}

/** Levels kept per query (each a sort of one group's rows). */
const MAX_VIEWS = 64;

/** `new PivotCache(options)`. */
export interface PivotCacheOptions {
  /**
   * Queries kept (pivot settings and filters), the least recently used dropped first.
   * @defaultValue 20
   */
  size?: number;
}

interface CacheState {
  max: number;
  entries: Map<string, CachedPivot>;
  version: unknown;
}
const cacheStates = new WeakMap<PivotCache, CacheState>();

/**
 * Keeps the pivots `serverPivot` builds, one per query (the request's `pivot`, filters and
 * quick filter), so the requests of one view (blocks as the grid scrolls, groups as they
 * open, other sorts) build it once. The rows are not watched: pass a `version` that changes
 * with them, or call `clear()`. One cache per set of rows and aggregate registry.
 */
export class PivotCache {
  constructor(options: PivotCacheOptions = {}) {
    cacheStates.set(this, {
      max: Math.max(1, Math.floor(options.size ?? 20)),
      entries: new Map(),
      version: undefined,
    });
  }

  /** Queries held now. */
  get size(): number {
    return cacheStates.get(this)!.entries.size;
  }

  /** Drops every pivot kept: the rows changed. */
  clear(): void {
    cacheStates.get(this)!.entries.clear();
  }
}

/** The cached pivot of a query, built when missing; a new `version` drops the others. */
function cached(
  cache: PivotCache,
  key: string,
  version: unknown,
  build: () => CachedPivot,
): CachedPivot {
  const st = cacheStates.get(cache)!;
  if (version !== undefined && version !== st.version) {
    st.entries.clear();
    st.version = version;
  }
  let entry = st.entries.get(key);
  if (entry) {
    // most recently used last
    st.entries.delete(key);
    st.entries.set(key, entry);
    return entry;
  }
  entry = build();
  st.entries.set(key, entry);
  while (st.entries.size > st.max) st.entries.delete(st.entries.keys().next().value!);
  return entry;
}

/** `serverPivot` options. */
export interface ServerPivotOptions {
  /** Keeps the pivot of each query between requests (`new PivotCache()`). Default none. */
  cache?: PivotCache;
  /**
   * The version of the rows, with `cache`: a new one drops what the cache holds. Change it
   * when the rows change (a counter, an updated-at time).
   */
  version?: string | number;
}

/**
 * Answers a data source request in pivot mode from rows held in memory: the server side of
 * `setPivot` with `dataSource` (also a model of what an SQL version returns). It builds the
 * pivot as the grid does in memory, so `showAs`, calculated values (as expressions) and the
 * subtotals of group levels come out the same; a request with `pivotDrillDown` is answered
 * with the source rows behind the cell (`serverPivotDrillDown`). Sorts by `params.sort`;
 * filters on pivot columns are left to you. Keys of date intervals (`'orderDate:month'`) are
 * sent as their day (`'2026-01-01'`). With `options.cache`, the pivot of a query is built
 * once for all its requests.
 */
export function serverPivot<T = RowData>(
  rows: T[],
  params: DataSourceParams,
  registry: Record<string, AggregateFn<unknown>> = aggregates,
  options: ServerPivotOptions = {},
): DataSourceResult<PivotRow> {
  const p = params.pivot;
  if (!p) throw new Error('[gridnova] serverPivot: the request has no pivot');
  if (params.pivotDrillDown)
    return serverPivotDrillDown(rows, params) as unknown as DataSourceResult<PivotRow>;
  const build = (): CachedPivot => {
    const config: PivotConfig<T> = {
      rows: p.rows,
      columns: p.columns,
      values: p.values.map((v) => wireValue<T>(v)),
      rowTotals: p.rowTotals,
    };
    // the whole pivot, as in memory: shares, running totals, ranks and differences read
    // other places of it, so a group level cannot be worked out from its own rows alone
    const result = buildPivot(rows, config, wireColumn<T>, registry);
    // every column key of the whole table, so columns do not change between groups
    const colCols = p.columns.map((n) => wireColumn<T>(n));
    const keys = new Map<string, unknown[]>();
    if (colCols.length)
      for (const r of rows) {
        const k = colCols.map((c) => c.getValue(r));
        const path = pathOf(k);
        if (!keys.has(path)) keys.set(path, k);
      }
    const pivotKeys = [...keys.values()].sort((a, b) => {
      for (let i = 0; i < a.length; i++) {
        // date intervals are dates: in time order, not by their text
        const d = compareValues(a[i], b[i], colCols[i].def.type);
        if (d) return d;
      }
      return 0;
    });
    return { result, pivotKeys, views: new Map() };
  };
  const entry = options.cache
    ? cached(
        options.cache,
        stableText({
          pivot: p,
          filter: params.filter,
          quickFilter: params.quickFilter,
          advancedFilter: params.advancedFilter,
        }),
        options.version,
        build,
      )
    : build();

  const viewKey = stableText([params.groupKeys, params.sort]);
  let out = entry.views.get(viewKey);
  if (!out) {
    out = levelRows(entry.result, params);
    entry.views.set(viewKey, out);
    if (entry.views.size > MAX_VIEWS) entry.views.delete(entry.views.keys().next().value!);
  }
  return {
    rows: out.slice(params.startRow, params.endRow),
    rowCount: out.length,
    totals: params.groupKeys.length === 0 ? { ...entry.result.totals } : undefined,
    pivotKeys: entry.pivotKeys.map((k) => [...k]),
  };
}

/** A value as the server builds it: a fixed date item of a `differenceFrom` as its day. */
function wireValue<T>(v: ServerPivotValue): PivotValue<T> {
  const s = v.showAs;
  if (s && typeof s === 'object' && 'differenceFrom' in s) {
    const item = s.item;
    if (item !== undefined && item !== 'previous' && item !== 'next')
      return { ...v, showAs: { ...s, item: wireKey(s.differenceFrom, item) } } as PivotValue<T>;
  }
  return v as PivotValue<T>;
}

/** The rows of the level `params.groupKeys` asks for, sorted by `params.sort`. */
function levelRows(result: PivotResult, params: DataSourceParams): PivotRow[] {
  const p = params.pivot!;
  const level = params.groupKeys.length;
  const rowIds = pivotMetaOf(result)!.rowFields;
  const groupKeys = params.groupKeys.map((g, i) => keyOf(wireKey(p.rows[i], g)));
  const under = result.rows.filter((r) => {
    const k = pivotMarks(r)[PIVOT_KEYS]!;
    return groupKeys.every((g, i) => keyOf(k[i]) === g);
  });

  let out: PivotRow[];
  if (level < p.rows.length - 1) {
    // a group level: one row per group, with the subtotals the grid's grouping would give
    const groups = new Map<string, { keys: unknown[]; list: PivotRow[] }>();
    for (const r of under) {
      const keys = pivotMarks(r)[PIVOT_KEYS]!.slice(0, level + 1);

      const id = pathOf(keys);
      let g = groups.get(id);
      if (!g) groups.set(id, (g = { keys, list: [] }));
      g.list.push(r);
    }
    const leaves = (defs: ColumnDef<PivotRow>[]): ColumnDef<PivotRow>[] =>
      defs.flatMap((d) => (d.children ? leaves(d.children) : [d]));
    const valueDefs = leaves(result.columns).filter((d) => typeof d.aggregate === 'function');
    out = [...groups.values()].map(({ keys, list }) => {
      const row: PivotRow = {};
      keys.forEach((k, i) => (row[rowIds[i]] = k));
      const context = { groupColIds: rowIds.slice(0, level + 1), groupKeys: keys };
      for (const d of valueDefs)
        row[d.colId!] = (d.aggregate as AggregateFn<PivotRow>)([], list, context);
      return row;
    });
  } else out = under;

  if (params.sort.length) {
    out = [...out].sort((a, b) => {
      for (const s of params.sort) {
        const d = compareValues(a[s.colId], b[s.colId], undefined) * (s.dir === 'desc' ? -1 : 1);
        if (d) return d;
      }
      return 0;
    });
  }
  return out;
}

/**
 * Answers a pivot drill-down request (`params.pivotDrillDown`) from rows held in memory: the
 * rows whose row and column fields have the cell's keys, sorted by `params.sort` and cut to
 * `startRow`–`endRow`. Filters (`params.filter`) are left to you, as for plain requests.
 */
export function serverPivotDrillDown<T = RowData>(
  rows: T[],
  params: DataSourceParams,
): DataSourceResult<T> {
  const p = params.pivot;
  const cell = params.pivotDrillDown;
  if (!p || !cell)
    throw new Error('[gridnova] serverPivotDrillDown: the request has no drill-down');
  const rowCols = p.rows.map((n) => wireColumn<T>(n));
  const colCols = p.columns.map((n) => wireColumn<T>(n));
  // keys that went through JSON are text: compare as the pivot's ids do, dates by their day
  const has = (cols: Column<T>[], names: string[], keys: unknown[], r: T) =>
    keys.every(
      (k, i) => i >= cols.length || keyOf(cols[i].getValue(r)) === keyOf(wireKey(names[i], k)),
    );
  let out = rows.filter(
    (r) =>
      has(rowCols, p.rows, cell.rowKeys, r) &&
      (!cell.columnKeys || has(colCols, p.columns, cell.columnKeys, r)),
  );
  if (params.sort.length) {
    const cols = params.sort.map((s) => fieldColumn<T>(s.colId));
    out = [...out].sort((a, b) => {
      for (let i = 0; i < cols.length; i++) {
        const c = cols[i];
        const d =
          compareValues(c.getValue(a), c.getValue(b), undefined) *
          (params.sort[i].dir === 'desc' ? -1 : 1);
        if (d) return d;
      }
      return 0;
    });
  }
  return { rows: out.slice(params.startRow, params.endRow), rowCount: out.length };
}
