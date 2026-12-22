// Changing a scheduler's events: moving one (in time or to another row), changing its
// length, adding and removing. Each asks the app first (`onEventChange`, `onEventCreate`,
// `onEventRemove`), writes into the event objects (and the column's array), and is one undo
// step. What changed is read out.
import type { GridCore } from '../../core/GridCore';
import type { Column } from '../../model/ColumnModel';
import type { RowNode, SchedulerEvent, SchedulerOptions } from '../../types';
import { fromDayNumber } from '../../utils/days';
import {
  eventResource,
  eventSpan,
  eventText,
  schedulerEvents,
  schedulerFields,
} from '../../utils/schedule';
import { getPath, setPath } from '../../utils/value';
import type { SchedulerService } from './SchedulerService';
import { writeTime } from './time';

/** Where an event is to be: start and end (day numbers) and its row's id. */
export interface Place {
  start: number;
  end: number;
  resource: string;
}

/** The name of a row in menus and announcements: `resourceName`, else its first other column. */
export function resourceName<T>(g: GridCore<T>, col: Column<T>, node: RowNode<T>): string {
  const o = col.def.scheduler!;
  const own = o.resourceName;
  if (typeof own === 'function') return String(own(node.data) ?? '');
  if (typeof own === 'string') return String(getPath(node.data, own) ?? '');
  const other = g.columns.displayed.find(
    (c) => c !== col && !c.special && c.def.renderer !== 'scheduler',
  );
  if (!other) return String(node.id);
  const text = other.format(other.valueOf(node), g.cellParams(node, other, -1), g.opts.locale);
  return text || String(node.id);
}

/** Reads out an event as it is now, on its row. */
export function announceEvent<T>(
  g: GridCore<T>,
  col: Column<T>,
  event: SchedulerEvent,
  withRow = false,
  extra = '',
): void {
  const o = col.def.scheduler!;
  const span = eventSpan(o, event);
  if (!span) return;
  let text = eventText(o, event, span, g.opts.locale);
  if (withRow) {
    const node = g.rows.get(eventResource(o, event));
    if (node) text = `${text}, ${resourceName(g, col, node)}`;
  }
  g.announcer.announce(extra ? `${text}, ${extra}` : text);
}

/** The fields of an event a change writes, as they are now (`undefined`: the field is absent). */
type Saved = Array<[string, unknown, boolean]>;

function save(event: SchedulerEvent, fields: string[]): Saved {
  return fields.map((f) => [f, getPath(event, f), !f.includes('.') && f in event]);
}

function restore(event: SchedulerEvent, saved: Saved): void {
  for (const [f, v, had] of saved) {
    if (!had && !f.includes('.')) delete event[f];
    else setPath(event, f, v);
  }
}

/** A row id written in the form the event held it: a number stays a number. */
function idLike(old: unknown, id: string): unknown {
  return typeof old === 'number' && /^-?\d+(\.\d+)?$/.test(id) ? Number(id) : id;
}

/**
 * Moves an event or changes its length. Refused (false) when nothing changes or
 * `onEventChange` returns false.
 */
export function changeEvent<T>(
  svc: SchedulerService<T>,
  col: Column<T>,
  event: SchedulerEvent,
  to: Place,
  source: 'drag' | 'keyboard' | 'menu' | 'api',
): boolean {
  const { g } = svc;
  const o = col.def.scheduler!;
  const f = schedulerFields(o);
  const span = eventSpan(o, event);
  if (!span) return false;
  const oldResource = eventResource(o, event);
  const end = Math.max(to.start, to.end);
  const same = (a: number, b: number) => Math.abs(a - b) < 1e-7;
  if (same(span.start, to.start) && same(span.end, end) && oldResource === to.resource)
    return false;
  const ok = o.onEventChange?.({
    event,
    colId: col.colId,
    source,
    start: fromDayNumber(to.start),
    end: fromDayNumber(end),
    resourceId: to.resource,
    oldStart: fromDayNumber(span.start),
    oldEnd: fromDayNumber(span.end),
    oldResourceId: oldResource,
  });
  if (ok === false) return false;
  const before = save(event, [f.start, f.end, f.resource]);
  const startLike = getPath(event, f.start);
  const endLike = getPath(event, f.end);
  if (!same(span.start, to.start)) setPath(event, f.start, writeTime(startLike, to.start));
  const hadEnd = endLike !== undefined && endLike !== null && endLike !== '';
  // a moment (no end) stays one while only moved; given a length, it gets an end
  if (hadEnd ? !same(span.end, end) : end > to.start + 1e-7)
    setPath(event, f.end, writeTime(hadEnd ? endLike : startLike, end));
  if (oldResource !== to.resource)
    setPath(event, f.resource, idLike(getPath(event, f.resource), to.resource));
  const after = save(event, [f.start, f.end, f.resource]);
  g.history.push({
    kind: 'sheet',
    undo: () => {
      restore(event, before);
      svc.changed();
    },
    redo: () => {
      restore(event, after);
      svc.changed();
    },
  });
  svc.changed();
  return true;
}

/** The form new events write their times in: the first event's, else `Date` objects. */
function timeLike(o: SchedulerOptions): unknown {
  const f = schedulerFields(o);
  for (const ev of schedulerEvents(o)) {
    const v = getPath(ev, f.start);
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return new Date();
}

/**
 * Adds an event at a place, after `onEventCreate` (which may change it, or refuse it with
 * false). With an array of events it joins the array, as one undo step; with a function the
 * app adds it in `onEventCreate`. Returns the event, or null when refused.
 */
export function createEvent<T>(
  svc: SchedulerService<T>,
  col: Column<T>,
  at: Place,
  source: 'drag' | 'menu' | 'keyboard',
): SchedulerEvent | null {
  const { g } = svc;
  const o = col.def.scheduler!;
  const f = schedulerFields(o);
  const like = timeLike(o);
  const sample = schedulerEvents(o).find((e) => getPath(e, f.resource) !== undefined);
  const event: SchedulerEvent = {};
  setPath(event, f.resource, idLike(sample ? getPath(sample, f.resource) : undefined, at.resource));
  setPath(event, f.start, writeTime(like, at.start));
  setPath(event, f.end, writeTime(like, at.end));
  setPath(event, f.title, '');
  const ok = o.onEventCreate?.({
    event,
    colId: col.colId,
    source,
    start: fromDayNumber(at.start),
    end: fromDayNumber(at.end),
    resourceId: at.resource,
  });
  if (ok === false) return null;
  const list = o.events;
  if (Array.isArray(list)) {
    list.push(event);
    g.history.push({
      kind: 'sheet',
      undo: () => {
        const i = list.indexOf(event);
        if (i >= 0) list.splice(i, 1);
        svc.changed();
      },
      redo: () => {
        list.push(event);
        svc.changed();
      },
    });
  }
  svc.changed();
  return event;
}

/**
 * Removes an event, after `onEventRemove` (false keeps it). With an array of events it
 * leaves the array, as one undo step; with a function the app removes it there.
 */
export function removeEvent<T>(
  svc: SchedulerService<T>,
  col: Column<T>,
  event: SchedulerEvent,
  domEvent?: Event,
): boolean {
  const { g } = svc;
  const o = col.def.scheduler!;
  const ok = o.onEventRemove?.({
    event,
    colId: col.colId,
    resourceId: eventResource(o, event),
    domEvent,
  });
  if (ok === false) return false;
  const list = o.events;
  if (Array.isArray(list)) {
    const at = list.indexOf(event);
    if (at < 0) return false;
    list.splice(at, 1);
    g.history.push({
      kind: 'sheet',
      undo: () => {
        list.splice(Math.min(at, list.length), 0, event);
        svc.changed();
      },
      redo: () => {
        const i = list.indexOf(event);
        if (i >= 0) list.splice(i, 1);
        svc.changed();
      },
    });
  }
  if (svc.current?.event === event) svc.current = null;
  svc.changed();
  return true;
}
