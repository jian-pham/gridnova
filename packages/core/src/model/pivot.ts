/* eslint-disable @typescript-eslint/no-explicit-any */
import type {
  AggregateFn,
  ColumnDef,
  DataSourceParams,
  DataSourceResult,
  PivotConfig,
  PivotResult,
  PivotRow,
  PivotValue,
  RowData,
} from '../types';
import { Column } from './ColumnModel';
import { aggregates, runAggregate } from './aggregate';
import { compareValues, isBlank } from '../utils/value';

/** Source rows behind each cell of a pivot row, keyed by column id (for exact subtotals). */
export const PIVOT_CELLS = Symbol('gridnova.pivotCells');
/** Stable id of a pivot row, built from its row field values. */
export const PIVOT_ID = Symbol('gridnova.pivotId');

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

interface ValueSpec<T> {
  col: Column<T>;
  agg: string | AggregateFn<T>;
  header: string;
}

/** Id of a generated pivot column: value index and the `columns` values (null: the total). */
export function pivotCellId(valueIndex: number, keys: unknown[] | null): string {
  return `pivot:${valueIndex}:${keys ? pathOf(keys) : '*'}`;
}

const keyOf = (v: unknown) => (isBlank(v) ? '' : v instanceof Date ? v.toISOString() : String(v));
const pathOf = (values: unknown[]) => values.map((v) => encodeURIComponent(keyOf(v))).join('/');

/**
 * Builds a pivot of `source` rows. `resolve` finds a column by id or field (formula columns
 * work out as usual); unknown names read the field as is.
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
  const colFor = (name: string) => resolve(name) ?? new Column<T>({ field: name }, name, []);
  const rowCols = config.rows.map(colFor);
  const colCols = (config.columns ?? []).map(colFor);
  const values: ValueSpec<T>[] = config.values.map((v) => {
    const spec: PivotValue<T> = typeof v === 'string' ? { field: v } : v;
    const col = colFor(spec.field);
    const agg = spec.aggregate ?? (col.type === 'number' ? 'sum' : 'count');
    const aggName = typeof agg === 'string' ? text.aggregate(agg) : text.aggregate('value');
    return { col, agg, header: spec.header ?? text.value(aggName, col.header) };
  });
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

  // ------------------------------------------------ columns
  const cellId = (vi: number, path: string | null) => `pivot:${vi}:${path ?? '*'}`;
  const work = (spec: ValueSpec<T>, list: T[]) =>
    runAggregate(
      spec.agg,
      list.map((r) => spec.col.getValue(r)),
      list,
      registry,
    );
  const valueDef = (vi: number, path: string | null, header: string): ColumnDef<PivotRow> => {
    const spec = values[vi];
    const colId = cellId(vi, path);
    const counting = spec.agg === 'count';
    const src = spec.col.def;
    const memo = new WeakMap<object, Map<string, unknown>>();
    return {
      colId,
      header,
      type: 'number',
      width: 120,
      editable: false,
      numberFormat: counting ? undefined : src.numberFormat,
      formatter: counting || src.type !== 'number' ? undefined : (src.formatter as any),
      valueGetter: (r) => r[colId],
      // subtotals and totals combine the source rows again: exact for avg, min, …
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
            const seen = first ? memo.get(first) : undefined;
            if (seen?.has(key)) return seen.get(key);
            const all: T[] = [];
            for (const r of list) {
              const part = (r as any)[PIVOT_CELLS]?.get(colId) as T[] | undefined;
              if (part) for (const x of part) all.push(x);
            }
            const v = all.length || counting ? work(spec, all) : null;
            if (first) {
              let m = seen;
              if (!m) memo.set(first, (m = new Map()));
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
    values.forEach((v, vi) => valueDefs.push(valueDef(vi, null, v.header)));
  } else {
    // header groups: one level per column field; the values sit under the last one
    const single = values.length === 1;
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
      if (single) siblings.push(valueDef(0, path, label(colCols.at(-1)!, keys.at(-1))));
      else values.forEach((v, vi) => siblings.push(valueDef(vi, path, v.header)));
    }
    if (totalsWanted) {
      if (single) root.push(valueDef(0, null, text.total));
      else
        root.push({
          header: text.total,
          children: values.map((v, vi) => valueDef(vi, null, v.header)),
        });
    }
    valueDefs.push(...(single ? [{ header: values[0].header, children: root }] : root));
  }

  // ------------------------------------------------ rows
  const out: PivotRow[] = [];
  const sorted = [...buckets.entries()].sort((a, b) => byKeys(rowCols)(a[1].keys, b[1].keys));
  for (const [id, b] of sorted) {
    const row: PivotRow = {};
    rowCols.forEach((c, i) => (row[c.colId] = b.keys[i]));
    const cells = new Map<string, T[]>();
    values.forEach((spec, vi) => {
      if (colCols.length) {
        for (const [path] of columnPaths) {
          const list = b.cells.get(path);
          if (!list) continue;
          const colId = cellId(vi, path);
          cells.set(colId, list);
          row[colId] = work(spec, list);
        }
      }
      if (!colCols.length || totalsWanted) {
        const colId = cellId(vi, null);
        cells.set(colId, b.rows);
        row[colId] = work(spec, b.rows);
      }
    });
    Object.defineProperty(row, PIVOT_CELLS, { value: cells });
    Object.defineProperty(row, PIVOT_ID, { value: id || '(all)' });
    out.push(row);
  }

  const totals: Record<string, unknown> = {};
  const leaves = (defs: ColumnDef<PivotRow>[]): ColumnDef<PivotRow>[] =>
    defs.flatMap((d) => (d.children ? leaves(d.children) : [d]));
  for (const d of leaves(valueDefs)) {
    if (config.grandTotals !== false && !serverKeys)
      totals[d.colId!] = (d.aggregate as AggregateFn<PivotRow>)([], out);
  }

  if (config.grandTotals === false) for (const d of leaves(valueDefs)) delete d.aggregate;

  return {
    columns: [...rowDefs, ...valueDefs],
    rows: out,
    totals,
    groupBy: rowCols.slice(0, -1).map((c) => c.colId),
  };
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
  const field = (name: string) => new Column<T>({ field: name }, name, []);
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
      const d = compareValues(a[i], b[i], undefined);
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
