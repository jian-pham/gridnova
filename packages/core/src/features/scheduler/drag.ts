// The scheduler with the pointer: an event dragged in time and to another row, its ends
// dragged to change its length, empty space dragged over to draw a new one, and the menu of
// an event (or of empty space) as the single-pointer way to do each of those (WCAG 2.5.7).
// A drag snaps, shows a copy where the event would go, and writes once when let go; Escape
// gives up.
import type { Column } from '../../model/ColumnModel';
import type { MenuItem, RowNode, SchedulerEvent } from '../../types';
import { el } from '../../ui/elements';
import { eventResource, eventSpan } from '../../utils/schedule';
import type { SchedulerService } from './SchedulerService';
import { snapTo } from './time';
import { announceEvent, changeEvent, createEvent, type Place } from './edit';
import {
  addEventOn,
  deleteEvent,
  focusCell,
  makeCurrent,
  moveToRow,
  neighbourNames,
  shiftEvent,
  stretchEvent,
} from './actions';

/** Pixels the pointer may move and still count as a click. */
const SLOP = 3;

type Mode = 'move' | 'start' | 'end';

/** The row and scheduler cell of a column under a pointer event, in this grid. */
function rowAt<T>(
  svc: SchedulerService<T>,
  col: Column<T>,
  e: MouseEvent,
): { node: RowNode<T>; box: HTMLElement } | null {
  const hit =
    (typeof document.elementFromPoint === 'function'
      ? document.elementFromPoint(e.clientX, e.clientY)
      : null) ?? (e.target as Element | null);
  const row = hit?.closest?.<HTMLElement>('.gn-row');
  if (!row || !svc.g.owns(row) || row.dataset.rowId === undefined) return null;
  const node = svc.g.rows.get(row.dataset.rowId);
  if (!node || node.group || node.total) return null;
  const box = [...row.querySelectorAll<HTMLElement>('.gn-sched')].find(
    (b) => b.dataset.schedCol === col.colId,
  );
  return box ? { node, box } : null;
}

/**
 * Follows the pointer until it is let go (true) or the drag is given up (false): by Escape,
 * a cancelled pointer, or the grid destroyed under it (`svc.dragging`).
 */
function follow<T>(
  svc: SchedulerService<T>,
  move: (e: PointerEvent) => void,
  end: (commit: boolean, e?: PointerEvent) => void,
): void {
  const up = (e: PointerEvent) => stop(true, e);
  const cancel = () => stop(false);
  const key = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    stop(false);
  };
  const stop = (commit: boolean, e?: PointerEvent) => {
    if (svc.dragging === cancel) svc.dragging = null;
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerup', up);
    document.removeEventListener('pointercancel', cancel);
    document.removeEventListener('keydown', key, true);
    end(commit, e);
  };
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', up);
  document.addEventListener('pointercancel', cancel);
  document.addEventListener('keydown', key, true);
  svc.dragging?.();
  svc.dragging = cancel;
}

/** A copy of an event's box where it would go, in a row's cell. */
function ghostIn(
  ghost: HTMLElement | null,
  like: HTMLElement | null,
  box: HTMLElement,
): HTMLElement {
  const g = ghost ?? el('div', 'gn-sched-event gn-sched-ghost');
  if (!ghost && like) {
    for (const p of ['--gn-sched-color', '--gn-sched-text'])
      g.style.setProperty(p, like.style.getPropertyValue(p));
    g.style.top = like.style.top;
    g.style.height = like.style.height;
  }
  if (g.parentElement !== box) box.appendChild(g);
  return g;
}

/**
 * Follows a press on an event: the middle moves it (in time, and to the row under the
 * pointer), an end handle moves that end. A press without a move is a click: the event
 * becomes the one the keyboard is on, and `onEventClick` is called.
 */
export function startDrag<T>(
  svc: SchedulerService<T>,
  col: Column<T>,
  node: RowNode<T>,
  event: SchedulerEvent,
  elem: HTMLElement,
  e: PointerEvent,
): void {
  if (e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  const { g } = svc;
  const o = col.def.scheduler!;
  const span = eventSpan(o, event);
  if (!span) return;
  const axis = svc.axis(col);
  const { perDay, snap, range } = axis;
  const editable = svc.editable(col);
  const mode: Mode =
    ((e.target as Element).closest<HTMLElement>('[data-edge]')?.dataset.edge as Mode) ?? 'move';
  const length = span.end - span.start;
  const shortest = Math.min(snap, length);
  const x0 = e.clientX;
  const home = elem.parentElement as HTMLElement;
  let place: Place = { start: span.start, end: span.end, resource: String(node.id) };
  let moved = false;
  let ghost: HTMLElement | null = null;
  try {
    elem.setPointerCapture?.(e.pointerId);
  } catch {
    // a synthetic press (tests) has no pointer to capture
  }

  const move = (ev: PointerEvent) => {
    if (!editable) return;
    const dx = ev.clientX - x0;
    const over = mode === 'move' ? rowAt(svc, col, ev) : null;
    if (!moved && Math.abs(dx) < SLOP && (!over || over.node === node)) return;
    moved = true;
    const d = dx / (perDay || 1);
    if (mode === 'move') {
      const start = snapTo(span.start + d, snap);
      place = {
        start,
        end: start + length,
        resource: over ? String(over.node.id) : place.resource,
      };
    } else if (mode === 'start')
      place = { ...place, start: Math.min(snapTo(span.start + d, snap), span.end - shortest) };
    else place = { ...place, end: Math.max(snapTo(span.end + d, snap), span.start + shortest) };
    elem.classList.add('gn-sched-dragging');
    const box = (over?.box ?? (place.resource === String(node.id) ? home : null)) || home;
    ghost = ghostIn(ghost, elem, box);
    const left = Math.round((place.start - range.from) * perDay * 10) / 10;
    ghost.style.left = `${left}px`;
    ghost.style.width = `${Math.max(4, Math.round((place.end - range.from) * perDay * 10) / 10 - left)}px`;
  };
  follow(svc, move, (commit, ev) => {
    elem.classList.remove('gn-sched-dragging');
    ghost?.remove();
    if (!commit) return;
    if (moved) {
      if (changeEvent(svc, col, event, place, 'drag')) {
        const now = g.rows.get(eventResource(o, event));
        if (now) focusCell(svc, col, now);
        makeCurrent(svc, col, event);
        announceEvent(g, col, event, place.resource !== String(node.id));
      }
      return;
    }
    // a click: the keyboard is on this event now
    focusCell(svc, col, node);
    makeCurrent(svc, col, event);
    o.onEventClick?.({ event, colId: col.colId, resourceId: String(node.id), domEvent: ev });
  });
}

/**
 * Follows a press on empty space: dragging over it draws a new event, snapped, added when
 * let go (`onEventCreate`). A press without a move focuses the cell.
 */
export function startCreate<T>(
  svc: SchedulerService<T>,
  col: Column<T>,
  node: RowNode<T>,
  box: HTMLElement,
  e: PointerEvent,
): void {
  if (e.button !== 0) return;
  e.preventDefault();
  const { g } = svc;
  const { perDay, snap, range } = svc.axis(col);
  const left = box.getBoundingClientRect().left;
  const at = (x: number) => range.from + (x - left) / (perDay || 1);
  const x0 = e.clientX;
  const t0 = at(x0);
  let place: Place | null = null;
  let ghost: HTMLElement | null = null;
  const move = (ev: PointerEvent) => {
    if (!place && Math.abs(ev.clientX - x0) < SLOP) return;
    const t = at(ev.clientX);
    const start = snapTo(Math.min(t0, t), snap, 'floor');
    const end = Math.max(snapTo(Math.max(t0, t), snap, 'ceil'), start + snap);
    place = { start, end, resource: String(node.id) };
    ghost = ghostIn(ghost, null, box);
    ghost.style.top = '2px';
    ghost.style.height = `${Math.max(8, svc.laneHeight(col) - 4)}px`;
    const l = Math.round((start - range.from) * perDay * 10) / 10;
    ghost.style.left = `${l}px`;
    ghost.style.width = `${Math.round((end - range.from) * perDay * 10) / 10 - l}px`;
  };
  follow(svc, move, (commit) => {
    ghost?.remove();
    if (!commit) return;
    if (!place) {
      focusCell(svc, col, node);
      return;
    }
    const event = createEvent(svc, col, place, 'drag');
    if (event) {
      makeCurrent(svc, col, event);
      announceEvent(g, col, event, false, g.text('schedulerAdded'));
    }
  });
}

/**
 * The menu of an event (Earlier, Later, Longer, Shorter, to the row above or below, Delete),
 * or of empty space (New event, there): every drag in one click each.
 */
export function openMenu<T>(
  svc: SchedulerService<T>,
  col: Column<T>,
  node: RowNode<T>,
  event: SchedulerEvent | null,
  x: number,
  y: number,
  domEvent?: Event,
  source: 'menu' | 'keyboard' = 'menu',
): void {
  const { g } = svc;
  if (!svc.editable(col)) return;
  const o = col.def.scheduler!;
  const items: MenuItem[] = [];
  if (!event) {
    const box = (domEvent?.target as Element | null)?.closest?.<HTMLElement>('.gn-sched');
    const { range, perDay } = svc.axis(col);
    const at =
      box && domEvent instanceof MouseEvent && source === 'menu'
        ? range.from + (x - box.getBoundingClientRect().left) / (perDay || 1)
        : undefined;
    items.push({
      id: 'schedulerNew',
      label: g.text('schedulerNew'),
      action: () => addEventOn(svc, col, node, source, at),
    });
  } else {
    const span = eventSpan(o, event);
    const step = svc.axis(col).snap;
    const near = neighbourNames(svc, col, node);
    const how = source === 'keyboard' ? 'keyboard' : 'menu';
    items.push(
      {
        id: 'schedulerEarlier',
        label: g.text('schedulerEarlier'),
        hint: 'Alt+←',
        action: () => shiftEvent(svc, col, event, -1, how),
      },
      {
        id: 'schedulerLater',
        label: g.text('schedulerLater'),
        hint: 'Alt+→',
        action: () => shiftEvent(svc, col, event, 1, how),
      },
      {
        id: 'schedulerLonger',
        label: g.text('schedulerLonger'),
        hint: 'Alt+Shift+→',
        action: () => stretchEvent(svc, col, event, 1, how),
      },
      {
        id: 'schedulerShorter',
        label: g.text('schedulerShorter'),
        hint: 'Alt+Shift+←',
        disabled: !span || span.end - span.start <= step + 1e-9,
        action: () => stretchEvent(svc, col, event, -1, how),
      },
    );
    if (near.up)
      items.push({
        id: 'schedulerMoveUp',
        label: g.text('schedulerMoveTo', { resource: near.up[1] }),
        hint: 'Alt+↑',
        action: () => moveToRow(svc, col, event, -1, how),
      });
    if (near.down)
      items.push({
        id: 'schedulerMoveDown',
        label: g.text('schedulerMoveTo', { resource: near.down[1] }),
        hint: 'Alt+↓',
        action: () => moveToRow(svc, col, event, 1, how),
      });
    items.push('separator', {
      id: 'schedulerDelete',
      label: g.text('schedulerDelete'),
      hint: 'Delete',
      action: () => deleteEvent(svc, col, event, domEvent),
    });
  }
  g.menu.open(items, x, y);
}
