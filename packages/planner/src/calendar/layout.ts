// Where events go: lanes of bars across the days of a week (the month view and the all-day
// row), and side-by-side columns of overlapping events in a day of the time grid.
import { byStart, dayStart, daysBetween, minuteOfDay, plusDays, type Item } from './dates';

/** A piece of an event inside one week row: the days it covers there, and its lane. */
export interface Segment<I extends Item = Item> {
  item: I;
  /** The first day it covers in the row, from 0. */
  col: number;
  /** Days it covers in the row. */
  span: number;
  /** The event starts in this row (else it goes on from the row before). */
  head: boolean;
  /** The event ends in this row (else it goes on in the row after). */
  tail: boolean;
  /** Its lane from the top, from 0. */
  lane: number;
}

/** The days an event covers: from its start day to the day of its last moment. */
export function coveredDays(item: Item): { first: Date; last: Date } {
  const first = dayStart(item.start);
  const last = item.allDay
    ? plusDays(item.end, -1)
    : dayStart(new Date(Math.max(item.start.getTime(), item.end.getTime() - 1)));
  return { first, last: last < first ? first : last };
}

/**
 * The segments of `items` in the row of `days` days from `start`, each in the lowest lane free
 * over all its days: earlier and longer events higher up.
 */
export function rowSegments<I extends Item>(items: I[], start: Date, days: number): Segment<I>[] {
  const out: Segment<I>[] = [];
  for (const item of [...items].sort(byStart)) {
    const { first, last } = coveredDays(item);
    const a = daysBetween(start, first);
    const b = daysBetween(start, last);
    if (b < 0 || a >= days) continue;
    const col = Math.max(0, a);
    const end = Math.min(days - 1, b);
    out.push({ item, col, span: end - col + 1, head: a >= 0, tail: b < days, lane: 0 });
  }
  // lanes[l][d]: lane l is taken on day d
  const lanes: boolean[][] = [];
  for (const s of out) {
    let lane = 0;
    for (; ; lane++) {
      const row = (lanes[lane] ??= []);
      let free = true;
      for (let d = s.col; d < s.col + s.span; d++) if (row[d]) free = false;
      if (free) {
        for (let d = s.col; d < s.col + s.span; d++) row[d] = true;
        break;
      }
    }
    s.lane = lane;
  }
  return out;
}

/** The segments that cover day `col` of a row. */
export const segmentsOn = <I extends Item>(segments: Segment<I>[], col: number): Segment<I>[] =>
  segments.filter((s) => s.col <= col && col < s.col + s.span);

/** A timed event's piece in one day column of the time grid. */
export interface Placed<I extends Item = Item> {
  item: I;
  /** Minutes from the column's top (the day's start hour). */
  top: number;
  /** Minutes from the column's top to the piece's end. */
  bottom: number;
  /** Its column among the events it overlaps, from 0. */
  col: number;
  /** Columns in its group of overlapping events. */
  cols: number;
  /** The event starts on this day (else it goes on from the day before). */
  head: boolean;
  /** The event ends on this day. */
  tail: boolean;
}

/**
 * Lays out the timed events of one day between `fromMinute` and `toMinute` of it: events that
 * overlap (directly or through others) share the width, each in the first column free when it
 * starts.
 */
export function placeDay<I extends Item>(
  items: I[],
  day: Date,
  fromMinute: number,
  toMinute: number,
): Placed<I>[] {
  const next = plusDays(day, 1);
  const pieces: Placed<I>[] = [];
  for (const item of [...items].sort(byStart)) {
    if (!(item.start < next && item.end > day)) continue;
    const head = item.start >= day;
    const tail = item.end <= next;
    const s = head ? minuteOfDay(item.start) : 0;
    const e = tail ? (item.end.getTime() === next.getTime() ? 1440 : minuteOfDay(item.end)) : 1440;
    const top = Math.max(s, fromMinute) - fromMinute;
    const bottom = Math.min(Math.max(e, s + 1), toMinute) - fromMinute;
    if (bottom <= 0 || top >= toMinute - fromMinute) continue;
    pieces.push({ item, top, bottom: Math.max(bottom, top + 1), col: 0, cols: 1, head, tail });
  }
  let group: Placed<I>[] = [];
  let groupEnd = -Infinity;
  const ends: number[] = [];
  const close = () => {
    for (const p of group) p.cols = ends.length;
    group = [];
    ends.length = 0;
  };
  for (const p of pieces) {
    // a piece that starts after every piece of the group has ended starts a new group
    if (p.top >= groupEnd) {
      close();
      groupEnd = p.bottom;
    } else groupEnd = Math.max(groupEnd, p.bottom);
    let col = ends.findIndex((end) => end <= p.top);
    if (col < 0) col = ends.length;
    ends[col] = p.bottom;
    p.col = col;
    group.push(p);
  }
  close();
  return pieces;
}
