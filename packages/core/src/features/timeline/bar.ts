// The timeline's cells: a row's bar on the column's time axis, dragged to change its dates.
import type { GridCore } from '../../core/GridCore';
import type { Column } from '../../model/ColumnModel';
import type { CellParams, RowNode, TimelineOptions } from '../../types';
import { el } from '../../ui/elements';
import { getPath, toNumber } from '../../utils/value';
import {
  dayNumber,
  dayOf,
  dayWidth,
  rangeOf,
  spanOf,
  spanText,
  writeLike,
  type Range,
  type Span,
} from './time';
import { columnOf, labelOf, nameOf, parseLinks } from './fields';
import { isLate, typeText } from './linkMath';
import { canLinkTo, startLink } from './linkEdit';
import { criticalOf } from './critical';
import { calendarOf, hasCalendar, toWorkSpan, type Calendar } from './calendar';

/**
 * The text colour that reads best on a bar of a row's own colour: near white or near black,
 * by the colour's luminance (WCAG). Null for a colour this cannot read (a name, `var()`):
 * the theme's text colour stays.
 */
export function textOn(color: string): string | null {
  const c = color.trim().toLowerCase();
  let rgb: number[] | null = null;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(c);
  if (hex) {
    const h = hex[1].length === 3 ? [...hex[1]].map((d) => d + d).join('') : hex[1];
    rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  } else {
    const fn = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(c);
    if (fn) rgb = [fn[1], fn[2], fn[3]].map(Number);
  }
  if (!rgb) return null;
  const [r, g, b] = rgb.map((v) => {
    const s = Math.min(255, v) / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // contrast with white (1.05 / (L + 0.05)) against contrast with #111 ((L + 0.05) / 0.0556)
  return 1.05 / (lum + 0.05) >= (lum + 0.05) / 0.0556 ? '#fff' : '#111';
}

/** The connector dot's width (`.gn-timeline-connector`). */
export const DOT = 10;

/**
 * Where a bar's connector dot starts, in pixels from the axis' left edge: past the bar's end,
 * or inside it when the end is at the column's edge, where it would be cut off.
 */
export function connectorLeft(span: Span, x: (n: number) => number, width: number): number {
  const past = x(span.end) + (span.milestone ? 8 : 2);
  return past + DOT <= width ? past : Math.max(0, width - DOT - 1);
}

/** Below this many pixels a day, days off are not shaded: the stripes would be noise. */
const OFF_MIN = 3;

const offKnown = new WeakMap<Calendar, { key: string; image: string }>();

/**
 * The days off over a range, as a background (one gradient, the same for every row): no
 * element per day. Empty when every day in the range works.
 */
function offDays(cal: Calendar, range: Range, perDay: number): string {
  const key = `${range.from}:${range.to}:${perDay}`;
  const known = offKnown.get(cal);
  if (known?.key === key) return known.image;
  const stops: string[] = [];
  for (let d = range.from; d < range.to; d++) {
    if (cal.working(d)) continue;
    let e = d + 1;
    while (e < range.to && !cal.working(e)) e++;
    const a = Math.round((d - range.from) * perDay * 10) / 10;
    const b = Math.round((e - range.from) * perDay * 10) / 10;
    stops.push(`transparent ${a}px`, `var(--gn-timeline-off) ${a}px ${b}px`, `transparent ${b}px`);
    d = e;
  }
  const image = stops.length ? `linear-gradient(to right, ${stops.join(', ')})` : '';
  offKnown.set(cal, { key, image });
  return image;
}

/** Draws the bar of one row: `renderer: 'timeline'`. */
export function renderTimeline<T>(g: GridCore<T>, p: CellParams<T>): Node | null {
  const col = p.column;
  const o = col.def.timeline;
  if (!o) return null;
  const range = rangeOf(g, col);
  const perDay = dayWidth(range, col.width);
  const x = (n: number) => Math.round((n - range.from) * perDay * 10) / 10;

  const box = el('div', 'gn-timeline');
  if (o.today !== false) {
    const today = Math.floor(dayNumber(new Date()));
    if (today >= range.from && today < range.to)
      el('div', 'gn-timeline-today', box).style.left = `${x(today)}px`;
  }
  if (hasCalendar(o) && perDay >= OFF_MIN) {
    const off = offDays(calendarOf(o), range, perDay);
    if (off) box.style.setProperty('--gn-timeline-off-days', off);
  }
  const span = spanOf(o, p.node);
  if (!span) return box;

  const color = typeof o.color === 'function' ? o.color(p.row) : o.color;
  const label = labelOf(o, p.row);
  const dates = spanText(span, g.opts.locale);

  // the arrows are drawn for the eye: the name says which tasks this one waits for
  const after = o.dependsOn ? waitsFor(g, o, p.node, span) : null;
  const notes = [dates];
  if (after?.names.length) notes.push(g.text('timelineAfter', { tasks: after.names.join(', ') }));
  if (after?.late) notes.push(g.text('timelineLate'));
  const critical = !span.summary && !!criticalOf(g, col)?.tasks.has(p.node);
  if (critical) notes.push(g.text('timelineCritical'));

  const bar = el('div', 'gn-timeline-bar', box);
  bar.setAttribute('role', 'img');
  const text = notes.join('; ');
  bar.setAttribute('aria-label', label ? `${label}: ${text}` : text);
  bar.title = [label, ...notes].filter(Boolean).join('\n');
  if (after?.late) bar.classList.add('gn-timeline-late');
  if (critical) bar.classList.add('gn-timeline-critical');
  if (color) {
    bar.style.setProperty('--gn-timeline-color', color);
    const text = textOn(color);
    if (text) bar.style.setProperty('--gn-timeline-text', text);
  }
  if (span.milestone) {
    bar.classList.add('gn-timeline-milestone');
    bar.style.left = `${x(span.start)}px`;
  } else {
    if (span.summary) bar.classList.add('gn-timeline-summary');
    bar.style.left = `${x(span.start)}px`;
    bar.style.width = `${Math.max(2, x(span.end) - x(span.start))}px`;
    const done = o.progress ? toNumber(getPath(p.row, o.progress)) : null;
    if (done !== null && !span.summary)
      el('div', 'gn-timeline-done', bar).style.width = `${Math.max(0, Math.min(100, done))}%`;
    if (label) el('span', 'gn-timeline-text', bar).textContent = label;
  }
  if (!span.summary && draggable(g, p, o)) {
    bar.classList.add('gn-timeline-draggable');
    if (!span.milestone) {
      el('span', 'gn-timeline-handle', bar).dataset.edge = 'start';
      el('span', 'gn-timeline-handle', bar).dataset.edge = 'end';
    }
    bar.addEventListener('pointerdown', (e) => startDrag(g, col, p.node, bar, span, range, e));
    // the body's own press (selection, range drag) must not start under the bar
    bar.addEventListener('mousedown', (e) => e.stopPropagation());
  }
  if (!span.summary && o.dependsOn && linkable(g, col)) {
    // a dot past the end: drawn from, it links a task that waits for this one
    const dot = el('span', 'gn-timeline-connector', box);
    // past the end; inside it when the end is at the column's edge, where it would be cut off
    dot.style.left = `${connectorLeft(span, x, col.width)}px`;
    dot.title = g.text('timelineLinkFrom');
    dot.setAttribute('aria-hidden', 'true');
    dot.addEventListener('pointerdown', (e) => startLink(g, col, p.node, dot, e));
    dot.addEventListener('mousedown', (e) => e.stopPropagation());
  }
  return box;
}

/**
 * The tasks a row waits for (`dependsOn`) that are rows of the grid: their names (label,
 * else id), and whether this one starts before one of them ends.
 */
function waitsFor<T>(
  g: GridCore<T>,
  o: TimelineOptions<T>,
  node: RowNode<T>,
  span: Span,
): { names: string[]; late: boolean } {
  const names: string[] = [];
  let late = false;
  const cal = calendarOf(o);
  for (const { id, type, lag } of parseLinks(getPath(node.data, o.dependsOn!))) {
    const other = g.rows.get(id);
    if (!other || other === node) continue;
    const how = typeText(type, lag);
    names.push(how ? `${nameOf(o, other)} (${how})` : nameOf(o, other));
    const s = spanOf(o, other);
    if (s && isLate(type, lag, toWorkSpan(cal, s), toWorkSpan(cal, span))) late = true;
  }
  return { names, late };
}

/**
 * Whether links can be drawn from the bars of a column: some row's `dependsOn` can be
 * written (each target is checked when it is picked).
 */
export function linkable<T>(g: GridCore<T>, col: Column<T>): boolean {
  const o = col.def.timeline!;
  if (col.def.editable === false || !columnOf(g, o.dependsOn!)) return false;
  const anyRow = g.rows.allNodes().find((n) => !n.group && !n.total);
  return !!anyRow && canLinkTo(g, col, anyRow);
}

/**
 * Whether the bar may be dragged: the option, a column that is not read-only, and the cells
 * the drag writes (start and end) editable, as typing into them would be.
 */
function draggable<T>(g: GridCore<T>, p: CellParams<T>, o: TimelineOptions<T>): boolean {
  if (o.draggable === false || p.column.def.editable === false) return false;
  const writes = (field: string) => {
    const col = columnOf(g, field);
    return !!col && g.isEditable(p.node, col, -1);
  };
  return writes(o.start) && (!o.end || writes(o.end));
}

type Mode = 'move' | 'start' | 'end';

/** Moves a task's dates (both, or one end) by whole days, as one edit. */
function shiftDates<T>(
  g: GridCore<T>,
  o: TimelineOptions<T>,
  node: RowNode<T>,
  mode: Mode,
  delta: number,
): void {
  const values: Record<string, unknown> = {};
  const shift = (field: string | undefined) => {
    if (!field) return;
    const old = getPath(node.data, field);
    const n = dayOf(old);
    if (n !== null) values[field] = writeLike(old, n + delta);
  };
  if (mode !== 'end') shift(o.start);
  if (mode !== 'start') shift(o.end);
  g.data.updateRow(node.id, values as Partial<T>);
}

/**
 * The bar from the keyboard, on a focused timeline cell that a drag could change: Alt+→ and
 * Alt+← move it a day later or earlier, Alt+Shift+→ and Alt+Shift+← its end (a bar keeps a
 * day). The new dates are announced. Returns whether the key was taken.
 */
export function timelineKey<T>(g: GridCore<T>, p: CellParams<T>, e: KeyboardEvent): boolean {
  const o = p.column.def.renderer === 'timeline' ? p.column.def.timeline : undefined;
  if (!o || !e.altKey || e.ctrlKey || e.metaKey) return false;
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return false;
  const span = spanOf(o, p.node);
  if (!span || span.summary || !draggable(g, p, o)) return false;
  let delta = e.key === 'ArrowRight' ? 1 : -1;
  const mode: Mode = e.shiftKey && !span.milestone && o.end ? 'end' : 'move';
  // (Alt+← is also the browser's Back: taken, even when the end can go no further)
  e.preventDefault();
  if (mode === 'end' && delta < 0 && span.end - span.start <= 1) delta = 0;
  if (delta) shiftDates(g, o, p.node, mode, delta);
  const now = spanOf(o, p.node);
  if (now) {
    const label = labelOf(o, p.node.data);
    const dates = spanText(now, g.opts.locale);
    g.announcer.announce(label ? `${label}: ${dates}` : dates);
  }
  return true;
}

/**
 * Follows a press on a bar: the middle moves it, an end handle moves that end. Whole days,
 * written as one edit when the pointer is let go; Escape leaves the dates as they were.
 */
function startDrag<T>(
  g: GridCore<T>,
  col: Column<T>,
  node: RowNode<T>,
  bar: HTMLElement,
  span: Span,
  range: Range,
  e: PointerEvent,
): void {
  if (e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  const o = col.def.timeline!;
  const mode: Mode =
    ((e.target as Element).closest<HTMLElement>('[data-edge]')?.dataset.edge as Mode) ?? 'move';
  const perDay = dayWidth(range, col.width);
  const left = bar.offsetLeft || parseFloat(bar.style.left) || 0;
  const width = bar.offsetWidth || parseFloat(bar.style.width) || 0;
  const days = span.end - span.start;
  const x0 = e.clientX;
  let delta = 0;
  bar.classList.add('gn-timeline-dragging');
  try {
    bar.setPointerCapture?.(e.pointerId);
  } catch {
    // a synthetic press (tests) has no pointer to capture
  }

  const show = () => {
    const dx = delta * perDay;
    if (mode === 'move') bar.style.left = `${left + dx}px`;
    else if (mode === 'start') {
      bar.style.left = `${left + dx}px`;
      bar.style.width = `${Math.max(2, width - dx)}px`;
    } else bar.style.width = `${Math.max(2, width + dx)}px`;
  };
  const move = (ev: PointerEvent) => {
    let d = Math.round((ev.clientX - x0) / (perDay || 1));
    // an end may not pass the other: a bar keeps at least a day (or what it had, if less)
    if (mode === 'start') d = Math.min(d, Math.max(0, Math.ceil(days) - 1));
    if (mode === 'end') d = Math.max(d, -Math.max(0, Math.ceil(days) - 1));
    if (d === delta) return;
    delta = d;
    show();
  };
  const end = (commit: boolean) => {
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerup', up);
    document.removeEventListener('pointercancel', cancel);
    document.removeEventListener('keydown', key, true);
    bar.classList.remove('gn-timeline-dragging');
    if (!commit || !delta) {
      delta = 0;
      show();
      // a click on the bar (no drag) focuses its cell, as a click elsewhere in the cell does:
      // the press was taken from the body, so it would not
      if (commit) g.select.setFocused(g.display.rows.indexOf(node), col.colId);
      return;
    }
    shiftDates(g, o, node, mode, delta);
  };
  const up = () => end(true);
  const cancel = () => end(false);
  const key = (ev: KeyboardEvent) => {
    if (ev.key !== 'Escape') return;
    ev.preventDefault();
    ev.stopPropagation();
    end(false);
  };
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', up);
  document.addEventListener('pointercancel', cancel);
  document.addEventListener('keydown', key, true);
}
