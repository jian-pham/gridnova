// The scheduler's state for one grid: each scheduler column's events indexed by row (in
// lanes, so overlapping events stack), its axis, and the event the keyboard is on. Events
// are the app's objects; the index is worked out again when the list (its identity) or
// `version` changes.
import type { GridCore } from '../../core/GridCore';
import type { FeatureService } from '../../core/modules';
import type { Column } from '../../model/ColumnModel';
import type { RowNode, SchedulerEvent, SchedulerOptions } from '../../types';
import {
  eventResource,
  eventSpan,
  eventsByResource,
  schedulerEvents,
  type EventSpan,
} from '../../utils/schedule';
import { dayOf } from '../../utils/days';
import { changeEvent } from './edit';
import { rangeFrom, scalesOf, snapOf, type Range, type SchedulerUnit } from './time';
import { schedulerKey } from './keys';

/** An event placed on its row: its time and its lane (0 at the top). */
export interface Placed {
  event: SchedulerEvent;
  span: EventSpan;
  lane: number;
}

/** A column's events by row, with the number of lanes each row needs. */
interface Index {
  source: readonly SchedulerEvent[];
  version: number;
  rows: Map<string, { placed: Placed[]; lanes: number }>;
  range: Range;
}

/** Where a column's axis is: its range, pixels a day, scales and snap step (days). */
export interface Axis {
  range: Range;
  perDay: number;
  lower: SchedulerUnit;
  upper: SchedulerUnit;
  snap: number;
}

/**
 * Lanes for a row's events in time order: each goes in the first lane free at its start, so
 * events that overlap sit one above the other. A moment takes a sliver of time.
 */
export function placeInLanes(list: Array<{ event: SchedulerEvent; span: EventSpan }>): {
  placed: Placed[];
  lanes: number;
} {
  const ends: number[] = [];
  const placed = list.map(({ event, span }) => {
    let lane = ends.findIndex((end) => end <= span.start);
    if (lane < 0) lane = ends.length;
    ends[lane] = Math.max(span.end, span.start + 1e-6);
    return { event, span, lane };
  });
  return { placed, lanes: Math.max(1, ends.length) };
}

/**
 * Whether two lists hold the same events in the same order: a function that builds a new
 * array on each call (`() => all.filter(...)`) is then not read as a change on every paint.
 */
function sameList(a: readonly SchedulerEvent[], b: readonly SchedulerEvent[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** The event the keyboard is on: its column and row, and whether arrows go between events. */
export interface Current {
  colId: string;
  rowId: string;
  event: SchedulerEvent;
  browsing: boolean;
}

export class SchedulerService<T> implements FeatureService {
  /** Bumped by every change the grid makes to events, and by `setEvents`. */
  version = 0;
  /** The event the keyboard is on, if any. */
  current: Current | null = null;
  private readonly indexes = new WeakMap<Column<T>, Index>();
  /** A redraw `painted` started: the paint it causes must not start another. */
  private following = false;
  /** Gives up the drag under way, if any (set by `drag.ts`, called on destroy). */
  dragging: (() => void) | null = null;
  private readonly off: () => void;

  constructor(readonly g: GridCore<T>) {
    this.off = g.events.on('cellKeyDown', (e) => {
      schedulerKey(g, this, e, e.event);
    });
  }

  /** The scheduler columns shown. */
  columns(): Column<T>[] {
    return this.g.columns.displayed.filter(
      (c) => c.def.renderer === 'scheduler' && c.def.scheduler,
    );
  }

  /** A column's index, worked out again when its events or `version` changed. */
  private index(col: Column<T>): Index {
    const o = col.def.scheduler!;
    const source = schedulerEvents(o);
    const known = this.indexes.get(col);
    if (known && known.version === this.version && sameList(known.source, source)) {
      known.source = source;
      return known;
    }
    const rows = new Map<string, { placed: Placed[]; lanes: number }>();
    const spans: EventSpan[] = [];
    for (const [id, list] of eventsByResource(o, source)) {
      rows.set(id, placeInLanes(list));
      for (const x of list) spans.push(x.span);
    }
    const index: Index = { source, version: this.version, rows, range: rangeFrom(o, spans) };
    this.indexes.set(col, index);
    return index;
  }

  /** The events on a row, placed in lanes, in time order. */
  placed(col: Column<T>, rowId: string): Placed[] {
    return this.index(col).rows.get(rowId)?.placed ?? [];
  }

  /** The lanes a row needs (at least one). */
  lanes(col: Column<T>, rowId: string): number {
    return this.index(col).rows.get(rowId)?.lanes ?? 1;
  }

  /** The height of a lane: the column's `laneHeight`, else the grid's row height. */
  laneHeight(col: Column<T>): number {
    const h = col.def.scheduler?.laneHeight;
    return h && h > 0 ? h : this.g.rowHeight;
  }

  /**
   * The height a row needs for its lanes (the grid keeps the taller of it and its own), or
   * undefined for a group or total row.
   */
  rowHeight(col: Column<T>, node: RowNode<T>): number | undefined {
    if (node.group || node.total) return undefined;
    return this.lanes(col, String(node.id)) * this.laneHeight(col);
  }

  /** A column's axis: its range, pixels a day, scales and snap step. */
  axis(col: Column<T>): Axis {
    const o = col.def.scheduler!;
    const range = this.index(col).range;
    const perDay = col.width / (range.to - range.from);
    const [lower, upper] = scalesOf(o.scale, perDay);
    return { range, perDay, lower, upper, snap: snapOf(o, lower) };
  }

  /** Whether a column's events can be changed: its `editable` and the column's. */
  editable(col: Column<T>): boolean {
    return col.def.scheduler?.editable !== false && col.def.editable !== false;
  }

  /** The event the keyboard is on in a cell, when it is still on that row. */
  currentIn(col: Column<T>, rowId: string): Current | null {
    const c = this.current;
    if (!c || c.colId !== col.colId || c.rowId !== rowId) return null;
    return this.placed(col, rowId).some((p) => p.event === c.event) ? c : null;
  }

  /** Something changed events: heights and every row in view are worked out again. */
  changed(): void {
    this.version++;
    this.g.heights.invalidate();
    this.following = true;
    try {
      // a range worked out from the events may have moved: the scales follow
      const o = (c: Column<T>) => c.def.scheduler!;
      if (this.columns().some((c) => o(c).from === undefined || o(c).to === undefined))
        this.g.header.render();
      this.g.renderer.redrawBody();
    } finally {
      this.following = false;
    }
  }

  /** The events of a column (`grid.getSchedulerEvents`). */
  getEvents(colId: string): readonly SchedulerEvent[] {
    const o = this.options(colId);
    return o ? schedulerEvents(o) : [];
  }

  /**
   * Gives a column a new list of events (`grid.setSchedulerEvents`), or with the same list,
   * draws it again after the app changed events in place.
   */
  setEvents(colId: string, events: SchedulerOptions['events']): void {
    const col = this.g.columns.get(colId);
    if (!col?.def.scheduler) return;
    if (events !== col.def.scheduler.events) col.def.scheduler = { ...col.def.scheduler, events };
    this.current = null;
    this.changed();
  }

  /** Moves or changes an event from code (`grid.updateSchedulerEvent`). */
  update(
    colId: string,
    event: SchedulerEvent,
    changes: {
      start?: Date | string | number;
      end?: Date | string | number;
      resourceId?: string | number;
    },
  ): boolean {
    const col = this.g.columns.get(colId);
    const o = col?.def.renderer === 'scheduler' ? col.def.scheduler : undefined;
    const span = o && eventSpan(o, event);
    if (!col || !o || !span) return false;
    const start = changes.start !== undefined ? dayOf(changes.start) : span.start;
    const end = changes.end !== undefined ? dayOf(changes.end) : span.end;
    if (start === null || end === null || !Number.isFinite(start) || !Number.isFinite(end))
      return false;
    const resource =
      changes.resourceId !== undefined ? String(changes.resourceId) : eventResource(o, event);
    return changeEvent(this, col, event, { start, end, resource }, 'api');
  }

  private options(colId: string): SchedulerOptions | undefined {
    const col = this.g.columns.get(colId);
    return col?.def.renderer === 'scheduler' ? col.def.scheduler : undefined;
  }

  /**
   * After the rows in view were painted: when a column's list is another one than it was
   * indexed for (an app that returns a new array), heights and rows follow it.
   */
  painted(): void {
    if (this.following) return;
    const stale = this.columns().some((col) => {
      const known = this.indexes.get(col);
      return !!known && !sameList(known.source, schedulerEvents(col.def.scheduler!));
    });
    if (stale) this.changed();
  }

  destroy(): void {
    this.dragging?.();
    this.off();
    this.current = null;
  }
}

declare module '../../core/modules' {
  interface FeatureServices<T> {
    scheduler: SchedulerService<T>;
  }
}
