import type { CellParams, ConditionalFormat } from '../types';
import type { GridCore } from '../core/GridCore';
import { Column } from '../model/ColumnModel';
import { matches } from '../model/filter';
import { isErrorCode } from '../formula/values';
import { rgbOf, textOn } from '../utils/color';
import { toNumber } from '../utils/value';
import { columnRange } from './sparkline';

/** Stands in for "no column" when a rule's formula is worked out (no column can be itself). */
const PROBE = new Column<unknown>({}, '__conditional', []);

function applies<T>(
  g: GridCore<T>,
  rule: ConditionalFormat<T>,
  params: CellParams<T>,
  text: () => string,
): boolean {
  const col = params.column;
  if (rule.condition && !matches(col, params.value, rule.condition, text)) return false;
  if (rule.formula) {
    const v = g.columns.evaluate(PROBE as Column<T>, rule.formula, params.row);
    if (isErrorCode(v) || !(v === true || (typeof v === 'number' && v !== 0))) return false;
  }
  if (rule.when && !rule.when(params)) return false;
  return true;
}

/** Mixes color `b` into `a` by `f` (0 to 1). */
export type ColorMix = (a: string, b: string, f: number) => string;

/** Mixing in the browser, with `color-mix`: any CSS colors. */
const cssMix: ColorMix = (a, b, f) => `color-mix(in srgb, ${b} ${Math.round(f * 100)}%, ${a})`;

/**
 * Runs a column's `conditionalFormats` for one cell: adds classes to `classes` and returns
 * the styles to set (or null). A color scale's color is in `--gn-cf-color`, made by `mix`, and
 * the text color that reads on it in `--gn-cf-text` (only between opaque hex or rgb() colors);
 * when `mix` gives an empty string the scale rule does not apply.
 */
export function conditionalFormat<T>(
  g: GridCore<T>,
  params: CellParams<T>,
  classes: string[],
  mix: ColorMix = cssMix,
): Record<string, string> | null {
  const rules = params.column.def.conditionalFormats;
  if (!rules?.length) return null;
  let style: Record<string, string> | null = null;
  let cached: string | undefined;
  const text = () =>
    (cached ??=
      params.value == null ? '' : params.column.format(params.value, params, g.opts.locale));
  for (const rule of rules) {
    if (!applies(g, rule, params, text)) continue;
    if (rule.colorScale) {
      const at = scalePoint(g, params, rule.colorScale);
      const color = at && mix(...at);
      if (color) {
        classes.push('gn-cf-scale');
        (style ??= {})['--gn-cf-color'] = color;
        const text = scaleText(...at);
        if (text) {
          classes.push('gn-cf-scale-text');
          style['--gn-cf-text'] = text;
        }
      } else continue; // not a number: the rule does not apply
    }
    if (rule.className) classes.push(rule.className);
    if (rule.style) Object.assign((style ??= {}), rule.style);
    if (rule.stop) break;
  }
  return style;
}

/** The text color that reads on color `b` mixed into `a` by `f`; null when either is unreadable. */
function scaleText(a: string, b: string, f: number): string | null {
  const x = rgbOf(a);
  const y = rgbOf(b);
  if (!x || !y) return null;
  return textOn(`rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * f)).join(',')})`);
}

/** Where the value is on the scale: two colors and the mix; null when it is not a number. */
function scalePoint<T>(
  g: GridCore<T>,
  params: CellParams<T>,
  scale: NonNullable<ConditionalFormat<T>['colorScale']>,
): [string, string, number] | null {
  const n = toNumber(params.value);
  if (n === null) return null;
  const range =
    scale.min === undefined || scale.max === undefined ? columnRange(g, params.column) : null;
  const min = scale.min ?? range!.min;
  const max = scale.max ?? range!.max;
  const t = max > min ? Math.max(0, Math.min(1, (n - min) / (max - min))) : 0.5;
  const [c0, c1, c2] = scale.colors;
  if (c2 === undefined) return [c0, c1, t];
  return t <= 0.5 ? [c0, c1, t * 2] : [c1, c2, (t - 0.5) * 2];
}

/** True when a column's look depends on all its values (data bars, color scales). */
export function usesColumnRange<T>(col: Column<T> | undefined): boolean {
  if (!col) return false;
  const d = col.def;
  if (d.renderer === 'bar' && (d.dataBar?.min === undefined || d.dataBar?.max === undefined))
    return true;
  return !!d.conditionalFormats?.some(
    (r) => r.colorScale && (r.colorScale.min === undefined || r.colorScale.max === undefined),
  );
}
