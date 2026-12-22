// `timeline.criticalPath`: the tasks that cannot slip without the plan ending later. The
// critical path method over the dates as they are: from the plan's end, each task's latest
// end is the earliest latest start of the tasks that wait for it (or the plan's end, for a
// task nothing waits for); its slack is its latest start less its start. A task with no slack
// is critical, and so is one with less than none (already late for what waits for it).
import type { GridCore } from '../../core/GridCore';
import type { Column } from '../../model/ColumnModel';
import type { RowNode } from '../../types';
import { getPath } from '../../utils/value';
import { parseLinks, type LinkType } from './fields';
import { NONE, isTight, latestEnd } from './linkMath';
import { calendarOf, toWorkSpan } from './calendar';
import { spanOf, type Span } from './time';

/** The critical tasks of a column, and each task's slack in (working) days. */
export interface CriticalPath<T> {
  tasks: Set<RowNode<T>>;
  slack: Map<RowNode<T>, number>;
}

const known = new WeakMap<Column<unknown>, { version: number; path: CriticalPath<unknown> }>();

/** The critical path of a timeline column with `criticalPath` and `dependsOn`, worked out once per data version. */
export function criticalOf<T>(g: GridCore<T>, col: Column<T>): CriticalPath<T> | null {
  const o = col.def.timeline;
  if (!o?.criticalPath) return null;
  const version = g.rows.dataVersion;
  const key = col as Column<unknown>;
  const cached = known.get(key);
  if (cached && cached.version === version) return cached.path as CriticalPath<T>;

  // the tasks: rows with dates of their own (summaries are not tasks), in working time, so
  // slack counts working days
  const cal = calendarOf(o);
  const spans = new Map<RowNode<T>, Span>();
  for (const n of g.rows.allNodes()) {
    const s = spanOf(o, n);
    if (s && !s.summary) spans.set(n, toWorkSpan(cal, s));
  }
  /** A link seen from either end: the other task, and how one waits for the other. */
  type Edge = { node: RowNode<T>; type: LinkType; lag: number };
  const waiting = new Map<RowNode<T>, Edge[]>();
  const before = new Map<RowNode<T>, Edge[]>();
  for (const n of spans.keys()) {
    waiting.set(n, []);
    before.set(n, []);
  }
  if (o.dependsOn)
    for (const n of spans.keys())
      for (const { id, type, lag } of parseLinks(getPath(n.data, o.dependsOn))) {
        const p = g.rows.get(id);
        if (!p || p === n || !spans.has(p)) continue;
        before.get(n)!.push({ node: p, type, lag });
        waiting.get(p)!.push({ node: n, type, lag });
      }

  let end = -Infinity;
  for (const s of spans.values()) end = Math.max(end, s.end);

  // backward pass, from the tasks nothing waits for: Kahn's algorithm on the reversed links.
  // Tasks on a loop never come up and are left out.
  const left = new Map<RowNode<T>, number>();
  const ready: RowNode<T>[] = [];
  for (const [n, w] of waiting) {
    left.set(n, w.length);
    if (!w.length) ready.push(n);
  }
  const lateStart = new Map<RowNode<T>, number>();
  const slack = new Map<RowNode<T>, number>();
  const tasks = new Set<RowNode<T>>();
  while (ready.length) {
    const n = ready.shift()!;
    const s = spans.get(n)!;
    let lateEnd = end;
    for (const w of waiting.get(n)!)
      lateEnd = Math.min(
        lateEnd,
        latestEnd(w.type, w.lag, s, spans.get(w.node)!, lateStart.get(w.node)!),
      );
    const ls = lateEnd - (s.end - s.start);
    lateStart.set(n, ls);
    const free = ls - s.start;
    slack.set(n, free);
    if (free < NONE) tasks.add(n);
    for (const { node: p } of before.get(n)!) {
      const k = left.get(p)! - 1;
      left.set(p, k);
      if (k === 0) ready.push(p);
    }
  }
  const path = { tasks, slack };
  known.set(key, { version, path: path as CriticalPath<unknown> });
  return path;
}

/**
 * Whether a link is on the critical path: both tasks are, and the link leaves the one that
 * waits no room (it starts when the link lets it, or before). The spans are in working time.
 */
export function criticalLink<T>(
  path: CriticalPath<T>,
  link: { from: RowNode<T>; to: RowNode<T>; type: LinkType; lag: number },
  a: Span,
  b: Span,
): boolean {
  return path.tasks.has(link.from) && path.tasks.has(link.to) && isTight(link.type, link.lag, a, b);
}
