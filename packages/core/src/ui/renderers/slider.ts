import type { CellParams, EditorFactory, RowData } from '../../types';
import { toNumber } from '../../utils/value';

/** Options of the slider editor (also read from the column's `slider`). */
export interface SliderOptions {
  /**
   * Lowest value.
   * @defaultValue 0
   */
  min?: number;
  /**
   * Highest value.
   * @defaultValue 100
   */
  max?: number;
  /**
   * Size of one step; values snap to it.
   * @defaultValue 1
   */
  step?: number;
  /**
   * Shows the value next to the track.
   * @defaultValue true
   */
  showValue?: boolean;
}

/** Options of the progress renderer (also read from the column's `progress`). */
export interface ProgressOptions {
  /**
   * Value of an empty bar.
   * @defaultValue 0
   */
  min?: number;
  /**
   * Value of a full bar.
   * @defaultValue 100
   */
  max?: number;
  /**
   * Shows the value (the column's format) on the bar.
   * @defaultValue true
   */
  showValue?: boolean;
  /** Color of the bar. Default: `--gn-progress-color` (the accent). */
  color?: string;
}

/** Decimals of a step, so that 0.1 + 0.2 snaps to 0.3 and not 0.30000000000000004. */
function decimals(n: number): number {
  const s = String(n);
  const e = s.match(/e-(\d+)$/);
  if (e) return Number(e[1]);
  const dot = s.indexOf('.');
  return dot < 0 ? 0 : s.length - dot - 1;
}

/** A value on the slider: clamped to min…max and snapped to the steps counted from min. */
export function snapValue(value: number, min: number, max: number, step: number): number {
  if (!Number.isFinite(value)) return min;
  const s = step > 0 ? step : 1;
  const snapped = min + Math.round((value - min) / s) * s;
  // the last step may not reach max: the highest step that fits
  const top = min + Math.floor((max - min) / s + 1e-9) * s;
  const fixed = Number(Math.max(min, Math.min(top, snapped)).toFixed(decimals(s) + decimals(min)));
  return fixed;
}

function sliderOptions<T extends RowData>(
  p: CellParams<T>,
  own: SliderOptions,
): Required<SliderOptions> {
  const o = { ...own, ...((p.column.def as { slider?: SliderOptions }).slider ?? {}) };
  const min = o.min ?? 0;
  const max = Math.max(min, o.max ?? 100);
  return { min, max, step: o.step && o.step > 0 ? o.step : 1, showValue: o.showValue !== false };
}

/** The column's text of a number, for the label and screen readers. */
const formatOf = <T extends RowData>(p: CellParams<T>, v: number) =>
  p.column.format(v, { ...p, value: v }, p.api?.getOptions().locale);

/**
 * Edits a number on a track with a thumb: `editor: sliderEditor({ min, max, step })`.
 * Drag the thumb or click the track; ← / → (mirrored right to left) and ↑ / ↓ move a step,
 * PageUp / PageDown a tenth of the range, Home / End to the ends. Enter saves, Escape cancels.
 *
 * Custom elements rather than `<input type=range>`: the native control needs a different
 * pseudo-element per browser for the track and thumb, mirrors right to left unevenly, and
 * cannot take the theme's colors everywhere. The thumb is a `role="slider"`.
 */
export function sliderEditor<T extends RowData = RowData>(
  options: SliderOptions = {},
): EditorFactory<T> {
  return (p) => {
    const o = sliderOptions(p, options);
    const rtl = !!p.api?.getOptions().rtl;
    const start = toNumber(p.value);
    let value = snapValue(start ?? o.min, o.min, o.max, o.step);
    const bigStep = Math.max(o.step, snapValue((o.max - o.min) / 10, 0, o.max - o.min, o.step));

    const el = document.createElement('div');
    el.className = 'gn-editor gn-editor-slider';
    const track = document.createElement('div');
    track.className = 'gn-slider-track';
    const fill = document.createElement('div');
    fill.className = 'gn-slider-fill';
    const thumb = document.createElement('div');
    thumb.className = 'gn-slider-thumb';
    thumb.tabIndex = 0;
    thumb.setAttribute('role', 'slider');
    thumb.setAttribute('aria-label', p.column.header || p.column.colId);
    thumb.setAttribute('aria-valuemin', String(o.min));
    thumb.setAttribute('aria-valuemax', String(o.max));
    thumb.setAttribute('aria-orientation', 'horizontal');
    track.append(fill, thumb);
    el.appendChild(track);
    const label = o.showValue ? document.createElement('span') : null;
    if (label) {
      label.className = 'gn-slider-value';
      label.setAttribute('aria-hidden', 'true'); // aria-valuetext says it
      el.appendChild(label);
    }

    const set = (v: number) => {
      value = snapValue(v, o.min, o.max, o.step);
      const span = o.max - o.min;
      const pct = span ? ((value - o.min) / span) * 100 : 0;
      // logical properties: the track fills from the start side, right to left too
      fill.style.inlineSize = `${pct}%`;
      thumb.style.insetInlineStart = `${pct}%`;
      const text = formatOf(p, value);
      thumb.setAttribute('aria-valuenow', String(value));
      thumb.setAttribute('aria-valuetext', text);
      if (label) label.textContent = text;
    };
    set(value);
    let touched = false;
    const move = (v: number) => {
      touched = true;
      set(v);
    };

    /** The value at a pointer position along the track (from the right edge, right to left). */
    const at = (clientX: number) => {
      const r = track.getBoundingClientRect();
      if (!r.width) return value;
      const frac = (rtl ? r.right - clientX : clientX - r.left) / r.width;
      return o.min + Math.max(0, Math.min(1, frac)) * (o.max - o.min);
    };

    let dragging: number | null = null;
    track.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      dragging = e.pointerId;
      track.setPointerCapture?.(e.pointerId);
      el.classList.add('gn-slider-dragging');
      thumb.focus();
      move(at(e.clientX));
    });
    track.addEventListener('pointermove', (e) => {
      if (dragging === e.pointerId) move(at(e.clientX));
    });
    const end = (e: PointerEvent) => {
      if (dragging !== e.pointerId) return;
      dragging = null;
      track.releasePointerCapture?.(e.pointerId);
      el.classList.remove('gn-slider-dragging');
    };
    track.addEventListener('pointerup', end);
    track.addEventListener('pointercancel', end);

    el.addEventListener('keydown', (e) => {
      const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
      const back = rtl ? 'ArrowRight' : 'ArrowLeft';
      let next: number;
      if (e.key === forward || e.key === 'ArrowUp') next = value + o.step;
      else if (e.key === back || e.key === 'ArrowDown') next = value - o.step;
      else if (e.key === 'PageUp') next = value + bigStep;
      else if (e.key === 'PageDown') next = value - bigStep;
      else if (e.key === 'Home') next = o.min;
      else if (e.key === 'End') next = o.max;
      else return; // Enter, Tab and Escape go on to the grid
      e.preventDefault();
      e.stopPropagation(); // the grid must not move
      move(next);
    });

    return {
      el,
      focus: () => thumb.focus(),
      // untouched on a blank cell: still blank
      getValue: () => (start === null && !touched ? p.value : value),
    };
  };
}

/**
 * A read-only bar of how far the value is from `min` to `max` (0–100 by default), with the
 * number on it: `renderer: progressRenderer()`. A `role="progressbar"`. Exports, prints and
 * copies the plain number.
 */
export function progressRenderer<T extends RowData = RowData>(
  options: ProgressOptions = {},
): (p: CellParams<T>) => HTMLElement | null {
  return (p) => {
    const o = { ...options, ...((p.column.def as { progress?: ProgressOptions }).progress ?? {}) };
    const n = toNumber(p.value);
    if (n === null || !Number.isFinite(n)) return null;
    const min = o.min ?? 0;
    const max = Math.max(min, o.max ?? 100);
    const span = max - min || 1;
    const pct = Math.max(0, Math.min(100, ((n - min) / span) * 100));
    const text = formatOf(p, n);

    const box = document.createElement('span');
    box.className = 'gn-progress';
    box.setAttribute('role', 'progressbar');
    box.setAttribute('aria-valuemin', String(min));
    box.setAttribute('aria-valuemax', String(max));
    box.setAttribute('aria-valuenow', String(Math.max(min, Math.min(max, n))));
    box.setAttribute('aria-valuetext', text);
    box.setAttribute('aria-label', p.column.header);
    if (o.color) box.style.setProperty('--gn-progress-color', o.color);
    if (pct >= 100) box.classList.add('gn-progress-full');
    const track = document.createElement('span');
    track.className = 'gn-progress-track';
    const fill = document.createElement('span');
    fill.className = 'gn-progress-fill';
    fill.style.inlineSize = `${Math.round(pct * 10) / 10}%`;
    track.appendChild(fill);
    box.appendChild(track);
    if (o.showValue !== false) {
      const label = document.createElement('span');
      label.className = 'gn-progress-text';
      label.textContent = text;
      box.appendChild(label);
    }
    return box;
  };
}
