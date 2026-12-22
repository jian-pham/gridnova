// Times of day, as seconds since midnight: what the `time` editor and its cells work with.

/**
 * The time of day a cell value holds, in seconds: a Date, a timestamp, `HH:mm`, `HH:mm:ss`
 * or ISO date-time text. Null when it holds none.
 */
export function timeOfValue(v: unknown): number | null {
  if (v instanceof Date)
    return isNaN(v.getTime()) ? null : v.getHours() * 3600 + v.getMinutes() * 60 + v.getSeconds();
  if (typeof v === 'number' && Number.isFinite(v)) return timeOfValue(new Date(v));
  if (typeof v !== 'string') return null;
  const t = /(?:^|T|\s)(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(v.trim());
  if (!t) return null;
  const [h, m, s] = [+t[1], +t[2], t[3] === undefined ? 0 : +t[3]];
  if (h > 23 || m > 59 || s > 59) return null;
  return h * 3600 + m * 60 + s;
}

/** Seconds since midnight as a Date of no particular day, for the date formatters. */
export const secondsToDate = (seconds: number): Date =>
  new Date(2000, 0, 1, Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60);
