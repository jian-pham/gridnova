// The scheduler from the keyboard, on a focused scheduler cell. Enter goes into the row's
// events (the first, or the one last used); then ← and → go between them in time order,
// Home and End to the first and last, Enter clicks it (`onEventClick`), Delete removes it,
// and Escape (or ↑, ↓, Tab, which move on as usual) leaves them. Alt+← / Alt+→ move the
// event one snap, Alt+Shift+← / Alt+Shift+→ change its end, Alt+↑ / Alt+↓ move it to the
// row above or below; Shift+F10 or the menu key opens its menu. Each change is read out.
import type { GridCore } from '../../core/GridCore';
import type { CellParams } from '../../types';
import type { SchedulerService } from './SchedulerService';
import { announceEvent } from './edit';
import { deleteEvent, makeCurrent, moveToRow, shiftEvent, stretchEvent } from './actions';
import { openMenu } from './drag';

/** Handles a key on a focused scheduler cell. Returns whether it was taken. */
export function schedulerKey<T>(
  g: GridCore<T>,
  svc: SchedulerService<T>,
  p: CellParams<T>,
  e: KeyboardEvent,
): boolean {
  const col = p.column;
  const o = col.def.renderer === 'scheduler' ? col.def.scheduler : undefined;
  if (!o || p.node.group || p.node.total || e.ctrlKey || e.metaKey) return false;
  const rowId = String(p.node.id);
  const placed = svc.placed(col, rowId);
  const current = svc.currentIn(col, rowId);
  const browsing = !!current?.browsing;
  const editable = svc.editable(col);
  const at = current ? placed.findIndex((x) => x.event === current.event) : -1;
  // right to left: → goes back in time
  const key =
    g.rtl && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
      ? e.key === 'ArrowLeft'
        ? 'ArrowRight'
        : 'ArrowLeft'
      : e.key;
  const take = () => {
    e.preventDefault();
    return true;
  };
  const go = (i: number) => {
    const target = placed[Math.max(0, Math.min(placed.length - 1, i))];
    if (!target) return;
    makeCurrent(svc, col, target.event);
    const index = placed.indexOf(target) + 1;
    announceEvent(
      g,
      col,
      target.event,
      false,
      g.text('schedulerEventOf', { index, count: placed.length }),
    );
  };

  // the menu of the event the keyboard is on, or of the row (New event)
  if ((key === 'ContextMenu' && !e.shiftKey) || (key === 'F10' && e.shiftKey && !e.altKey)) {
    if (!editable) return false;
    const cell = [...g.frame.root.querySelectorAll<HTMLElement>('.gn-cell-focus .gn-sched')].find(
      (b) => b.dataset.schedCol === col.colId,
    );
    const evBox = browsing
      ? cell?.querySelector<HTMLElement>(`.gn-sched-event[data-index="${at}"]`)
      : null;
    const r = (evBox ?? cell)?.getBoundingClientRect();
    openMenu(
      svc,
      col,
      p.node,
      browsing ? current!.event : null,
      r?.left ?? 0,
      r?.bottom ?? 0,
      e,
      'keyboard',
    );
    return take();
  }

  if (e.altKey) {
    if (!editable || !placed.length) return false;
    const arrow = key === 'ArrowLeft' ? -1 : key === 'ArrowRight' ? 1 : 0;
    const vertical = key === 'ArrowUp' ? -1 : key === 'ArrowDown' ? 1 : 0;
    if (!arrow && !vertical) return false;
    const event = current?.event ?? placed[0].event;
    if (!current) makeCurrent(svc, col, event);
    // (Alt+← is also the browser's Back: taken, even when the event can go no further)
    take();
    if (vertical) {
      if (e.shiftKey) return true;
      moveToRow(svc, col, event, vertical as 1 | -1, 'keyboard');
    } else if (e.shiftKey) stretchEvent(svc, col, event, arrow as 1 | -1, 'keyboard');
    else shiftEvent(svc, col, event, arrow as 1 | -1, 'keyboard');
    return true;
  }

  if (!browsing) {
    if ((key === 'Enter' || key === 'F2') && !e.shiftKey) {
      if (!placed.length) {
        g.announcer.announce(g.text('schedulerNoEvents'));
        return take();
      }
      go(Math.max(0, at));
      return take();
    }
    return false;
  }

  switch (key) {
    case 'ArrowRight':
      go(at + 1);
      return take();
    case 'ArrowLeft':
      go(at - 1);
      return take();
    case 'Home':
      go(0);
      return take();
    case 'End':
      go(placed.length - 1);
      return take();
    case 'Enter':
      o.onEventClick?.({ event: current!.event, colId: col.colId, resourceId: rowId, domEvent: e });
      return take();
    case 'Delete':
    case 'Backspace': {
      if (!editable) return false;
      const next = placed[at + 1] ?? placed[at - 1];
      if (deleteEvent(svc, col, current!.event, e) && next) makeCurrent(svc, col, next.event);
      return take();
    }
    case 'Escape':
      makeCurrent(svc, col, current!.event, false);
      return take();
    default:
      // ↑, ↓, Tab and the rest move on as usual: the events are left
      if (
        key === 'ArrowUp' ||
        key === 'ArrowDown' ||
        key === 'Tab' ||
        key === 'PageUp' ||
        key === 'PageDown'
      )
        makeCurrent(svc, col, current!.event, false);
      return false;
  }
}
