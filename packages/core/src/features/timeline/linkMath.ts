// What a link asks of the dates of the two tasks, by its type and lag, in day numbers.
import type { LinkType } from './fields';
import type { Span } from './time';

/** Less than this (a minute, in days) counts as nothing: dates with times round. */
export const NONE = 1 / 1440;

const length = (s: Span) => s.end - s.start;

/**
 * The earliest start a link lets the waiting task have: finish to start, its start after the
 * other's end; start to start, after its start; finish to finish, its end after the other's
 * end; start to finish, its end after the other's start. The lag adds days.
 */
export function earliestStart(type: LinkType, lag: number, before: Span, task: Span): number {
  switch (type) {
    case 'SS':
      return before.start + lag;
    case 'FF':
      return before.end + lag - length(task);
    case 'SF':
      return before.start + lag - length(task);
    default:
      return before.end + lag;
  }
}

/** Whether the waiting task starts earlier than the link lets it. */
export function isLate(type: LinkType, lag: number, before: Span, task: Span): boolean {
  return task.start < earliestStart(type, lag, before, task) - NONE;
}

/**
 * The latest end the task waited for may have, given the latest start of the task that
 * waits (the backward pass of the critical path).
 */
export function latestEnd(
  type: LinkType,
  lag: number,
  before: Span,
  task: Span,
  taskLateStart: number,
): number {
  const lateEnd = taskLateStart + length(task);
  switch (type) {
    case 'SS':
      return taskLateStart - lag + length(before);
    case 'FF':
      return lateEnd - lag;
    case 'SF':
      return lateEnd - lag + length(before);
    default:
      return taskLateStart - lag;
  }
}

/** Whether a link leaves the waiting task no room: it starts when the link lets it, or before. */
export function isTight(type: LinkType, lag: number, before: Span, task: Span): boolean {
  return task.start - earliestStart(type, lag, before, task) < NONE;
}

/** The link's type and lag for people, when they are not the plain finish to start: `SS+2`. */
export function typeText(type: LinkType, lag: number): string {
  if (type === 'FS' && !lag) return '';
  return `${type}${lag ? (lag > 0 ? '+' : '') + lag : ''}`;
}
