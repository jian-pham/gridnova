/**
 * The parts of a cell format drawn as background images: a gradient fill (`gradient`, CSS
 * text the Excel import writes and the export reads back) and diagonal borders. Shared by the
 * grid's cells, print, and the Excel reader and writer, so they agree on one meaning.
 */
import type { CellFormat } from '../types/cells';
import { toArgb } from './xlsx';
import { cssBorder } from './pdf/table';

/** One color stop: `position` from 0 to 1, `color` as `#rrggbb`. */
export interface GradientStop {
  position: number;
  color: string;
}

/**
 * A gradient as Excel stores one: `linear` at `degree` (0 runs left to right, 90 top to
 * bottom, clockwise), or `path` from a centre at `left` / `top` (0 to 1) outwards.
 */
export type CellGradient =
  | { type: 'linear'; degree: number; stops: GradientStop[] }
  | { type: 'path'; left: number; top: number; stops: GradientStop[] };

/** `#rrggbb` of a CSS color `toArgb` reads, or null. */
const hexOf = (css: string) => {
  const argb = toArgb(css);
  return argb ? `#${argb.slice(2).toLowerCase()}` : null;
};

/** Splits on commas outside brackets. */
const args = (s: string) => s.split(/,(?![^(]*\))/).map((a) => a.trim());

const pct = (n: number) => `${Math.round(n * 10000) / 100}%`;

/**
 * Reads a `linear-gradient()` or `radial-gradient()` of at least two stops whose colors are
 * hex or `rgb()`, as Excel's gradient; null for anything else (an image, a named color, a
 * repeating gradient). Stops without a position are spread evenly, as CSS does.
 */
export function parseGradient(css: string | undefined): CellGradient | null {
  const m = /^\s*(linear|radial)-gradient\((.*)\)\s*$/i.exec(css ?? '');
  if (!m) return null;
  const list = args(m[2]);
  const linear = m[1].toLowerCase() === 'linear';
  let degree = 90;
  let left = 0.5;
  let top = 0.5;
  const head = list[0]?.toLowerCase() ?? '';
  if (linear) {
    const deg = /^(-?\d*\.?\d+)deg$/.exec(head);
    const SIDES: Record<string, number> = {
      'to top': 0,
      'to right': 90,
      'to bottom': 180,
      'to left': 270,
    };
    // CSS angles run clockwise from "to top"; Excel's from "to right"
    const angle = deg ? Number(deg[1]) : SIDES[head];
    if (angle !== undefined) {
      list.shift();
      degree = (((angle - 90) % 360) + 360) % 360;
    }
  } else if (/^(circle|ellipse|at\b|closest|farthest)/.test(head)) {
    list.shift();
    const at = /\bat\s+(-?\d*\.?\d+)%\s+(-?\d*\.?\d+)%/.exec(head);
    if (at) {
      left = Math.min(1, Math.max(0, Number(at[1]) / 100));
      top = Math.min(1, Math.max(0, Number(at[2]) / 100));
    }
  }
  const stops: Array<{ position: number | null; color: string }> = [];
  for (const a of list) {
    const p = /\s(-?\d*\.?\d+)%$/.exec(a);
    const color = hexOf(p ? a.slice(0, p.index) : a);
    if (!color) return null;
    stops.push({ color, position: p ? Math.min(1, Math.max(0, Number(p[1]) / 100)) : null });
  }
  if (stops.length < 2) return null;
  const n = stops.length - 1;
  const out = stops.map((s, i) => ({ color: s.color, position: s.position ?? i / n }));
  return linear ? { type: 'linear', degree, stops: out } : { type: 'path', left, top, stops: out };
}

/** A gradient as the CSS `parseGradient` reads back. */
export function gradientCss(g: CellGradient): string {
  const stops = g.stops.map((s) => `${s.color} ${pct(s.position)}`).join(', ');
  return g.type === 'linear'
    ? `linear-gradient(${Math.round(((g.degree + 90) % 360) * 100) / 100}deg, ${stops})`
    : `radial-gradient(circle at ${pct(g.left)} ${pct(g.top)}, ${stops})`;
}

/**
 * A diagonal line over a cell as a background image: `down` from the top left to the bottom
 * right corner, `up` from the bottom left to the top right. Null for no border.
 */
export function diagonalCss(css: string | undefined, dir: 'up' | 'down'): string | null {
  const b = cssBorder(css);
  if (!b) return null;
  const color = b.color ?? '#000000';
  const half = Math.round(b.width * 50) / 100;
  // a corner direction puts the 50% line through the two other corners
  const to = dir === 'down' ? 'to top right' : 'to bottom right';
  return (
    `linear-gradient(${to}, transparent calc(50% - ${half}px), ${color} calc(50% - ${half}px), ` +
    `${color} calc(50% + ${half}px), transparent calc(50% + ${half}px))`
  );
}

/**
 * The background images of a format: diagonal borders over the gradient. Rebuilt from what
 * was read, so no other CSS (an image URL) gets through. Undefined when there are none.
 */
export function cellImages(f: CellFormat): string | undefined {
  const g = parseGradient(f.gradient);
  const list = [
    diagonalCss(f.borderDiagonalDown, 'down'),
    diagonalCss(f.borderDiagonalUp, 'up'),
    g && gradientCss(g),
  ].filter((x): x is string => !!x);
  return list.length ? list.join(', ') : undefined;
}
