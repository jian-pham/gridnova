/** Values for a fill-handle drag, Excel style. */

const DAY = 86_400_000;
const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const TRAILING_INT = /^(.*?)(\d+)$/;

/**
 * Continues `source` into `count` more cells.
 *
 * - Numbers with a constant step (two or more) continue: 1, 2 → 3, 4.
 * - Dates (Date or `YYYY-MM-DD`) with a constant step in days continue the same way.
 * - Text ending in a number counts on, from one value too: "Item 1" → "Item 2".
 * - Anything else repeats the source in order.
 *
 * `invert` (Ctrl held) swaps copy and series: one number counts by 1, a series is copied.
 * With `backwards` the cells lie before the source (fill up or left); the result is always
 * ordered from the cell nearest the source outwards.
 */
export function fillValues(
  source: readonly unknown[],
  count: number,
  backwards = false,
  invert = false,
): unknown[] {
  const n = source.length;
  if (!n || count <= 0) return [];
  const series = invert
    ? n === 1 && typeof source[0] === 'number'
      ? countOn(source, 1)
      : null
    : detect(source);
  const out: unknown[] = [];
  for (let i = 1; i <= count; i++) {
    if (series) out.push(series(backwards ? -i : n - 1 + i));
    // repeat: walking away from the source, forwards from its start, backwards from its end
    else out.push(source[backwards ? (((n - i) % n) + n) % n : (i - 1) % n]);
  }
  return out;
}

/** A function from position (0 = first source cell, negative = before it) to value, or null. */
type Series = (pos: number) => unknown;

function detect(source: readonly unknown[]): Series | null {
  if (source.length >= 2) {
    const nums = source.map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : null));
    if (nums.every((v) => v !== null)) return linear(nums as number[], (v) => roundStep(v));
    const days = source.map(dayOf);
    if (days.every((d) => d !== null)) {
      const asDate = source[0] instanceof Date;
      return linear(days as number[], (d) => {
        const date = new Date(d * DAY);
        return asDate ? localDate(date) : date.toISOString().slice(0, 10);
      });
    }
  }
  return countOn(source, null);
}

/** Continues values with a constant step, or null when the step changes. */
function linear(values: number[], make: (v: number) => unknown): Series | null {
  const step = values[1] - values[0];
  for (let i = 2; i < values.length; i++) {
    if (Math.abs(values[i] - values[i - 1] - step) > 1e-9 * Math.max(1, Math.abs(step)))
      return null;
  }
  return (pos) => make(values[0] + step * pos);
}

/**
 * Text with a trailing number counts on from it, keeping its padding ("A09" → "A10").
 * With `step` set, plain numbers count too (Ctrl-drag of one number).
 */
function countOn(source: readonly unknown[], step: number | null): Series | null {
  if (step !== null && source.length === 1 && typeof source[0] === 'number') {
    const v = source[0];
    return (pos) => roundStep(v + step * pos);
  }
  const parts = source.map((v) => (typeof v === 'string' ? TRAILING_INT.exec(v) : null));
  if (!parts.every((m) => m && m[1] === parts[0]![1])) return null;
  const nums = parts.map((m) => Number(m![2]));
  const by = nums.length >= 2 ? nums[1] - nums[0] : 1;
  for (let i = 2; i < nums.length; i++) if (nums[i] - nums[i - 1] !== by) return null;
  const prefix = parts[0]![1];
  const width = parts[0]![2].startsWith('0') ? parts[0]![2].length : 0;
  return (pos) => {
    const v = nums[0] + by * pos;
    return v < 0 ? `${prefix}${v}` : `${prefix}${String(v).padStart(width, '0')}`;
  };
}

/** Whole days since the epoch for a Date or `YYYY-MM-DD`, or null. */
function dayOf(v: unknown): number | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    return Math.round(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate()) / DAY);
  }
  const m = typeof v === 'string' ? ISO_DAY.exec(v) : null;
  return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY) : null;
}

/** A UTC day as a local Date at midnight. */
function localDate(utc: Date): Date {
  return new Date(utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate());
}

/** Drops float noise from repeated steps: 0.1 + 0.2 → 0.3. */
function roundStep(v: number): number {
  return Math.round(v * 1e10) / 1e10;
}
