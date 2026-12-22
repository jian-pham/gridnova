// The scheduler's cells: a row's events on the column's time axis, in lanes, with the time
// off shaded and a line at the current moment.
import type { GridCore } from '../../core/GridCore';
import type { CellParams, SchedulerEvent, SchedulerOptions } from '../../types';
import { el } from '../../ui/elements';
import { textOn } from '../../utils/color';
import { dayNumber } from '../../utils/days';
import { eventText, eventTitle } from '../../utils/schedule';
import { getPath } from '../../utils/value';
import type { Axis, SchedulerService } from './SchedulerService';
import { offTime, workingOf } from './time';
import { startCreate, startDrag, openMenu } from './drag';

/** Below this many pixels for the time off, it is not shaded: the stripes would be noise. */
const OFF_MIN = 2;

const offKnown = new WeakMap<SchedulerOptions, { key: string; image: string }>();

/** The time off over the axis, as one background for every row (no element per piece). */
function offImage(o: SchedulerOptions, axis: Axis): string {
  const w = workingOf(o);
  if (!w) return '';
  const { range, perDay } = axis;
  const hours = axis.lower === 'hour';
  const key = `${range.from}:${range.to}:${perDay}:${hours}:${w.start}:${w.end}:${w.days.join()}`;
  const known = offKnown.get(o);
  if (known?.key === key) return known.image;
  const stops: string[] = [];
  for (const [a0, b0] of offTime(w, range, hours)) {
    const a = Math.round((a0 - range.from) * perDay * 10) / 10;
    const b = Math.round((b0 - range.from) * perDay * 10) / 10;
    if (b - a < OFF_MIN) continue;
    stops.push(`transparent ${a}px`, `var(--gn-sched-off) ${a}px ${b}px`, `transparent ${b}px`);
  }
  const image = stops.length ? `linear-gradient(to right, ${stops.join(', ')})` : '';
  offKnown.set(o, { key, image });
  return image;
}

/** An event's colour: its `color` property (or the column's function), if any. */
export function colorOf(o: SchedulerOptions, event: SchedulerEvent): string | undefined {
  const c = typeof o.color === 'function' ? o.color(event) : getPath(event, o.color ?? 'color');
  return typeof c === 'string' && c.trim() ? c.trim() : undefined;
}

/** The scheduler's service of a grid (the renderer is reached without it in a bare call). */
function serviceOf<T>(g: GridCore<T>): SchedulerService<T> | undefined {
  return g.maybe('scheduler');
}

/** Draws the events of one row: `renderer: 'scheduler'`. */
export function renderScheduler<T>(g: GridCore<T>, p: CellParams<T>): Node | null {
  const col = p.column;
  const o = col.def.scheduler;
  const svc = serviceOf(g);
  if (!o || !svc) return null;
  const axis = svc.axis(col);
  const { range, perDay } = axis;
  const x = (n: number) => Math.round((n - range.from) * perDay * 10) / 10;
  const box = el('div', 'gn-sched');
  box.dataset.schedCol = col.colId;
  const off = offImage(o, axis);
  if (off) box.style.setProperty('--gn-sched-off-time', off);
  if (o.now !== false) {
    const now = dayNumber(new Date());
    if (now >= range.from && now < range.to)
      el('div', 'gn-sched-now', box).style.left = `${x(now)}px`;
  }
  const node = p.node;
  if (node.group || node.total) return box;
  const rowId = String(node.id);
  const editable = svc.editable(col);
  const lane = svc.laneHeight(col);
  const current = svc.currentIn(col, rowId);
  const placed = svc.placed(col, rowId);
  for (const [i, { event, span, lane: at }] of placed.entries()) {
    const box2 = el('div', 'gn-sched-event', box);
    box2.dataset.index = String(i);
    box2.setAttribute('role', 'img');
    const label = eventText(o, event, span, g.opts.locale);
    box2.setAttribute('aria-label', label);
    box2.title = label;
    const left = x(span.start);
    box2.style.left = `${left}px`;
    box2.style.width = `${Math.max(4, x(span.end) - left)}px`;
    box2.style.top = `${at * lane + 2}px`;
    box2.style.height = `${Math.max(8, lane - 4)}px`;
    if (span.end <= span.start) box2.classList.add('gn-sched-moment');
    const color = colorOf(o, event);
    if (color) {
      box2.style.setProperty('--gn-sched-color', color);
      const text = textOn(color);
      if (text) box2.style.setProperty('--gn-sched-text', text);
    }
    if (current?.event === event) box2.classList.add('gn-sched-current');
    const content = o.eventRenderer?.(event);
    const inner = el('span', 'gn-sched-text', box2);
    if (content instanceof Node) inner.appendChild(content);
    else inner.textContent = content ?? eventTitle(o, event);
    if (editable) {
      box2.classList.add('gn-sched-draggable');
      el('span', 'gn-sched-handle', box2).dataset.edge = 'start';
      el('span', 'gn-sched-handle', box2).dataset.edge = 'end';
    }
    box2.addEventListener('pointerdown', (e) => startDrag(svc, col, node, event, box2, e));
    box2.addEventListener('mousedown', (e) => e.stopPropagation());
    box2.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openMenu(svc, col, node, event, e.clientX, e.clientY, e);
    });
  }
  if (editable) {
    box.addEventListener('pointerdown', (e) => {
      if (e.target === box) startCreate(svc, col, node, box, e);
    });
    // the body's own press (selection, range drag) must not start under a drawn event
    box.addEventListener('mousedown', (e) => {
      if (e.target === box && e.button === 0) e.stopPropagation();
    });
    box.addEventListener('contextmenu', (e) => {
      if (e.target !== box) return;
      e.preventDefault();
      e.stopPropagation();
      openMenu(svc, col, node, null, e.clientX, e.clientY, e);
    });
  }
  return box;
}
