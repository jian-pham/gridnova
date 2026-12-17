/* eslint-disable @typescript-eslint/no-explicit-any */
import type {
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
} from '../types';
import { Column } from './ColumnModel';
import { aggregates, runAggregate } from './aggregate';
import { DEFAULT_INTERVAL_CONTEXT, intervalColumn, parseIntervalName } from './dateInterval';
import { compareValues, isBlank, toNumber } from '../utils/value';

/** Source rows behind each cell of a pivot row, keyed by column id (for exact subtotals). */
export const PIVOT_CELLS = Symbol('gridnova.pivotCells');
/** Source rows behind a whole pivot row, over every `columns` value. */
export const PIVOT_SOURCE = Symbol('gridnova.pivotSource');
/** Stable id of a pivot row, built from its row field values. */
export const PIVOT_ID = Symbol('gridnova.pivotId');
/** What a pivot result knows beyond its data: for drill-down. Not enumerable. */
export const PIVOT_META = Symbol('gridnova.pivotMeta');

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

interface ValueSpec<T> {
  index: number;
  /** Name for `calculate` of other values. */
  id: string;
  def: PivotValue<T>;
  col?: Column<T>;
  agg?: string | AggregateFn<T>;
  calc?: PivotValue<T>['calculate'];
  header: string;
  showAs?: PivotShowAs;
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
const numeric = (v: unknown): number | null => (typeof v === 'number' ? v : toNumber(v as any));

/** `part / whole`, blank when either is blank or the whole is 0. */
const share = (part: unknown, whole: unknown): number | null => {
  const a = numeric(part);
  const b = numeric(whole);
  return a === null || b === null || b === 0 ? null : a / b;
};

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
  registry: Record<string, AggregateFn<any>>,
  text: PivotText = DEFAULT_TEXT,
  locale?: string,
  /** Server pivot: the column keys from the server. Only the columns are built then. */
  serverKeys?: unknown[][],
): PivotResult {
  const colFor = (name: string) => resolve(name) ?? fieldColumn<T>(name);
  const rowCols = config.rows.map(colFor);
  const colCols = (config.columns ?? []).map(colFor);
  const values: ValueSpec<T>[] = config.values.map((v, index) => {
    const def: PivotValue<T> = typeof v === 'string' ? { field: v } : v;
    const id = def.id ?? def.field ?? `value${index}`;
    const base = { index, id, def, showAs: def.showAs, hidden: !!def.hidden };
    if (def.calculate) return { ...base, calc: def.calculate, header: def.header ?? id };
    const col = colFor(def.field ?? '');
    const agg = def.aggregate ?? (col.type === 'number' ? 'sum' : 'count');
    const aggName = typeof agg === 'string' ? text.aggregate(agg) : text.aggregate('value');
    return { ...base, col, agg, header: def.header ?? text.value(aggName, col.header) };
  });
  const shownValues = values.filter((v) => !v.hidden);
  const rows = config.filter ? source.filter(config.filter) : source;
  const label = (col: Column<T>, v: unknown) =>
    isBlank(v) ? text.blank : col.format(v, { value: v } as any, locale);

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

  // ------------------------------------------------ columns
  const cellId = (vi: number, path: string | null) => `pivot:${vi}:${path ?? '*'}`;
  const cellInfo = new Map<string, { vi: number; path: string | null }>();
  /** Source rows of the given pivot rows for a cell column. */
  const union = (list: PivotRow[], colId: string, whole: boolean): T[] => {
    const all: T[] = [];
    for (const r of list) {
      const part = whole
        ? ((r as any)[PIVOT_SOURCE] as T[] | undefined)
        : ((r as any)[PIVOT_CELLS]?.get(colId) as T[] | undefined);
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
    const percent = !!spec.showAs && spec.showAs !== 'runningTotal';
    const plain = !percent && !spec.calc && !counting;
    const memoRows = new WeakMap<object, Map<string, unknown>>();
    return {
      colId,
      header,
      type: 'number',
      width: 120,
      editable: false,
      numberFormat:
        spec.def.numberFormat ?? (percent ? PERCENT : plain ? src?.numberFormat : undefined),
      formatter:
        plain && src?.type === 'number' && !spec.def.numberFormat
          ? (src.formatter as any)
          : undefined,
      valueGetter: (r) => r[colId],
      // subtotals and totals combine the source rows again: exact for avg, min, shares, …
      // (on a server they come with the rows: the name only marks the column as a total)
      aggregate: serverKeys
        ? typeof spec.agg === 'string'
          ? spec.agg
          : 'sum'
        : (_values, list) => {
            // the view asks again on every redraw, sort or expand: remember the answer for
            // the same pivot rows (rows of a new pivot are new objects, so they never match)
            const first = list[0] as object | undefined;
            const key = first ? list.map((r) => (r as any)[PIVOT_ID]).join('\u0001') : '';
            const seen = first ? memoRows.get(first) : undefined;
            if (seen?.has(key)) return seen.get(key);
            // a running total of a group ends at the group's own total
            const cell = path === null ? union(list, colId, true) : union(list, colId, false);
            const v =
              cell.length || counting
                ? spec.showAs === 'runningTotal'
                  ? raw(vi, cell)
                  : shown(vi, cell, union(list, colId, true), path)
                : null;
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
    formatter: c.def.formatter as any,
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
          row[colId] = shown(vi, list, b.rows, path);
        }
      }
      if (!colCols.length || totalsWanted) {
        const colId = cellId(vi, null);
        cells.set(colId, b.rows);
        row[colId] = shown(vi, b.rows, b.rows, null);
      }
    }
    Object.defineProperty(row, PIVOT_CELLS, { value: cells });
    Object.defineProperty(row, PIVOT_SOURCE, { value: b.rows });
    Object.defineProperty(row, PIVOT_ID, { value: id || '(all)' });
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

/**
 * Answers a data source request in pivot mode from rows held in memory: the server side of
 * `setPivot` with `dataSource` (also a model of what an SQL version returns). Sorts by
 * `params.sort`; filters on pivot columns are left to you.
 */
export function serverPivot<T = RowData>(
  rows: T[],
  params: DataSourceParams,
  registry: Record<string, AggregateFn<any>> = aggregates,
): DataSourceResult<PivotRow> {
  const p = params.pivot;
  if (!p) throw new Error('[gridnova] serverPivot: the request has no pivot');
  const field = (name: string) => fieldColumn<T>(name);
  const level = params.groupKeys.length;
  const groupCols = p.rows.slice(0, level).map(field);
  const mine = rows.filter((r) =>
    groupCols.every((c, i) => keyOf(c.getValue(r)) === keyOf(params.groupKeys[i])),
  );
  const config: PivotConfig<T> = {
    rows: p.rows.slice(0, level + 1),
    columns: p.columns,
    values: p.values,
    rowTotals: p.rowTotals,
  };
  const none = () => undefined;
  const result = buildPivot(mine, config, none, registry);

  // every column key of the whole table, so columns do not change between groups
  const colCols = p.columns.map(field);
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

  let out = result.rows;
  if (params.sort.length) {
    out = [...out].sort((a, b) => {
      for (const s of params.sort) {
        const d = compareValues(a[s.colId], b[s.colId], undefined) * (s.dir === 'desc' ? -1 : 1);
        if (d) return d;
      }
      return 0;
    });
  }
  const totals =
    level === 0
      ? { ...buildPivot(rows, { ...config, rows: [] }, none, registry).rows[0] }
      : undefined;
  return {
    rows: out.slice(params.startRow, params.endRow),
    rowCount: out.length,
    totals,
    pivotKeys,
  };
}
