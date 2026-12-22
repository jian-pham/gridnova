// Times of day, as minutes since midnight: what the `time` editor and its cells work with.

/** The time of day a cell value holds, in minutes: a Date, a timestamp, `HH:mm` or ISO text. */
export function timeOfValue(v: unknown): number | null {
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v.getHours() * 60 + v.getMinutes();
  if (typeof v === 'number' && Number.isFinite(v)) return timeOfValue(new Date(v));
  if (typeof v !== 'string') return null;
  const t = /(?:^|T|\s)(\d{1,2}):(\d{2})/.exec(v.trim());
  if (!t || +t[1] > 23 || +t[2] > 59) return null;
  return +t[1] * 60 + +t[2];
}

/** Minutes since midnight as a Date of no particular day, for the date formatters. */
export const minutesToDate = (minutes: number): Date =>
  new Date(2000, 0, 1, Math.floor(minutes / 60), minutes % 60);
