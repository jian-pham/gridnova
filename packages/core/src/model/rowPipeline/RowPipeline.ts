// The row pipeline: what RowModel shows of its rows. Filters, sorts, groups and flattens them,
// and for a push of a few changed rows moves just those rows (moveChanged, moveGrouped)
// instead of running every stage again. It keeps what a pass needs for the next one here;
// the rows themselves, their tree and the open group rows are the RowModel's.
import type { FilterModel, RowNode } from '../../types';
import type { Column } from '../ColumnModel';
import type { RowModel } from '../RowModel';
import { ColumnTotals, computeAggregates, keptNumbers, TOTALS_CACHE_SIZE } from '../aggregate';
import { matches, matchesAdvanced, pruneAdvanced } from '../filter';
import { compareValues, isBlank } from '../../utils/value';
import { numberLike, sortNodes, sortOrder, type Sorter } from '../sort';
import {
  MOVE_LIMIT,
  type ChangedRows,
  type GroupEntry,
  type GroupRecord,
  type Grouped,
  type MovedRows,
  type Passed,
  type PipelineInput,
  type PipelineResult,
  type Sorted,
} from './types';
import { findSorted, lowerBound, placeSorted, rebuild, replace } from './sortedList';
import { bucketKey, grandContext, groupContext, grandTotalNode } from './groups';

/** Works out the rows a RowModel shows (`RowModel.compute`). */
export class RowPipeline<T> {
  /** What the last flat filter pass saw, and the rows that passed it. */
  private lastFilter: Passed<T> | null = null;
  /** The last flat sorted list, reused while rows, filters and sort are unchanged (e.g. ungrouping). */
  private lastSorted: Sorted<T> | null = null;
  /** Set by `noteChanged`, taken by the next pass. */
  changed: ChangedRows<T> | null = null;
  /** The kept column numbers behind the last flat totals of a push (`movedTotals`). */
  columnTotals: {
    key: string;
    cols: Column<T>[];
    aggregates: unknown;
    size: number;
    totals: ColumnTotals<T>;
  } | null = null;
  /** The groups of the last grouped pass of a push, kept for the next push (`moveGrouped`). */
  grouped: Grouped<T> | null = null;
  /** The last flat totals: a new sort of the same rows keeps them. */
  private lastTotals: {
    key: string;
    cols: Column<T>[];
    aggregates: unknown;
    totals: Record<string, unknown>;
  } | null = null;

  /** 1, 2, 3, … as long as the last flat list: the same for every pass over as many rows. */
  private numbers: number[] = [];

  constructor(private readonly rows: RowModel<T>) {}

  compute(input: PipelineInput<T>): PipelineResult<T> {
    const { columns } = input;
    const filters = Object.entries(input.filter)
      .map(([colId, cond]) => ({ col: columns.get(colId), cond }))
      .filter((f): f is { col: Column<T>; cond: FilterModel[string] } => !!f.col && !!f.cond);
    const quick = input.quickFilter.trim().toLowerCase().split(/\s+/).filter(Boolean);
    // what the user sees, with columns `responsive` hid for lack of room
    const quickCols = columns.shown.filter((c) => c.isData);
    const groupCols = this.rows.tree
      ? []
      : input.groupBy.map((g) => columns.find(g)).filter((c): c is Column<T> => !!c);
    // with groupAggFiltering, filters on aggregated columns test groups (like SQL HAVING),
    // the others test rows (like WHERE)
    const groupFilters =
      input.groupAggFiltering && groupCols.length ? filters.filter((f) => f.col.def.aggregate) : [];
    const rowFilters = groupFilters.length
      ? filters.filter((f) => !groupFilters.includes(f))
      : filters;
    // the advanced filter always tests rows (WHERE), also with groupAggFiltering
    const advanced = pruneAdvanced(input.advancedFilter, (c) => !!columns.get(c.colId));

    const hidden = input.hidden?.size ? input.hidden : null;
    const passes = (n: RowNode<T>): boolean => {
      if (input.hideDeleted && n.state === 'deleted') return false;
      if (hidden?.has(n.id)) return false;
      for (const { col, cond } of rowFilters) {
        if (!matches(col, col.getValue(n.data), cond, () => input.textOf(col, n))) return false;
      }
      if (
        advanced &&
        !matchesAdvanced(advanced, (c) => {
          const col = columns.get(c.colId)!;
          return matches(col, col.getValue(n.data), c, () => input.textOf(col, n));
        })
      )
        return false;
      if (quick.length) {
        const text = input.quickTextOf
          ? input.quickTextOf(n, quickCols)
          : quickCols
              .map((c) => input.textOf(c, n))
              .join('\u0001')
              .toLowerCase();
        if (!quick.every((q) => text.includes(q))) return false;
      }
      return true;
    };

    const sorters = input.sort
      .map((s) => ({ col: columns.get(s.colId), dir: s.dir === 'desc' ? -1 : 1 }))
      .filter((s): s is { col: Column<T>; dir: number } => !!s.col);
    const sortList = (list: RowNode<T>[]) => sortNodes(list, sorters);
    const filterActive = filters.length > 0 || quick.length > 0 || !!advanced;

    let rows: RowNode<T>[] = [];
    let leaves: RowNode<T>[] = [];
    // set by the flat path, which knows them without reading every row again
    let rowNumbers: number[] | null = null;
    let totals: Record<string, unknown> | null = null;
    // totals do not depend on order; reading rows in data order is much faster than sorted order
    let totalSource: RowNode<T>[] | null = null;

    // kept for one pass to the next only by the pushes that use them
    const lastGrouped = this.grouped;
    this.grouped = null;
    const cacheSize = input.totalsCacheSize ?? TOTALS_CACHE_SIZE;
    if (this.rows.tree) {
      this.columnTotals = null;
      // a node is shown if it or one of its descendants passes; matching branches open up
      const visible = new Map<RowNode<T>, RowNode<T>[]>();
      const keep = (n: RowNode<T>): boolean => {
        if (hidden?.has(n.id)) return false; // a hidden parent hides its children too
        const kids = (n.children ?? []).filter(keep);
        const self = passes(n);
        if (self || kids.length) {
          visible.set(n, kids);
          return true;
        }
        return false;
      };
      const top = this.rows.roots.filter(keep);
      if (this.rows.tree.aggregateParents) {
        const aggCols = columns.all.filter((c) => c.def.aggregate);
        // totals of the leaf rows under each parent; the footer counts leaves only
        const below = (n: RowNode<T>): RowNode<T>[] => {
          const kids = visible.get(n);
          if (!kids?.length || !n.children?.length) {
            n.aggregates = undefined;
            return n.state !== 'deleted' && passes(n) ? [n] : [];
          }
          const list: RowNode<T>[] = [];
          for (const k of kids) for (const x of below(k)) list.push(x);
          if (aggCols.length) {
            const out: Record<string, unknown> = {};
            computeAggregates(aggCols, list, input.aggregates, out);
            n.aggregates = out;
          } else n.aggregates = undefined;
          return list;
        };
        const all: RowNode<T>[] = [];
        for (const n of top) for (const x of below(n)) all.push(x);
        totalSource = all;
      }
      const flatten = (list: RowNode<T>[]) => {
        for (const n of sortList(list)) {
          rows.push(n);
          if (n.state !== 'deleted' && passes(n)) leaves.push(n);
          const kids = visible.get(n) ?? [];
          const open = n.expanded || (filterActive && kids.length > 0);
          if (open && kids.length) flatten(kids);
          else if (!open) collectLeaves(kids);
          else if (n.expanded && !n.children?.length) {
            const stand = input.standIn?.(n);
            if (stand) rows.push(stand);
          }
        }
      };
      const collectLeaves = (list: RowNode<T>[]) => {
        for (const n of list) {
          if (n.state !== 'deleted' && passes(n)) leaves.push(n);
          collectLeaves(visible.get(n) ?? []);
        }
      };
      flatten(top);
    } else {
      const changed = this.changed;
      this.changed = null;
      // Typing more of a search only removes rows: when nothing else changed since the
      // last pass, filter what passed last time instead of every row.
      const rest = [
        input.hideDeleted,
        hidden ? (input.hiddenVersion ?? -1) : 0,
        JSON.stringify(input.filter),
        advanced ? JSON.stringify(advanced) : '',
        quickCols.map((c) => c.colId).join(','),
        groupFilters.map((f) => f.col.colId).join(','),
      ].join('|');
      const key = `${this.rows.dataVersion}|${rest}`;
      const sortRest = `${rest}|${quick.join(' ')}|${JSON.stringify(input.sort)}`;
      // nothing to test: a copy is much cheaper than calling `passes` a million times
      const plain = !filterActive && !input.hideDeleted && !groupFilters.length && !hidden;
      // only some rows' values changed since the last pass: move just those rows
      const moved =
        changed && !groupCols.length
          ? this.moveChanged(changed, rest, sortRest, quick, plain, passes, sorters)
          : null;
      // the same for a grouped list, from the groups the last push kept
      const groupKey = `${sortRest}|${groupCols.map((c) => c.colId).join(',')}|${input.groupTotalRow ?? ''}`;
      const groupAggCols = groupCols.length ? columns.all.filter((c) => c.def.aggregate) : [];
      const movedGroups =
        changed && lastGrouped && !groupFilters.length && !input.groupFilter
          ? this.moveGrouped(
              lastGrouped,
              changed,
              { from: `${changed.from}|${groupKey}`, to: `${this.rows.dataVersion}|${groupKey}` },
              rest,
              quick,
              plain,
              passes,
              sorters,
              groupCols,
              groupAggCols,
              input,
            )
          : null;
      let filtered: RowNode<T>[];
      if (moved) filtered = moved.source;
      else if (movedGroups) filtered = movedGroups.source;
      else {
        const prev = this.lastFilter;
        const narrow =
          !!prev && prev.key === key && prev.quick.every((o) => quick.some((q) => q.includes(o)));
        let idx: number[] | null = null;
        if (plain) filtered = this.rows.roots.slice();
        else {
          // the rows' indexes in `roots` come along, so a later push can put a row back
          const from = narrow ? prev!.passed : this.rows.roots;
          const fromIdx = narrow ? prev!.idx : null;
          filtered = [];
          idx = [];
          for (let i = 0; i < from.length; i++) {
            const n = from[i];
            if (!passes(n)) continue;
            filtered.push(n);
            idx.push(fromIdx ? fromIdx[i] : i);
          }
        }
        this.lastFilter = { key, quick, passed: filtered, idx };
      }
      const totalsKey = `${key}|${quick.join(' ')}`;
      if (movedGroups) {
        rows = movedGroups.rows;
        rowNumbers = movedGroups.rowNumbers;
        leaves = movedGroups.leaves;
        totalSource = leaves;
        totals = this.movedTotals(
          movedGroups,
          groupAggCols,
          input,
          {
            from: `${changed!.from}|${rest}|${quick.join(' ')}`,
            to: totalsKey,
            count: leaves.length,
          },
          cacheSize,
        );
      } else if (groupCols.length) {
        this.columnTotals = null;
        // Group the rows in data order and sort only the rows of open groups: reading
        // 100k rows in sorted (scattered) order is several times slower.
        const kept =
          groupFilters.length || input.groupFilter
            ? this.keepGroups(filtered, groupCols, input, groupFilters)
            : filtered;
        let deleted = 0;
        for (const n of kept) {
          if (n.state !== 'deleted') leaves.push(n);
          else deleted++;
        }
        totalSource = leaves;
        // a push: keep the groups (and the footer's numbers) so the next push moves only its
        // rows, unless that would hold more numbers than `totalsCacheSize`
        const keep =
          !!changed &&
          kept === filtered &&
          (keptNumbers(groupAggCols, kept.length) + kept.length) * groupCols.length +
            keptNumbers(groupAggCols, this.rows.roots.length) <=
            cacheSize;
        const record: GroupRecord<T> | null = keep
          ? { idx: this.lastFilter!.idx, aggCols: groupAggCols, top: [], ok: true }
          : null;
        this.group(kept, groupCols, input, rows, sorters, sortList, record);
        if (record?.ok) {
          const index = (list: GroupEntry<T>[]) => {
            const map = new Map<string, GroupEntry<T>>();
            for (const e of list) {
              map.set(e.k, e);
              if (e.children) e.byK = index(e.children);
            }
            return map;
          };
          this.grouped = {
            key: `${this.rows.dataVersion}|${groupKey}`,
            groupCols,
            aggCols: groupAggCols,
            aggregates: input.aggregates,
            top: record.top,
            byK: index(record.top),
            deleted,
          };
          totals = this.movedTotals(
            { source: filtered, data: filtered, idx: record.idx, counted: [] },
            groupAggCols,
            input,
            { from: '', to: totalsKey, count: leaves.length },
            cacheSize,
          );
        }
      } else {
        const sortKey = `${this.rows.dataVersion}|${sortRest}`;
        const cached = this.lastSorted;
        let data: RowNode<T>[];
        if (moved) data = moved.data;
        else if (cached && cached.key === sortKey && cached.source.length === filtered.length) {
          data = cached.data;
          cached.source = filtered;
        } else if (sorters.length && filtered.length >= 2) {
          const { order, modes } = sortOrder(filtered, sorters);
          data = new Array<RowNode<T>>(order.length);
          for (let i = 0; i < order.length; i++) data[i] = filtered[order[i]];
          this.lastSorted = { key: sortKey, source: filtered, data, order, modes };
        } else {
          data = filtered;
          this.lastSorted = { key: sortKey, source: filtered, data, order: null, modes: [] };
        }
        // Rows in sorted order are scattered in memory: reading a field of each is slow at a
        // million rows. Count the deleted ones in data order and skip the per-row reads when
        // there are none, which is the usual case.
        let deleted = 0;
        if (!moved?.noneDeleted)
          for (let i = 0; i < filtered.length; i++) if (filtered[i].state === 'deleted') deleted++;
        this.lastSorted!.noneDeleted = !deleted;
        if (deleted) {
          for (const n of data) if (n.state !== 'deleted') leaves.push(n);
          totalSource = filtered.filter((n) => n.state !== 'deleted');
        } else {
          leaves = data.slice();
          totalSource = filtered;
        }
        // one copy for both where they are the same rows; the grand total goes into `rows` only
        const grandRow = input.grandTotalRow === 'top' || input.grandTotalRow === 'bottom';
        rows = deleted || grandRow ? data.slice() : leaves;
        if (this.numbers.length !== rows.length) {
          const numbers = new Array<number>(rows.length);
          for (let i = 0; i < numbers.length; i++) numbers[i] = i + 1;
          this.numbers = numbers;
        }
        rowNumbers = this.numbers;
        // totals do not depend on the order: a new sort keeps them
        const aggCols = columns.all.filter((c) => c.def.aggregate);
        const last = this.lastTotals;
        // moved rows: the kept column numbers move by the difference where that is exact,
        // else add up again without reading the rows (same order, same rounding)
        const kept = moved
          ? this.movedTotals(
              moved,
              aggCols,
              input,
              {
                from: `${changed!.from}|${rest}|${quick.join(' ')}`,
                to: totalsKey,
                count: totalSource.length,
              },
              cacheSize,
            )
          : null;
        if (!moved && this.columnTotals?.key !== totalsKey) this.columnTotals = null;
        if (kept) totals = kept;
        else if (
          last &&
          last.key === totalsKey &&
          last.aggregates === input.aggregates &&
          last.cols.length === aggCols.length &&
          last.cols.every((c, i) => c === aggCols[i])
        )
          totals = { ...last.totals };
        else {
          totals = {};
          if (aggCols.length)
            computeAggregates(aggCols, totalSource, input.aggregates, totals, grandContext);
          this.lastTotals = {
            key: totalsKey,
            cols: aggCols,
            aggregates: input.aggregates,
            totals: { ...totals },
          };
        }
      }
    }

    if (!totals) {
      totals = {};
      const aggCols = columns.all.filter((c) => c.def.aggregate);
      if (aggCols.length)
        computeAggregates(
          aggCols,
          totalSource ?? leaves,
          input.aggregates,
          totals,
          this.rows.tree ? undefined : grandContext,
        );
    }
    const grand = input.grandTotalRow;
    const withGrand = grand === 'top' || grand === 'bottom';
    if (withGrand) {
      const node = grandTotalNode(this.grandNode, leaves, totals, input.totalLabel);
      this.grandNode = node;
      if (grand === 'top') rows.unshift(node);
      else rows.push(node);
    }
    if (!rowNumbers) {
      rowNumbers = [];
      let no = 0;
      for (const r of rows) rowNumbers.push(r.group || r.loading ? 0 : ++no);
    } else if (withGrand) {
      // the flat path numbered the rows before the grand total row went in
      rowNumbers = grand === 'top' ? [0, ...rowNumbers] : [...rowNumbers, 0];
    }
    return { rows, rowNumbers, leaves, totals };
  }

  /**
   * The flat pass for rows whose values alone changed (`noteChanged`): each changed row is
   * taken out of the last sorted list (found by binary search on its values before the
   * change), tested against the filters again and put back by binary search on its new
   * values, ties broken by its place in `roots` as the stable full sort does. Updates the
   * cached filter and sort results. Null when that is not known to give the same rows as a
   * full pass, which then runs instead.
   */
  private moveChanged(
    changed: ChangedRows<T>,
    rest: string,
    sortRest: string,
    quick: string[],
    plain: boolean,
    passes: (n: RowNode<T>) => boolean,
    sorters: Sorter<T>[],
  ): MovedRows<T> | null {
    const pf = this.lastFilter;
    const ps = this.lastSorted;
    const { from, nodes } = changed;
    // the last pass saw the rows just before this change, and nothing else changed since
    if (changed.to !== this.rows.dataVersion || !pf || !ps || nodes.size > MOVE_LIMIT) return null;
    if (pf.key !== `${from}|${rest}` || ps.key !== `${from}|${sortRest}`) return null;
    if (pf.passed !== ps.source || (!plain && !pf.idx)) return null;
    const source = ps.source;
    const sorted = !!ps.order;
    if (sorters.length && !sorted) return null; // fewer than two rows: a full pass is cheap
    const list = [...nodes];
    if (sorted) {
      // a text column holding only numbers compares them as numbers, else as text: the mode
      // of the last sort must still hold after the change
      for (let s = 0; s < sorters.length; s++) {
        const { col } = sorters[s];
        const mode = ps.modes[s];
        if (mode === 'numbers' && !list.every((n) => numberLike(col.read(n.data)))) return null;
        if (mode === 'text' && list.every((n) => numberLike(col.read(n.data)))) return null;
      }
    }
    const { modes } = ps;
    const srcIdx = pf.idx;
    let dataIdx = ps.dataIdx;
    if (sorted && !dataIdx) {
      // each sorted row's index in `roots`: the tie-break of the stable sort
      const order = ps.order!;
      dataIdx = [];
      for (let i = 0; i < order.length; i++) dataIdx.push(srcIdx ? srcIdx[order[i]] : order[i]);
    }
    const data = ps.data;
    const before = changed.before;
    const old = (n: RowNode<T>): T => before?.get(n) ?? n.data;
    const rootIdx = new Map<RowNode<T>, number>();

    // where the changed rows are now, found by their old values
    const out = new Set<number>();
    for (const c of list) {
      let pos: number;
      if (sorted) pos = findSorted(data, sorters, modes, c, old);
      else pos = plain ? -1 : source.indexOf(c);
      if (pos < 0) continue;
      rootIdx.set(c, sorted ? dataIdx![pos] : srcIdx![pos]);
      if (sorted) out.add(pos);
    }

    // test them against the filters again: rows leave or join the filtered list
    const back: RowNode<T>[] = [];
    const leave: number[] = [];
    const join: Array<{ at: number; value: RowNode<T>; r: number }> = [];
    const counted: MovedRows<T>['counted'] = [];
    for (const c of list) {
      const was = plain || rootIdx.has(c);
      const now = plain || passes(c);
      if (!was && !now) continue;
      if (!rootIdx.has(c)) {
        const r = this.rows.roots.indexOf(c);
        if (r < 0) return null; // not a top-level row any more: a full pass sorts it out
        rootIdx.set(c, r);
      }
      counted.push({ node: c, index: rootIdx.get(c)!, counted: now && c.state !== 'deleted' });
      if (was !== now) {
        const r = rootIdx.get(c)!;
        const at = lowerBound(srcIdx!, r);
        if (now) join.push({ at, value: c, r });
        else if (source[at] === c) leave.push(at);
        else return null;
      }
      if (now && sorted) back.push(c);
    }
    let newSource = source;
    let newSrcIdx = srcIdx;
    if (leave.length || join.length) {
      leave.sort((a, b) => a - b);
      join.sort((a, b) => a.r - b.r);
      newSource = rebuild(source, leave, join);
      newSrcIdx = rebuild(
        srcIdx!,
        leave,
        join.map((j) => ({ at: j.at, value: j.r })),
      );
    }

    let newData = newSource;
    let newDataIdx = dataIdx;
    if (sorted) {
      // where their new values go, among the rows that stay; ties by place in `roots`
      const put = placeSorted(data, dataIdx!, out, back, (c) => rootIdx.get(c)!, sorters, modes);
      const gone = [...out].sort((a, b) => a - b);
      // both lists are this class's own: `compute` hands out copies
      newData = replace(data, gone, put);
      newDataIdx = replace(
        dataIdx!,
        gone,
        put.map((p) => ({ at: p.at, value: p.r })),
      );
    }

    const key = `${this.rows.dataVersion}|${rest}`;
    this.lastFilter = { key, quick, passed: newSource, idx: newSrcIdx };
    this.lastSorted = {
      key: `${this.rows.dataVersion}|${sortRest}`,
      source: newSource,
      data: newData,
      order: ps.order,
      modes,
      dataIdx: newDataIdx,
    };
    const noneDeleted = !!ps.noneDeleted && list.every((n) => n.state !== 'deleted');
    return { source: newSource, data: newData, idx: newSrcIdx, counted, noneDeleted };
  }

  /**
   * The grouped pass for rows whose values alone changed (`noteChanged`), from the groups the
   * last pass of a push kept (`grouped`): each changed row is found in its groups by its old
   * values, tested against the filters again and put into its groups by its new ones; only
   * the groups it left, joined or stayed in change. Their rows move with `rebuild`, their drawn
   * rows by binary search as in `moveChanged`, and their totals by `ColumnTotals` (by the
   * difference where that is exact, else added up again from the kept numbers in data order),
   * so the result is the very rows, groups and numbers of a full pass. Null, and the full pass
   * runs, when that is not known: a group would appear or empty, a closed group's subgroups
   * kept in `groupCache` might empty, a sort mode might change, a changed row is deleted.
   */
  private moveGrouped(
    cache: Grouped<T>,
    changed: ChangedRows<T>,
    keys: { from: string; to: string },
    rest: string,
    quick: string[],
    plain: boolean,
    passes: (n: RowNode<T>) => boolean,
    sorters: Sorter<T>[],
    groupCols: Column<T>[],
    aggCols: Column<T>[],
    input: PipelineInput<T>,
  ): (MovedRows<T> & { rows: RowNode<T>[]; rowNumbers: number[]; leaves: RowNode<T>[] }) | null {
    const pf = this.lastFilter;
    const { nodes, before } = changed;
    if (changed.to !== this.rows.dataVersion || !pf || !before || nodes.size > MOVE_LIMIT)
      return null;
    if (cache.key !== keys.from || pf.key !== `${changed.from}|${rest}`) return null;
    if (!plain && !pf.idx) return null;
    const same = (a: Column<T>[], b: Column<T>[]) =>
      a.length === b.length && a.every((c, i) => c === b[i]);
    if (cache.aggregates !== input.aggregates) return null;
    if (!same(cache.groupCols, groupCols) || !same(cache.aggCols, aggCols)) return null;
    const last = groupCols.length - 1;
    const old = (n: RowNode<T>): T => before.get(n) ?? n.data;
    const pathOf = (data: T) => groupCols.map((c) => bucketKey(c.read(data)));
    // the groups a row with these keys is in, as far as the last pass built them
    const chainOf = (path: string[]): GroupEntry<T>[] | null => {
      const chain: GroupEntry<T>[] = [];
      let map: Map<string, GroupEntry<T>> | null = cache.byK;
      for (let d = 0; d <= last && map; d++) {
        const e = map.get(path[d]);
        if (!e) return null;
        chain.push(e);
        map = e.byK;
      }
      return chain;
    };

    interface Move {
      c: RowNode<T>;
      /** Index in `roots`. */
      r: number;
      /** Place in the group's `nodes` before the change (stay, leave). */
      pos: number;
      /** Place in the group's drawn rows before the change (stay, leave; sorted groups). */
      shown: number;
    }
    const plans = new Map<GroupEntry<T>, { stay: Move[]; leave: Move[]; join: Move[] }>();
    const planOf = (e: GroupEntry<T>) => {
      let p = plans.get(e);
      if (!p) plans.set(e, (p = { stay: [], leave: [], join: [] }));
      return p;
    };
    const srcIdx = pf.idx;
    const source = pf.passed;
    const leaveSrc: number[] = [];
    const joinSrc: Array<{ at: number; value: RowNode<T>; r: number }> = [];
    const counted: MovedRows<T>['counted'] = [];
    const levels: Array<{ node: RowNode<T>; level: number }> = [];

    for (const c of nodes) {
      if (!before.has(c) || c.state === 'deleted' || c.parent) return null;
      const oldPath = pathOf(old(c));
      const oldChain = chainOf(oldPath);
      // where the row was: found in the deepest group the last pass built on its old path
      let r = -1;
      let was = false;
      let wasIn: GroupEntry<T> | null = null;
      if (oldChain) {
        const e = oldChain[oldChain.length - 1];
        if (e.sorted && e.modes) {
          const at = findSorted(e.sorted, sorters, e.modes, c, old);
          if (at >= 0) r = e.sortedIdx![at];
        } else {
          const at = e.nodes.indexOf(c);
          if (at >= 0) r = e.idx[at];
        }
        was = r >= 0;
        if (was) wasIn = e;
      }
      if (plain && !was) return null; // every row is grouped: the kept groups do not match
      const now = plain || passes(c);
      if (!was && !now) continue;
      if (!was) {
        r = this.rows.roots.indexOf(c);
        if (r < 0) return null;
        // it was among the filtered rows after all: the groups kept do not match them
        if (!plain && source[lowerBound(srcIdx!, r)] === c) return null;
      }
      const newPath = now ? pathOf(c.data) : null;
      const newChain = newPath ? chainOf(newPath) : [];
      if (!newChain) return null; // a group would appear
      const samePath = was && now && oldPath.every((k, d) => k === newPath![d]);
      if (was && !samePath && wasIn!.depth < last) {
        // it leaves subgroups of a closed group: one kept in `groupCache` might empty
        let id = wasIn!.row.id;
        const data = old(c);
        for (let d = wasIn!.depth + 1; d <= last; d++) {
          const v = groupCols[d].read(data);
          // as `group` names them: the parent's id is the path
          id = `__group:${id}/${groupCols[d].colId}=${isBlank(v) ? '' : String(v)}`;
          if (this.rows.groupCache.has(id)) return null;
        }
      }
      const before0 = new Set(was ? oldChain! : []);
      for (const e of newChain) {
        if (before0.has(e)) planOf(e).stay.push({ c, r, pos: -1, shown: -1 });
        else planOf(e).join.push({ c, r, pos: -1, shown: -1 });
      }
      if (was) {
        const after = new Set(newChain);
        for (const e of oldChain!)
          if (!after.has(e)) planOf(e).leave.push({ c, r, pos: -1, shown: -1 });
      }
      counted.push({ node: c, index: r, counted: now });
      if (was !== now && !plain) {
        const at = lowerBound(srcIdx!, r);
        if (now) joinSrc.push({ at, value: c, r });
        else if (source[at] === c) leaveSrc.push(at);
        else return null;
      }
      if (now) {
        const deepest = newChain[newChain.length - 1];
        const shown = deepest.depth === last && deepest.row.expanded;
        levels.push({ node: c, level: shown ? last + 1 : 0 });
      }
    }

    // check every group before changing any
    for (const [e, p] of plans) {
      if (e.nodes.length - p.leave.length + p.join.length === 0) return null; // a group empties
      for (const m of [...p.stay, ...p.leave]) {
        m.pos = lowerBound(e.idx, m.r);
        if (e.nodes[m.pos] !== m.c) return null;
      }
      const drawnSorted = e.depth === last && e.row.expanded && sorters.length > 0;
      if (!drawnSorted) continue;
      if (!e.modes) return null; // a group of one row: its sort modes are not known
      const movers = [...p.stay, ...p.join].map((m) => m.c);
      for (let s = 0; s < sorters.length; s++) {
        const { col } = sorters[s];
        const mode = e.modes[s];
        const numeric = movers.every((n) => numberLike(col.read(n.data)));
        if (mode === 'numbers' && !numeric) return null;
        // text stays text while a changed row in the group still holds text; otherwise (rows
        // that left included) every value may now be a number
        if (mode === 'text' && numeric) return null;
      }
      for (const m of [...p.stay, ...p.leave]) {
        m.shown = findSorted(e.sorted!, sorters, e.modes, m.c, old);
        if (m.shown < 0) return null;
      }
    }

    // move the rows of each group touched, and its totals
    const resort = new Set<GroupEntry<T>[]>();
    const parents = new Map<GroupEntry<T>, GroupEntry<T>[]>();
    const walk = (list: GroupEntry<T>[]) => {
      for (const e of list) {
        parents.set(e, list);
        if (e.children) walk(e.children);
      }
    };
    walk(cache.top);
    for (const [e, p] of plans) {
      const byR = (a: Move, b: Move) => a.r - b.r;
      const leavePos = p.leave.map((m) => m.pos).sort((a, b) => a - b);
      const joins = p.join.sort(byR).map((m) => ({ at: lowerBound(e.idx, m.r), m }));
      const nodesNow = rebuild(
        e.nodes,
        leavePos,
        joins.map((j) => ({ at: j.at, value: j.m.c })),
      );
      const idxNow = rebuild(
        e.idx,
        leavePos,
        joins.map((j) => ({ at: j.at, value: j.m.r })),
      );
      if (e.totals) {
        e.totals.update(p.leave.map((m) => ({ node: m.c, index: m.pos, counted: false })));
        e.totals.resize(
          leavePos,
          joins.map((j) => j.at),
        );
        e.totals.update(
          [...p.stay, ...p.join].map((m) => ({
            node: m.c,
            index: lowerBound(idxNow, m.r),
            counted: true,
          })),
        );
      }
      if (e.sorted) {
        if (!sorters.length) {
          e.sorted = nodesNow;
          e.sortedIdx = idxNow;
        } else {
          const out = new Set([...p.stay, ...p.leave].map((m) => m.shown));
          const rOf = new Map([...p.stay, ...p.join].map((m) => [m.c, m.r]));
          const put = placeSorted(
            e.sorted,
            e.sortedIdx!,
            out,
            [...rOf.keys()],
            (c) => rOf.get(c)!,
            sorters,
            e.modes!,
          );
          const gone = [...out].sort((a, b) => a - b);
          e.sorted = replace(e.sorted, gone, put);
          e.sortedIdx = replace(
            e.sortedIdx!,
            gone,
            put.map((q) => ({ at: q.at, value: q.r })),
          );
        }
      }
      const firstBefore = e.nodes[0];
      e.nodes = nodesNow;
      e.idx = idxNow;
      e.live += p.join.length - p.leave.length;
      const col = groupCols[e.depth];
      // the group's value is its first row's: a new first row, or a changed one, may change it
      // and the place of the group among groups whose values tie
      if (nodesNow[0] !== firstBefore || nodes.has(nodesNow[0])) {
        e.key = col.read(nodesNow[0].data);
        resort.add(parents.get(e)!);
      }
      const label = isBlank(e.key) ? '(blank)' : col.format(e.key, { value: e.key });
      const aggregatesOut: Record<string, unknown> = {};
      e.totals?.write(aggregatesOut, e.live);
      e.row.group = {
        field: col.field ?? col.colId,
        colId: col.colId,
        key: e.key,
        label,
        leafCount: e.live,
        leaves: e.nodes,
        aggregates: aggregatesOut,
      };
      if (e.total) e.total.group = { ...e.row.group, label: input.totalLabel?.(label) ?? label };
    }
    for (const list of resort) {
      // as the full pass orders them: groups in the order their first rows come, then sorted
      // (stably) by value
      const col = groupCols[list[0].depth];
      const dir = sorters.find((s) => s.col === col)?.dir ?? 1;
      list.sort((a, b) => a.idx[0] - b.idx[0]);
      list.sort((a, b) => compareValues(a.key, b.key, col.type) * dir);
    }
    for (const { node, level } of levels) node.level = level;

    let newSource = source;
    let newSrcIdx = srcIdx;
    if (leaveSrc.length || joinSrc.length) {
      leaveSrc.sort((a, b) => a - b);
      joinSrc.sort((a, b) => a.r - b.r);
      newSource = rebuild(source, leaveSrc, joinSrc);
      newSrcIdx = rebuild(
        srcIdx!,
        leaveSrc,
        joinSrc.map((j) => ({ at: j.at, value: j.r })),
      );
    }
    this.lastFilter = {
      key: `${this.rows.dataVersion}|${rest}`,
      quick,
      passed: newSource,
      idx: newSrcIdx,
    };
    cache.key = keys.to;
    this.grouped = cache;

    // the rows as drawn, numbered as `compute` numbers them (group and total rows 0)
    // group rows (g), rows under them (their number) and total rows (t), in order
    let size = 0;
    const shapes: Array<string | number> = [];
    const measure = (list: GroupEntry<T>[]) => {
      for (const e of list) {
        size += e.total ? 2 : 1;
        shapes.push('g');
        if (e.row.expanded) {
          if (e.children) measure(e.children);
          else {
            const n = (e.sorted ?? e.nodes).length;
            size += n;
            shapes.push(n);
          }
        }
        if (e.total) shapes.push('t');
      }
    };
    measure(cache.top);
    const shape = shapes.join(' ');
    // groups as long as they were: the same numbers
    const known = cache.numbered?.shape === shape ? cache.numbered.rowNumbers : null;
    const rowNumbers = known ?? new Array<number>(size).fill(0);
    // at its full length from the start: growing it copies the list again and again
    const rows = new Array<RowNode<T>>(size);
    let at = 0;
    let no = 0;
    const emit = (list: GroupEntry<T>[]) => {
      for (const e of list) {
        rows[at++] = e.row;
        if (e.row.expanded) {
          if (e.children) emit(e.children);
          else {
            const shown = e.sorted ?? e.nodes;
            if (!known) for (let i = 0; i < shown.length; i++) rowNumbers[at + i] = ++no;
            for (let i = 0; i < shown.length; i++) rows[at++] = shown[i];
          }
        }
        if (e.total) rows[at++] = e.total;
      }
    };
    emit(cache.top);
    cache.numbered = { shape, rowNumbers };
    const leaves = cache.deleted
      ? newSource.filter((n) => n.state !== 'deleted')
      : newSource.slice();
    return {
      source: newSource,
      data: newSource,
      idx: newSrcIdx,
      counted,
      rows,
      rowNumbers,
      leaves,
    };
  }

  /**
   * Footer totals after `moveChanged`, from the column numbers kept since the last push
   * (`ColumnTotals`): the same numbers a full pass gives, without reading every row. The
   * first push after any other change reads the rows once to keep them. Null when a column
   * has a custom aggregate: the full pass runs.
   */
  private movedTotals(
    moved: MovedRows<T>,
    aggCols: Column<T>[],
    input: PipelineInput<T>,
    keys: { from: string; to: string; count: number },
    cacheSize: number,
  ): Record<string, unknown> | null {
    if (!aggCols.length) return null;
    const size = this.rows.roots.length;
    if (keptNumbers(aggCols, size) > cacheSize) {
      // more numbers than the app allows to keep: the full pass adds the rows up
      this.columnTotals = null;
      return null;
    }
    const kept = this.columnTotals;
    let totals: ColumnTotals<T> | null;
    if (
      kept &&
      kept.key === keys.from &&
      kept.size === size &&
      kept.aggregates === input.aggregates &&
      kept.cols.length === aggCols.length &&
      kept.cols.every((c, i) => c === aggCols[i])
    ) {
      totals = kept.totals;
      totals.update(moved.counted);
    } else {
      const { source, idx } = moved;
      totals = ColumnTotals.build(aggCols, input.aggregates, size, (visit) => {
        for (let i = 0; i < source.length; i++) {
          const n = source[i];
          if (n.state !== 'deleted') visit(n, idx ? idx[i] : i);
        }
      });
    }
    if (!totals) {
      this.columnTotals = null;
      return null;
    }
    this.columnTotals = {
      key: keys.to,
      cols: aggCols,
      aggregates: input.aggregates,
      size,
      totals,
    };
    const out: Record<string, unknown> = {};
    totals.write(out, keys.count);
    this.lastTotals = {
      key: keys.to,
      cols: aggCols,
      aggregates: input.aggregates,
      totals: { ...out },
    };
    return out;
  }

  /** The grand total row, kept so it is the same node from one pass to the next. */
  private grandNode: RowNode<T> | undefined;

  /**
   * Drops the rows of groups that fail the group filters (SQL HAVING). Works bottom-up: the
   * deepest groups are tested first, and a parent is tested on what its kept children leave,
   * so every aggregate shown matches the rows shown.
   */
  private keepGroups(
    data: RowNode<T>[],
    groupCols: Column<T>[],
    input: PipelineInput<T>,
    conds: Array<{ col: Column<T>; cond: FilterModel[string] }>,
  ): RowNode<T>[] {
    const aggCols = input.columns.all.filter((c) => c.def.aggregate);
    const visit = (list: RowNode<T>[], depth: number): RowNode<T>[] => {
      const col = groupCols[depth];
      const buckets = new Map<unknown, { key: unknown; nodes: RowNode<T>[] }>();
      const read = col.read;
      for (const n of list) {
        const key = read(n.data);
        const k = isBlank(key) ? undefined : typeof key === 'string' ? key : String(key);
        let b = buckets.get(k);
        if (!b) buckets.set(k, (b = { key, nodes: [] }));
        b.nodes.push(n);
      }
      const kept: RowNode<T>[] = [];
      for (const b of buckets.values()) {
        const nodes = depth + 1 < groupCols.length ? visit(b.nodes, depth + 1) : b.nodes;
        if (!nodes.length) continue;
        const aggregates: Record<string, unknown> = {};
        const leafCount = aggCols.length
          ? computeAggregates(aggCols, nodes, input.aggregates, aggregates, () =>
              groupContext(groupCols, depth, nodes),
            )
          : nodes.reduce((k, n) => k + (n.state === 'deleted' ? 0 : 1), 0);
        const ok =
          conds.every(({ col: c, cond }) => {
            const v = aggregates[c.colId];
            return matches(c, v, cond, isBlank(v) ? '' : String(v));
          }) &&
          (!input.groupFilter ||
            input.groupFilter(
              {
                field: col.field ?? col.colId,
                colId: col.colId,
                key: b.key,
                label: isBlank(b.key) ? '(blank)' : col.format(b.key, { value: b.key }),
                leafCount,
                leaves: nodes,
                aggregates,
              },
              depth,
            ));
        if (ok) for (const n of nodes) kept.push(n);
      }
      return kept;
    };
    return visit(data, 0);
  }

  private group(
    data: RowNode<T>[],
    groupCols: Column<T>[],
    input: PipelineInput<T>,
    out: RowNode<T>[],
    sorters: Sorter<T>[],
    sortList: (list: RowNode<T>[]) => RowNode<T>[],
    record: GroupRecord<T> | null = null,
  ): void {
    const aggCols = input.columns.all.filter((c) => c.def.aggregate);
    const used = new Set<string>();
    const build = (
      list: RowNode<T>[],
      depth: number,
      path: string,
      parent?: RowNode<T>,
      // recording: the rows' indexes in `roots`, and where the groups made here go
      listIdx?: number[] | null,
      into?: GroupEntry<T>[],
    ) => {
      const col = groupCols[depth];
      const buckets = new Map<
        string,
        { key: unknown; k: string; nodes: RowNode<T>[]; idx: number[] }
      >();
      const read = col.read;
      for (let i = 0; i < list.length; i++) {
        const n = list[i];
        const key = read(n.data);
        const k = isBlank(key) ? '\u0000' : typeof key === 'string' ? key : String(key);
        let b = buckets.get(k);
        if (!b) buckets.set(k, (b = { key, k, nodes: [], idx: [] }));
        b.nodes.push(n);
        if (into) b.idx.push(listIdx ? listIdx[i] : i);
      }
      const sorter = sorters.find((s) => s.col === col);
      const groups = [...buckets.values()].sort(
        (a, b) => compareValues(a.key, b.key, col.type) * (sorter?.dir ?? 1),
      );
      for (const b of groups) {
        const id = `__group:${path}/${col.colId}=${isBlank(b.key) ? '' : String(b.key)}`;
        used.add(id);
        let g = this.rows.groupCache.get(id);
        if (!g) {
          const def = input.groupDefaultExpanded;
          g = {
            id,
            data: {} as T,
            state: 'normal',
            level: depth,
            expanded: this.rows.defaultOpen(id, depth, def),
            selected: false,
          };
          this.rows.groupCache.set(id, g);
        }
        g.parent = parent;
        g.level = depth;
        const aggregatesOut: Record<string, unknown> = {};
        const liveCount = aggCols.length
          ? computeAggregates(aggCols, b.nodes, input.aggregates, aggregatesOut, () =>
              groupContext(groupCols, depth, b.nodes),
            )
          : b.nodes.reduce((k, n) => k + (n.state === 'deleted' ? 0 : 1), 0);
        const label = isBlank(b.key) ? '(blank)' : col.format(b.key, { value: b.key });
        g.group = {
          field: col.field ?? col.colId,
          colId: col.colId,
          key: b.key,
          label,
          leafCount: liveCount,
          leaves: b.nodes,
          aggregates: aggregatesOut,
        };
        out.push(g);
        const entry: GroupEntry<T> | null =
          into && record!.ok
            ? {
                row: g,
                total: null,
                depth,
                k: b.k,
                key: b.key,
                nodes: b.nodes,
                idx: b.idx,
                live: liveCount,
                totals: null,
                children: null,
                byK: null,
                sorted: null,
                sortedIdx: null,
                modes: null,
              }
            : null;
        if (entry && aggCols.length) {
          const nodes = b.nodes;
          entry.totals = ColumnTotals.build(aggCols, input.aggregates, nodes.length, (visit) => {
            for (let i = 0; i < nodes.length; i++)
              if (nodes[i].state !== 'deleted') visit(nodes[i], i);
          });
          if (!entry.totals) record!.ok = false;
        }
        if (entry) into!.push(entry);
        if (depth + 1 < groupCols.length) {
          if (g.expanded) {
            if (entry) entry.children = [];
            build(b.nodes, depth + 1, id, g, b.idx, entry?.children ?? undefined);
          } else markUsed(b.nodes, depth + 1, id);
        } else if (g.expanded) {
          let shown: RowNode<T>[];
          if (entry && sorters.length && b.nodes.length >= 2) {
            // the same order as `sortList`, with what moving a row later needs
            const { order, modes } = sortOrder(b.nodes, sorters);
            shown = new Array<RowNode<T>>(order.length);
            const shownIdx = new Array<number>(order.length);
            for (let i = 0; i < order.length; i++) {
              shown[i] = b.nodes[order[i]];
              shownIdx[i] = b.idx[order[i]];
            }
            entry.sorted = shown;
            entry.sortedIdx = shownIdx;
            entry.modes = modes;
          } else {
            shown = sortList(b.nodes);
            if (entry && !sorters.length) {
              entry.sorted = b.nodes;
              entry.sortedIdx = b.idx;
            }
          }
          for (const n of shown) {
            n.level = depth + 1;
            out.push(n);
          }
        }
        if (g.expanded && input.groupTotalRow === 'bottom') {
          // the group's totals under its rows; it shares the group's numbers, so edits that
          // move the group's totals move these too
          const fid = `${id}/__total`;
          used.add(fid);
          let f = this.rows.groupCache.get(fid);
          if (!f) {
            f = {
              id: fid,
              data: {} as T,
              state: 'normal',
              level: depth,
              expanded: false,
              selected: false,
            };
            this.rows.groupCache.set(fid, f);
          }
          f.total = 'group';
          f.parent = g;
          f.level = depth;
          f.group = { ...g.group, label: input.totalLabel?.(label) ?? label };
          out.push(f);
          if (entry) entry.total = f;
        }
      }
    };
    // keep cached state of collapsed subgroups so they reopen the way they were
    const markUsed = (list: RowNode<T>[], depth: number, path: string) => {
      if (depth >= groupCols.length) return;
      const col = groupCols[depth];
      // bucket by value first, then build one id per bucket (not one string per row)
      const seen = new Map<string, RowNode<T>[]>();
      const read = col.read;
      for (const n of list) {
        const key = read(n.data);
        const k = isBlank(key) ? '' : typeof key === 'string' ? key : String(key);
        const bucket = seen.get(k);
        if (bucket) bucket.push(n);
        else seen.set(k, [n]);
      }
      for (const [k, nodes] of seen) {
        const id = `__group:${path}/${col.colId}=${k}`;
        used.add(id);
        markUsed(nodes, depth + 1, id);
      }
    };
    for (const n of data) n.level = 0;
    build(data, 0, '', undefined, record?.idx, record?.top);
    for (const id of [...this.rows.groupCache.keys()])
      if (!used.has(id)) this.rows.groupCache.delete(id);
  }
}
