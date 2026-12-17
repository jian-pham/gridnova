/* eslint-disable @typescript-eslint/no-explicit-any */
import type { CellParams, EditorFactory, GridEvents } from '../../types';
import type { GridApi } from '../../api/Grid';
import type { GridCore } from '../../core/GridCore';
import { textOf } from '../texts';
import { toNumber } from '../../utils/value';

/** Options of the rating renderer and editor (also read from the column's `rating`). */
export interface RatingOptions {
  /** Number of stars. Default 5. */
  max?: number;
  /** Half stars: a click on the start half of a star gives `n - 0.5`. */
  allowHalf?: boolean;
  /** Color of the filled stars. Default: `--gn-rating-color` (amber). */
  color?: string;
  /** Stars only, even in an editable cell. */
  readOnly?: boolean;
}

const SVG = 'http://www.w3.org/2000/svg';
const STAR_PATH =
  'M12 2.6l2.9 5.9 6.5.95-4.7 4.6 1.1 6.5L12 17.5l-5.8 3.05 1.1-6.5-4.7-4.6 6.5-.95z';

/** The grid behind a public api: built-in renderers act as the grid's own code. */
export function coreOf<T>(api: GridApi<T> | undefined): GridCore<T> | undefined {
  return (api as unknown as { core?: GridCore<T> } | undefined)?.core;
}

/** True when the user may change this cell (the grid's own rule: editable, not a group…). */
export function cellEditable<T>(p: CellParams<T>): boolean {
  const core = coreOf(p.api);
  if (core) return core.isEditable(p.node, p.column, p.rowIndex);
  const e = p.column.def.editable ?? p.api?.getOptions().editable;
  return typeof e === 'function' ? !!e(p) : !!e;
}

/** Writes a value as the user's own edit (one undo step, `cellValueChanged` source `edit`). */
export function setCellValue<T>(p: CellParams<T>, value: unknown): void {
  const core = coreOf(p.api);
  if (core) core.edits.apply([{ node: p.node, col: p.column, value }], 'edit');
  else p.api.setValue(p.node.id, p.column.colId, value);
}

function optionsOf(
  p: CellParams<any>,
  own: RatingOptions,
): Required<Omit<RatingOptions, 'color'>> & {
  color?: string;
} {
  const o = { ...own, ...((p.column.def as { rating?: RatingOptions }).rating ?? {}) };
  return {
    max: Math.max(1, Math.round(o.max ?? 5)),
    allowHalf: !!o.allowHalf,
    readOnly: !!o.readOnly,
    color: o.color,
  };
}

/** A value on the rating's scale: clamped to 0…max, rounded to whole (or half) stars. */
export function clampRating(value: unknown, max: number, allowHalf = false): number {
  const n = toNumber(value);
  if (n === null || !Number.isFinite(n)) return 0;
  const step = allowHalf ? 2 : 1;
  return Math.max(0, Math.min(max, Math.round(n * step) / step));
}

const isRtl = (p: CellParams<any>) => !!p.api?.getOptions().rtl;

function ratingText(p: CellParams<any>, value: number, max: number): string {
  return textOf(p.api, 'ratingValue', '{value} of {max} stars', { value, max });
}

/** The stars: each one a grey star with a colored copy cut to how full it is. */
function buildStars(max: number, color: string | undefined): HTMLElement {
  const box = document.createElement('span');
  box.className = 'gn-rating';
  if (color) box.style.setProperty('--gn-rating-color', color);
  for (let i = 1; i <= max; i++) {
    const star = document.createElement('span');
    star.className = 'gn-rating-star';
    star.dataset.v = String(i);
    for (const part of ['gn-rating-bg', 'gn-rating-fg']) {
      const svg = document.createElementNS(SVG, 'svg');
      svg.setAttribute('class', part);
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('aria-hidden', 'true');
      const path = document.createElementNS(SVG, 'path');
      path.setAttribute('d', STAR_PATH);
      svg.appendChild(path);
      star.appendChild(svg);
    }
    box.appendChild(star);
  }
  return box;
}

/** Fills the stars up to `value`; the CSS cuts the colored copy from the start side. */
function paint(box: HTMLElement, value: number): void {
  box.querySelectorAll<HTMLElement>('.gn-rating-star').forEach((star, i) => {
    const fill = Math.max(0, Math.min(1, value - i));
    star.style.setProperty('--gn-star-fill', `${fill * 100}%`);
    star.classList.toggle('gn-rating-on', fill > 0);
  });
}

/** The value under the pointer: the star's number, or half of it on its start half. */
function pointerValue(e: MouseEvent, allowHalf: boolean, rtl: boolean): number | null {
  const star = (e.target as Element | null)?.closest?.<HTMLElement>('.gn-rating-star');
  if (!star) return null;
  const n = Number(star.dataset.v);
  if (!allowHalf) return n;
  const r = star.getBoundingClientRect();
  if (!r.width) return n;
  const fromStart = rtl ? r.right - e.clientX : e.clientX - r.left;
  return fromStart <= r.width / 2 ? n - 0.5 : n;
}

/** Previews the value under the pointer while it moves over the stars. */
function hoverPreview(
  box: HTMLElement,
  current: () => number,
  allowHalf: boolean,
  rtl: boolean,
): void {
  box.addEventListener('mousemove', (e) => {
    const v = pointerValue(e, allowHalf, rtl);
    if (v === null) return;
    box.classList.add('gn-rating-preview');
    paint(box, v);
  });
  box.addEventListener('mouseleave', () => {
    box.classList.remove('gn-rating-preview');
    paint(box, current());
  });
}

/** Columns each rating renderer drew, per grid: its keyboard listener acts on those only. */
type KeyListener = (payload: GridEvents<any>['cellKeyDown']) => void;

/**
 * Stars in the cell: `renderer: ratingRenderer({ max: 5 })`. In an editable cell a click on a
 * star sets the value (a click on the current value clears it to null), the pointer previews,
 * and the digits 0…max typed on the focused cell set it. Exports, prints and copies the plain
 * number.
 */
export function ratingRenderer<T = any>(
  options: RatingOptions = {},
): (p: CellParams<T>) => HTMLElement {
  const owned = new WeakSet<object>();
  const listening = new WeakSet<object>();

  const onKey: KeyListener = (payload) => {
    const e = payload.event;
    if (!owned.has(payload.column) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!/^\d$/.test(e.key) || payload.node.group) return;
    const o = optionsOf(payload, options);
    const n = Number(e.key);
    if (o.readOnly || !cellEditable(payload)) return;
    // the grid would start the editor with the digit: the digit is the rating (one above
    // max does nothing)
    e.preventDefault();
    if (n <= o.max) setCellValue(payload, n === 0 ? null : n);
  };

  return (p) => {
    const o = optionsOf(p, options);
    const value = clampRating(p.value, o.max, o.allowHalf);
    const box = buildStars(o.max, o.color);
    paint(box, value);
    box.setAttribute('role', 'img');
    box.setAttribute('aria-label', ratingText(p, value, o.max));
    if (p.api && !listening.has(p.api)) {
      listening.add(p.api);
      p.api.on('cellKeyDown', onKey);
    }
    owned.add(p.column);
    if (o.readOnly || p.node.group || !cellEditable(p)) return box;

    box.classList.add('gn-rating-interactive');
    const rtl = isRtl(p);
    hoverPreview(box, () => value, o.allowHalf, rtl);
    box.addEventListener('click', (e) => {
      const v = pointerValue(e, o.allowHalf, rtl);
      if (v === null) return;
      setCellValue(p, v === value ? null : v);
    });
    return box;
  };
}

/**
 * Edits a rating with the keyboard: `editor: ratingEditor()`. ← / → (mirrored right to left)
 * and ↑ / ↓ change it by a star (or half), Home / End give 0 / max, digits set it, a click on
 * a star picks it. Enter saves, Escape cancels (the grid's keys). The stars are a
 * `role="slider"`.
 */
export function ratingEditor<T = any>(options: RatingOptions = {}): EditorFactory<T> {
  return (p) => {
    const o = optionsOf(p, options);
    const step = o.allowHalf ? 0.5 : 1;
    const original = clampRating(p.value, o.max, o.allowHalf);
    const typed = p.initialKey && /^\d$/.test(p.initialKey) ? Number(p.initialKey) : NaN;
    let value = typed <= o.max ? typed : original;
    const rtl = isRtl(p);

    const el = document.createElement('div');
    el.className = 'gn-editor gn-editor-rating';
    el.tabIndex = 0;
    el.setAttribute('role', 'slider');
    el.setAttribute('aria-label', p.column.header || p.column.colId);
    el.setAttribute('aria-valuemin', '0');
    el.setAttribute('aria-valuemax', String(o.max));
    el.setAttribute('aria-orientation', 'horizontal');
    const stars = buildStars(o.max, o.color);
    el.appendChild(stars);

    const set = (v: number) => {
      value = Math.max(0, Math.min(o.max, v));
      paint(stars, value);
      el.setAttribute('aria-valuenow', String(value));
      el.setAttribute('aria-valuetext', ratingText(p, value, o.max));
    };
    set(value);

    hoverPreview(stars, () => value, o.allowHalf, rtl);
    stars.addEventListener('click', (e) => {
      const v = pointerValue(e, o.allowHalf, rtl);
      if (v !== null) set(v === value ? 0 : v);
    });
    el.addEventListener('keydown', (e) => {
      const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
      const back = rtl ? 'ArrowRight' : 'ArrowLeft';
      let next: number;
      if (e.key === forward || e.key === 'ArrowUp') next = value + step;
      else if (e.key === back || e.key === 'ArrowDown') next = value - step;
      else if (e.key === 'Home' || e.key === 'Backspace' || e.key === 'Delete') next = 0;
      else if (e.key === 'End') next = o.max;
      else if (/^\d$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (Number(e.key) <= o.max) next = Number(e.key);
        else return;
      } else return; // Enter, Tab and Escape go on to the grid
      e.preventDefault();
      e.stopPropagation(); // the grid must not move
      set(next);
    });

    return {
      el,
      focus: () => el.focus(),
      // no stars is no rating, unless the cell held a 0 and stays at it
      getValue: () => (value === 0 ? (toNumber(p.value) === 0 ? p.value : null) : value),
    };
  };
}
