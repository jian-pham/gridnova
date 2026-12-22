// `timeline.autoSchedule`: when a task ends later, the tasks that wait for it move later too,
// so each starts no earlier than every task it waits for ends. With `'asap'` they also move
// earlier, so each starts as soon as its links let it (gaps close). It joins the write that caused
// it (`beforeCellValueChange` adds the moves to the same changes), so a drag, a typed date, a
// paste or a new link and the moves it caused are one undo step.
import type { GridCore } from '../../core/GridCore';
import type { Column } from '../../model/ColumnModel';
import type { CellValueChange, RowNode, TimelineOptions, ValueSource } from '../../types';
import { getPath } from '../../utils/value';
import { columnOf, parseLinks, type LinkType } from './fields';
import { NONE, earliestStart } from './linkMath';
import { calendarOf, endFromWork, hasCalendar, toWorkSpan } from './calendar';
import { dayOf, spanOf, writeLike, type Span } from './time';

/** Writes that are not the user's work on the plan: put back as they were, nothing follows. */
const QUIET: ReadonlySet<ValueSource> = new Set(['undo', 'redo']);

/**
 * Adds to `changes` the moves that keep the tasks of every auto-scheduled timeline column
 * after the tasks they wait for. A task whose dates change itself is not held back (it may be
 * moved before what it waits for, and shows late); the tasks that wait for it follow. A task
 * whose `dependsOn` changes is moved after the tasks it now waits for.
 */
export function schedule<T>(
  g: GridCore<T>,
  changes: CellValueChange<T>[],
  source: ValueSource,
): void {
  if (QUIET.has(source) || !changes.length) return;
  for (const col of g.columns.all)
    if (col.def.renderer === 'timeline' && col.def.timeline?.autoSchedule)
      scheduleColumn(g, col.def.timeline, changes);
}

function scheduleColumn<T>(
  g: GridCore<T>,
  o: TimelineOptions<T>,
  changes: CellValueChange<T>[],
): void {
  if (!o.dependsOn) return;
  const startCol = columnOf(g, o.start);
  const endCol = o.end ? columnOf(g, o.end) : undefined;
  const depsCol = columnOf(g, o.dependsOn);
  if (!startCol) return;
  const asap = o.autoSchedule === 'asap';
  const cal = calendarOf(o);
  const calendar = hasCalendar(o);
  const ids = (c: Column<T> | undefined) => c?.colId;
  const dated = new Set([ids(startCol), ids(endCol)]);

  /** The changes by row and column: what the row will hold once they are written. */
  const pending = new Map<RowNode<T>, Map<string, CellValueChange<T>>>();
  for (const c of changes) {
    let row = pending.get(c.node);
    if (!row) pending.set(c.node, (row = new Map()));
    row.set(c.colId, c);
  }
  const read = (node: RowNode<T>, field: string, col: Column<T> | undefined) => {
    const c = col && pending.get(node)?.get(col.colId);
    return c ? c.newValue : getPath(node.data, field);
  };
  const spanNow = (node: RowNode<T>): Span | null =>
    spanOf(o, node, (n, field) =>
      read(n, field, field === o.start ? startCol : field === o.end ? endCol : undefined),
    );

  const moved: RowNode<T>[] = [];
  const check: RowNode<T>[] = [];
  for (const c of changes) {
    if (dated.has(c.colId)) moved.push(c.node);
    else if (depsCol && c.colId === depsCol.colId) check.push(c.node);
  }
  if (!moved.length && !check.length) return;

  // who waits for whom, as the rows will be
  const nodes = g.rows.allNodes();
  const waiting = new Map<string, RowNode<T>[]>();
  const before = new Map<RowNode<T>, Array<{ node: RowNode<T>; type: LinkType; lag: number }>>();
  for (const n of nodes) {
    if (n.group || n.total) continue;
    const list: Array<{ node: RowNode<T>; type: LinkType; lag: number }> = [];
    for (const { id, type, lag } of parseLinks(read(n, o.dependsOn, depsCol))) {
      const p = g.rows.get(id);
      if (!p || p === n) continue;
      list.push({ node: p, type, lag });
      let w = waiting.get(p.id);
      if (!w) waiting.set(p.id, (w = []));
      w.push(n);
    }
    before.set(n, list);
  }

  /** Writes a cell's new value into the changes (one entry per cell). */
  const set = (node: RowNode<T>, col: Column<T>, value: unknown) => {
    let row = pending.get(node);
    if (!row) pending.set(node, (row = new Map()));
    const known = row.get(col.colId);
    if (known) known.newValue = value;
    else {
      const c = { node, colId: col.colId, oldValue: col.getStored(node.data), newValue: value };
      row.set(col.colId, c);
      changes.push(c);
    }
  };

  /**
   * Moves a task later so it starts when every task it waits for lets it; with `'asap'`,
   * earlier too, to that moment.
   */
  const follow = (node: RowNode<T>): boolean => {
    const dates = spanNow(node);
    if (!dates || dates.summary) return false;
    // in working time: a link's lag and a task's length count working days
    const span = toWorkSpan(cal, dates);
    let due = -Infinity;
    for (const { node: p, type, lag } of before.get(node) ?? []) {
      const s = spanNow(p);
      if (s) due = Math.max(due, earliestStart(type, lag, toWorkSpan(cal, s), span));
    }
    if (due === -Infinity || (asap ? Math.abs(due - span.start) < NONE : due <= span.start))
      return false;
    const startValue = read(node, o.start, startCol);
    // a start without a time moves by whole days
    const whole = dayOf(startValue) === Math.floor(dayOf(startValue) ?? 0);
    // (rounding up, so a task moved earlier still starts after `due`)
    const delta = whole ? Math.ceil(due - span.start - NONE) : due - span.start;
    if (!delta) return false;
    const endValue = endCol && o.end ? read(node, o.end, endCol) : undefined;
    const end = dayOf(endValue);
    if (!calendar) {
      set(node, startCol, writeLike(startValue, dates.start + delta));
      if (endCol && end !== null) set(node, endCol, writeLike(endValue, end + delta));
      return true;
    }
    // the same working days later (or earlier), the same number of working days long
    const start = span.start + delta;
    const from = cal.fromWork(start);
    if (from === dates.start) return false;
    set(node, startCol, writeLike(startValue, from));
    if (endCol && end !== null) {
      const to = endFromWork(cal, start + (span.end - span.start));
      // an end without a time is the last day the task covers
      set(node, endCol, writeLike(endValue, end === Math.floor(end) ? Math.max(from, to - 1) : to));
    }
    return true;
  };

  // the tasks that may have to move: those after a moved task or a new link, along the chain.
  // A task moved by hand is not among them, even when a loop leads back to it.
  const hand = new Set(moved);
  const reach = new Set<RowNode<T>>();
  const stack = [...check, ...moved.flatMap((n) => waiting.get(n.id) ?? [])];
  while (stack.length) {
    const n = stack.pop()!;
    if (hand.has(n) || reach.has(n)) continue;
    reach.add(n);
    stack.push(...(waiting.get(n.id) ?? []));
  }
  // each in order (a task after every task it waits for among them), once: Kahn's algorithm.
  // Tasks on a loop in the data (typed, not drawn) never come up, and stay where they are.
  const ahead = new Map<RowNode<T>, number>();
  for (const n of reach)
    ahead.set(n, (before.get(n) ?? []).filter((e) => reach.has(e.node)).length);
  const ready = [...reach].filter((n) => ahead.get(n) === 0);
  while (ready.length) {
    const n = ready.shift()!;
    follow(n);
    for (const w of waiting.get(n.id) ?? []) {
      if (!reach.has(w)) continue;
      const left = ahead.get(w)! - 1;
      ahead.set(w, left);
      if (left === 0) ready.push(w);
    }
  }
}
