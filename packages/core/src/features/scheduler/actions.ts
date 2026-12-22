// The steps the keys and the event menu take: one snap earlier or later, one snap longer or
// shorter, to the row above or below, a new event, the event the keyboard is on. Drags reach
// the same writes (`edit.ts`); these are their keyboard and single-pointer ways.
import type { Column } from '../../model/ColumnModel';
import type { RowNode, SchedulerEvent } from '../../types';
import { dayNumber, fromDayNumber } from '../../utils/days';
import { eventResource, eventSpan } from '../../utils/schedule';
import type { SchedulerService } from './SchedulerService';
import { announceEvent, changeEvent, createEvent, removeEvent, resourceName } from './edit';

/** How far a step goes: the snap, and the shortest an event is made (a snap, or its length). */
function stepOf<T>(svc: SchedulerService<T>, col: Column<T>): number {
  return svc.axis(col).snap;
}

/** Whether the local clock shows a time: not one in the hour summer time skips. */
function shown(n: number): boolean {
  return Math.abs(dayNumber(fromDayNumber(n)) - n) < 1e-7;
}

/**
 * Steps of `step` from `n` until a time the clock shows: one, or more over the hour summer
 * time skips (a time in it would be written an hour later, and a step back would go forward).
 */
function stepsTo(n: number, step: number): number {
  let k = 1;
  while (k < 96 && !shown(n + k * step)) k++;
  return k * step;
}

/** The data row above (-1) or below (1) a row among those shown, if any. */
export function neighbourRow<T>(
  svc: SchedulerService<T>,
  node: RowNode<T>,
  dir: 1 | -1,
): RowNode<T> | undefined {
  const rows = svc.g.display.rows;
  for (let i = rows.indexOf(node) + dir; i >= 0 && i < rows.length; i += dir) {
    const r = rows[i];
    if (!r.group && !r.total && !r.loading) return r;
  }
  return undefined;
}

/** Makes an event the one the keyboard is on, and draws its row again to show it. */
export function makeCurrent<T>(
  svc: SchedulerService<T>,
  col: Column<T>,
  event: SchedulerEvent,
  browsing = true,
): void {
  const o = col.def.scheduler!;
  const rowId = eventResource(o, event);
  const before = svc.current;
  svc.current = { colId: col.colId, rowId, event, browsing };
  const nodes = [before?.rowId, rowId]
    .map((id) => (id === undefined ? undefined : svc.g.rows.get(id)))
    .filter((n): n is RowNode<T> => !!n);
  svc.g.renderer.invalidateRows(nodes);
}

/** Puts the focus on a row's scheduler cell. */
export function focusCell<T>(svc: SchedulerService<T>, col: Column<T>, node: RowNode<T>): void {
  const index = svc.g.display.rows.indexOf(node);
  if (index >= 0) svc.g.select.setFocused(index, col.colId);
}

/** Moves an event one step later (1) or earlier (-1). */
export function shiftEvent<T>(
  svc: SchedulerService<T>,
  col: Column<T>,
  event: SchedulerEvent,
  dir: 1 | -1,
  source: 'keyboard' | 'menu',
): boolean {
  const o = col.def.scheduler!;
  const span = eventSpan(o, event);
  if (!span) return false;
  const d = stepsTo(span.start, dir * stepOf(svc, col));
  const ok = changeEvent(
    svc,
    col,
    event,
    { start: span.start + d, end: span.end + d, resource: eventResource(o, event) },
    source,
  );
  if (ok) announceEvent(svc.g, col, event);
  return ok;
}

/** Makes an event one step longer (1) or shorter (-1); it keeps a step (or what it had). */
export function stretchEvent<T>(
  svc: SchedulerService<T>,
  col: Column<T>,
  event: SchedulerEvent,
  dir: 1 | -1,
  source: 'keyboard' | 'menu',
): boolean {
  const o = col.def.scheduler!;
  const span = eventSpan(o, event);
  if (!span) return false;
  const step = stepOf(svc, col);
  const min = Math.min(step, span.end - span.start);
  const end = Math.max(span.start + min, span.end + stepsTo(span.end, dir * step));
  const ok = changeEvent(
    svc,
    col,
    event,
    { start: span.start, end, resource: eventResource(o, event) },
    source,
  );
  if (ok) announceEvent(svc.g, col, event);
  return ok;
}

/** Moves an event to the row above (-1) or below (1), keeping its time. */
export function moveToRow<T>(
  svc: SchedulerService<T>,
  col: Column<T>,
  event: SchedulerEvent,
  dir: 1 | -1,
  source: 'keyboard' | 'menu',
): boolean {
  const { g } = svc;
  const o = col.def.scheduler!;
  const span = eventSpan(o, event);
  const node = g.rows.get(eventResource(o, event));
  const next = node && neighbourRow(svc, node, dir);
  if (!span || !next) return false;
  const ok = changeEvent(
    svc,
    col,
    event,
    { start: span.start, end: span.end, resource: String(next.id) },
    source,
  );
  if (ok) {
    if (source === 'keyboard') {
      makeCurrent(svc, col, event);
      focusCell(svc, col, next);
    }
    announceEvent(g, col, event, true);
  }
  return ok;
}

/**
 * Adds an event on a row: from `at` (snapped down), else after the row's last event (or at
 * the start of the axis), an hour long on an hour scale, else a day (or a snap, if longer).
 */
export function addEventOn<T>(
  svc: SchedulerService<T>,
  col: Column<T>,
  node: RowNode<T>,
  source: 'menu' | 'keyboard',
  at?: number,
): SchedulerEvent | null {
  const axis = svc.axis(col);
  const length = Math.max(axis.snap, axis.lower === 'hour' ? 1 / 24 : 1);
  let start = at;
  if (start === undefined) {
    const placed = svc.placed(col, String(node.id));
    start = placed.length ? Math.max(...placed.map((p) => p.span.end)) : axis.range.from;
  }
  start = Math.round(Math.floor(start / axis.snap + 1e-9) * axis.snap * 1440) / 1440;
  const event = createEvent(
    svc,
    col,
    { start, end: start + length, resource: String(node.id) },
    source,
  );
  if (event) {
    makeCurrent(svc, col, event);
    announceEvent(svc.g, col, event, false, svc.g.text('schedulerAdded'));
  }
  return event;
}

/** Removes an event and reads that out. */
export function deleteEvent<T>(
  svc: SchedulerService<T>,
  col: Column<T>,
  event: SchedulerEvent,
  domEvent?: Event,
): boolean {
  const o = col.def.scheduler!;
  const span = eventSpan(o, event);
  const ok = removeEvent(svc, col, event, domEvent);
  if (ok && span) announceEvent(svc.g, col, event, false, svc.g.text('schedulerRemoved'));
  return ok;
}

/** The names of the rows above and below a row, for the menu. */
export function neighbourNames<T>(
  svc: SchedulerService<T>,
  col: Column<T>,
  node: RowNode<T>,
): { up?: [RowNode<T>, string]; down?: [RowNode<T>, string] } {
  const up = neighbourRow(svc, node, -1);
  const down = neighbourRow(svc, node, 1);
  return {
    up: up && [up, resourceName(svc.g, col, up)],
    down: down && [down, resourceName(svc.g, col, down)],
  };
}
