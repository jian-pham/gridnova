/**
 * A Kanban board without a grid (`createKanban`): the rows of the data are cards, in lanes by a
 * field of theirs (`laneField`), optionally in swimlanes by another (`swimlaneField`). Cards are
 * moved by dragging them (mouse, pen, or a long press on touch) or from the keyboard, which is
 * also the single-pointer way (WCAG 2.5.7): Space picks the focused card up, the arrow keys move
 * it, Space drops it and Escape puts it back. Every move is read out. The board writes each move
 * into the rows, so the same rows can be shown in a grid.
 */
import { DEFAULT_LOCALE_TEXT, fillText, type LocaleText } from '../../core/locale';
import { clear, closest, el, placeFixed } from '../../ui/elements';
import { Listeners } from '../../utils/listeners';
import {
  derivedBands,
  fullIndex,
  givenBands,
  keyOf,
  placeRow,
  sortByOrder,
  valueOf,
  writeValue,
  type Band,
} from './board';
import type {
  KanbanField,
  KanbanHandle,
  KanbanKey,
  KanbanLaneState,
  KanbanMove,
  KanbanOptions,
} from './types';

/** How far a mouse or pen moves (px) before a press on a card becomes a drag. */
const DRAG_THRESHOLD = 4;
/** How long a finger rests on a card (ms) before it is picked up; moving first scrolls. */
const TOUCH_HOLD = 350;
/** How far a finger may move (px) during the hold and still pick the card up. */
const TOUCH_SLOP = 8;
/** Within this distance (px) of the board's edge, a drag scrolls the board. */
const EDGE = 48;
/** The fastest the board scrolls during a drag (px a frame). */
const MAX_SPEED = 18;

let boards = 0;

/** A card being carried from the keyboard: where it came from and where it would land. */
interface Carry<R> {
  row: R;
  lane: Band;
  swim: Band | null;
  /** The place among the shown cards of the target cell, the carried card left out. */
  vi: number;
  fromLane: Band;
}

/** A press on a card, and the drag it became. */
interface Drag<R> {
  row: R;
  card: HTMLElement;
  pointerId: number;
  touch: boolean;
  startX: number;
  startY: number;
  x: number;
  y: number;
  started: boolean;
  timer: number;
  frame: number;
  listeners: Listeners;
  ghost?: HTMLElement;
  placeholder?: HTMLElement;
  offsetX: number;
  offsetY: number;
  fromLane?: Band;
  target: { lane: Band; swim: Band | null; vi: number } | null;
  refused?: HTMLElement;
}

/**
 * Draws a Kanban board in `container` from rows of data: one card per row, in lanes by
 * `laneField` (and swimlanes by `swimlaneField`). Returns a handle to change and read it.
 */
export function createKanban<R = Record<string, unknown>>(
  container: HTMLElement,
  options: KanbanOptions<R>,
): KanbanHandle<R> {
  let opts: KanbanOptions<R> = { ...options };
  let rows: R[] = [];
  let lanes: Band[] = [];
  let swims: Band[] | null = null;
  let laneMap = new Map<string, Band>();
  let swimMap = new Map<string, Band>();
  const laneCollapsed = new Set<string>();
  const swimCollapsed = new Set<string>();
  /** The roving tab stop: a card (by id) or a lane header (by lane). */
  let active: { card?: string; lane?: string } = {};
  let carry: Carry<R> | null = null;
  let drag: Drag<R> | null = null;
  let suppressClick = false;
  /** Set while a carried card's element is moved, so the focus it loses is not a leave. */
  let moving = false;
  let destroyed = false;
  const n = ++boards;

  const root = el('div', 'gn-kanban');
  const scroller = el('div', 'gn-kanban-scroller', root);
  const help = el('div', 'gn-kanban-sr', root);
  help.id = `gn-kanban-help-${n}`;
  const live = el('div', 'gn-live', root);
  live.setAttribute('aria-live', 'polite');
  live.setAttribute('aria-atomic', 'true');
  container.appendChild(root);
  const listeners = new Listeners();

  // ------------------------------------------------------------------ texts

  const text = (key: keyof LocaleText, vars?: Record<string, string | number>): string =>
    fillText(opts.localeText?.[key] ?? DEFAULT_LOCALE_TEXT[key], vars);

  const num = (v: number): string => {
    try {
      return v.toLocaleString(opts.locale);
    } catch {
      return String(v);
    }
  };

  /** A value as a card shows it. */
  const show = (v: unknown): string => {
    if (v == null) return '';
    if (v instanceof Date) {
      if (Number.isNaN(v.getTime())) return '';
      try {
        return v.toLocaleDateString(opts.locale);
      } catch {
        return v.toDateString();
      }
    }
    if (typeof v === 'number') return num(v);
    if (typeof v === 'boolean') return text(v ? 'yes' : 'no');
    if (Array.isArray(v)) return v.map(show).filter(Boolean).join(', ');
    return String(v);
  };

  const announce = (message: string): void => {
    // the same text again is no change to the region: a no-break space makes it one
    live.textContent = live.textContent === message ? `${message}\u00a0` : message;
  };

  // ------------------------------------------------------------------ the model

  const idOf = (row: R): KanbanKey =>
    opts.getId ? opts.getId(row) : (valueOf(row, 'id') as KanbanKey);
  const idKey = (row: R): string => keyOf(idOf(row));
  const rowByKey = (key: string | undefined): R | undefined =>
    key === undefined ? undefined : rows.find((r) => idKey(r) === key);

  const laneOf = (row: R): Band | undefined => laneMap.get(keyOf(valueOf(row, opts.laneField)));
  /** The row's swimlane; null without swimlanes, undefined when it is in none of them. */
  const swimOf = (row: R): Band | null | undefined =>
    swims ? swimMap.get(keyOf(valueOf(row, opts.swimlaneField!))) : null;

  const inCell =
    (lane: Band, swim: Band | null) =>
    (row: R): boolean =>
      keyOf(valueOf(row, opts.laneField)) === lane.key &&
      (!swim || keyOf(valueOf(row, opts.swimlaneField!)) === swim.key);
  const cellRows = (lane: Band, swim: Band | null): R[] => rows.filter(inCell(lane, swim));
  const laneCount = (lane: Band): number =>
    rows.filter((r) => laneOf(r) === lane && swimOf(r) !== undefined).length;

  const titleOf = (row: R): string => show(valueOf(row, opts.titleField ?? 'title'));
  const fieldsOf = (): KanbanField<R>[] =>
    (opts.fields ?? []).map((f) => (typeof f === 'string' ? { field: f } : f));
  const fieldText = (f: KanbanField<R>, row: R): string => {
    const v = valueOf(row, f.field);
    return f.format ? f.format(v, row) : show(v);
  };
  /** The card's name in what is read out. */
  const nameOf = (row: R): string => titleOf(row) || String(idOf(row));

  const passes = (row: R): boolean => {
    const f = opts.filter;
    if (!f) return true;
    if (typeof f === 'function') return !!f(row);
    const q = f.trim().toLowerCase();
    if (!q) return true;
    const hay = [titleOf(row), ...fieldsOf().map((fd) => fieldText(fd, row))].join(' ');
    return hay.toLowerCase().includes(q);
  };
  /** The shown cards of a cell, `except` left out. */
  const visibleRows = (lane: Band, swim: Band | null, except?: R): R[] =>
    cellRows(lane, swim).filter((r) => r !== except && passes(r));

  const movable = (row: R): boolean => opts.draggable !== false && (opts.canMove?.(row) ?? true);

  const isFull = (lane: Band, row: R): boolean =>
    !!opts.enforceLimits &&
    lane.limit != null &&
    laneOf(row) !== lane &&
    laneCount(lane) >= lane.limit;

  /**
   * Lanes and swimlanes from the options, or from the rows (keeping those known unless `reset`).
   * `given` applies the `collapsed` of the lanes and swimlanes in the options: only when they are
   * given, so a lane the user opened does not fold again when cards change.
   */
  const derive = (reset: boolean, given = false): void => {
    lanes = opts.lanes
      ? givenBands(opts.lanes)
      : derivedBands(rows, opts.laneField, reset ? [] : lanes);
    const field = opts.swimlaneField;
    if (!field) swims = null;
    else if (opts.swimlanes) swims = givenBands(opts.swimlanes);
    else {
      const known = reset || !swims ? [] : swims;
      swims = derivedBands(
        rows,
        field,
        known.filter((s) => s.key !== ''),
      );
      // rows without a value: a swimlane of their own, last
      if (known.some((s) => s.key === '') || rows.some((r) => keyOf(valueOf(r, field)) === ''))
        swims.push({ id: '', key: '', title: text('blank') });
    }
    const bands = given
      ? [...(opts.lanes ? lanes : []), ...(opts.swimlanes ? (swims ?? []) : [])]
      : [];
    for (const b of bands) {
      if (b.collapsed === undefined) continue;
      const set = lanes.includes(b) ? laneCollapsed : swimCollapsed;
      if (b.collapsed) set.add(b.key);
      else set.delete(b.key);
    }
    laneMap = new Map(lanes.map((b) => [b.key, b]));
    swimMap = new Map((swims ?? []).map((b) => [b.key, b]));
  };

  /** Numbers the cards of a cell again from 0 (`orderField`). */
  const renumber = (lane: Band | undefined, swim: Band | null | undefined): void => {
    if (!opts.orderField || !lane || swim === undefined) return;
    cellRows(lane, swim).forEach((r, i) => writeValue(r, opts.orderField!, i));
  };

  const getData = (): R[] => {
    const li = new Map(lanes.map((b, i) => [b.key, i]));
    const si = new Map((swims ?? []).map((b, i) => [b.key, i]));
    const rank = (row: R): [number, number] => [
      li.get(keyOf(valueOf(row, opts.laneField))) ?? Infinity,
      swims ? (si.get(keyOf(valueOf(row, opts.swimlaneField!))) ?? Infinity) : 0,
    ];
    return rows
      .map((row, i) => ({ row, i, r: rank(row) }))
      .sort((a, b) => a.r[0] - b.r[0] || a.r[1] - b.r[1] || a.i - b.i || 0)
      .map((x) => x.row);
  };

  const cellLabel = (lane: Band, swim: Band | null): string =>
    swim ? text('kanbanCell', { lane: lane.title, swimlane: swim.title }) : lane.title;

  /** "Card: Doing, 2 of 4." for a card where it is now (shown cards only). */
  const placeVars = (row: R, lane: Band, swim: Band | null, vi: number, count: number) => ({
    card: nameOf(row),
    lane: cellLabel(lane, swim),
    position: num(vi + 1),
    count: num(count),
  });

  /**
   * Moves a row to `index` among the other cards of a cell: asks `onCardMove`, writes the lane,
   * swimlane and order, draws the board again and tells `onChange`. False when refused.
   */
  const commitMove = (
    row: R,
    lane: Band,
    swim: Band | null,
    index: number,
    source: KanbanMove<R>['source'],
  ): boolean => {
    const fromLane = laneOf(row);
    const fromSwim = swimOf(row);
    const fromIndex =
      fromLane && fromSwim !== undefined ? cellRows(fromLane, fromSwim).indexOf(row) : -1;
    if (fromLane === lane && fromSwim === swim && index === fromIndex) {
      if (source !== 'api') {
        const vi = visibleRows(lane, swim).indexOf(row);
        announce(
          text('kanbanDropped', placeVars(row, lane, swim, vi, visibleRows(lane, swim).length)),
        );
      }
      render();
      return true;
    }
    if (source !== 'api' && isFull(lane, row)) {
      announce(text('kanbanLaneFull', { lane: lane.title, limit: num(lane.limit!) }));
      render();
      return false;
    }
    const move: KanbanMove<R> = {
      card: row,
      from: fromLane?.id ?? (valueOf(row, opts.laneField) as KanbanKey),
      to: lane.id,
      index,
      fromIndex,
      source,
    };
    if (swims) {
      move.fromSwimlane = fromSwim?.id ?? (valueOf(row, opts.swimlaneField!) as KanbanKey);
      move.toSwimlane = swim!.id;
    }
    if (opts.onCardMove?.(move) === false) {
      if (source !== 'api')
        announce(text('kanbanRefused', { card: nameOf(row), lane: cellLabel(lane, swim) }));
      render();
      return false;
    }
    writeValue(row, opts.laneField, lane.id);
    if (swim) writeValue(row, opts.swimlaneField!, swim.id);
    rows = placeRow(rows, row, inCell(lane, swim), index);
    renumber(lane, swim);
    if (fromLane !== lane || fromSwim !== swim) renumber(fromLane, fromSwim);
    active = { card: idKey(row) };
    render();
    if (source !== 'api') {
      const visible = visibleRows(lane, swim);
      announce(
        text('kanbanDropped', placeVars(row, lane, swim, visible.indexOf(row), visible.length)),
      );
    }
    opts.onChange?.(getData());
    return true;
  };

  // ------------------------------------------------------------------ drawing

  const cardElement = (row: R, lane: Band, swim: Band | null, index: number): HTMLElement => {
    const card = el('div', 'gn-kanban-card');
    card.setAttribute('role', 'listitem');
    card.tabIndex = -1;
    card.dataset.id = idKey(row);
    for (const c of (opts.cardClass?.(row) ?? '').split(/\s+/)) if (c) card.classList.add(c);
    if (movable(row)) card.setAttribute('aria-describedby', help.id);
    else card.classList.add('gn-kanban-fixed');
    if (opts.cardRenderer) {
      const out = opts.cardRenderer(row, {
        lane: lane.id,
        ...(swim ? { swimlane: swim.id } : {}),
        index,
      });
      if (typeof out === 'string') el('div', 'gn-kanban-card-body', card).textContent = out;
      else if (out) card.appendChild(out);
    } else {
      el('div', 'gn-kanban-card-title', card).textContent = titleOf(row);
      for (const f of fieldsOf()) {
        const v = fieldText(f, row);
        if (!v) continue;
        const line = el('div', 'gn-kanban-field', card);
        if (f.label) el('span', 'gn-kanban-field-label', line).textContent = f.label;
        el('span', 'gn-kanban-field-value', line).textContent = v;
      }
    }
    if (carry && carry.row === row) card.classList.add('gn-kanban-grabbed');
    return card;
  };

  const isRtl = (): boolean =>
    opts.rtl ?? container.closest('[dir]')?.getAttribute('dir') === 'rtl';

  /** Gives `target` a description: a hidden text in `parent`. */
  let described = 0;
  const describe = (target: HTMLElement, parent: HTMLElement, description: string): void => {
    const d = el('span', 'gn-kanban-sr', parent);
    d.id = `gn-kanban-${n}-d${++described}`;
    d.textContent = description;
    target.setAttribute('aria-describedby', d.id);
  };

  function render(): void {
    if (destroyed) return;
    const focused = root.contains(document.activeElement) && document.activeElement !== root;
    // a swimlane's button is no roving item: it gets the focus back itself
    const swimFocus = closest(
      document.activeElement,
      '.gn-kanban-swim-fold',
      scroller,
    )?.closest<HTMLElement>('.gn-kanban-swim')?.dataset.swim;
    const { scrollLeft, scrollTop } = scroller;
    clear(scroller);
    described = 0;
    root.className = ['gn-kanban', opts.theme ?? '', isRtl() ? 'gn-rtl' : '']
      .filter(Boolean)
      .join(' ');
    if (opts.rtl) root.dir = 'rtl';
    else if (opts.rtl === false) root.dir = 'ltr';
    else root.removeAttribute('dir');
    const h = opts.height;
    root.style.height = h == null ? '' : typeof h === 'number' ? `${h}px` : h;
    root.setAttribute('role', 'region');
    root.setAttribute('aria-label', opts.label ?? text('kanbanBoard'));
    help.textContent = text('kanbanHelp');

    const heads = el('div', 'gn-kanban-heads', scroller);
    for (const lane of lanes) {
      const count = laneCount(lane);
      const over = lane.limit != null && count > lane.limit;
      const collapsed = laneCollapsed.has(lane.key);
      const head = el('div', 'gn-kanban-head', heads);
      head.dataset.lane = lane.key;
      if (collapsed) head.classList.add('gn-kanban-collapsed');
      if (over) head.classList.add('gn-kanban-over');
      // the toggle is named by its title alone (what is seen); the count is its description
      const toggle = el('span', 'gn-kanban-toggle', head);
      toggle.dataset.lane = lane.key;
      toggle.setAttribute('role', 'button');
      toggle.tabIndex = -1;
      toggle.setAttribute('aria-expanded', String(!collapsed));
      toggle.title = text(collapsed ? 'kanbanExpand' : 'kanbanCollapse', { lane: lane.title });
      el('span', 'gn-kanban-fold', toggle).setAttribute('aria-hidden', 'true');
      el('span', 'gn-kanban-title', toggle).textContent = lane.title;
      const badge = el('span', 'gn-kanban-count', head);
      badge.textContent = lane.limit != null ? `${num(count)} / ${num(lane.limit)}` : num(count);
      badge.setAttribute('aria-hidden', 'true');
      const vars = { count: num(count), limit: num(lane.limit ?? 0) };
      describe(
        toggle,
        head,
        text(
          lane.limit == null ? 'kanbanCount' : over ? 'kanbanCountOver' : 'kanbanCountLimit',
          vars,
        ),
      );
    }

    for (const swim of swims ?? [null]) {
      const section = el('div', 'gn-kanban-swim', scroller);
      if (swim) {
        section.dataset.swim = swim.key;
        const collapsed = swimCollapsed.has(swim.key);
        const shead = el('div', 'gn-kanban-swim-head', section);
        const btn = el('button', 'gn-kanban-swim-fold', shead);
        btn.type = 'button';
        btn.setAttribute('aria-expanded', String(!collapsed));
        el('span', 'gn-kanban-fold', btn).setAttribute('aria-hidden', 'true');
        el('span', 'gn-kanban-title', btn).textContent = swim.title;
        const count = rows.filter((r) => laneOf(r) && swimOf(r) === swim).length;
        const badge = el('span', 'gn-kanban-count', shead);
        badge.textContent = num(count);
        badge.setAttribute('aria-hidden', 'true');
        describe(btn, shead, text('kanbanCount', { count: num(count) }));
        if (collapsed) {
          section.classList.add('gn-kanban-collapsed');
          continue;
        }
      }
      const line = el('div', 'gn-kanban-row', section);
      for (const lane of lanes) {
        const cell = el('div', 'gn-kanban-cell', line);
        cell.dataset.lane = lane.key;
        cell.dataset.swim = swim?.key ?? '';
        if (laneCollapsed.has(lane.key)) {
          // a strip with the title on its side; the header's toggle is what the keyboard uses
          cell.classList.add('gn-kanban-collapsed');
          const strip = el('div', 'gn-kanban-strip', cell);
          strip.setAttribute('aria-hidden', 'true');
          strip.title = text('kanbanExpand', { lane: lane.title });
          el('span', 'gn-kanban-title', strip).textContent = lane.title;
          el('span', 'gn-kanban-count', strip).textContent = num(laneCount(lane));
          continue;
        }
        cell.setAttribute('role', 'list');
        cell.setAttribute('aria-label', cellLabel(lane, swim));
        cellRows(lane, swim).forEach((row, index) => {
          if (passes(row)) cell.appendChild(cardElement(row, lane, swim, index));
        });
      }
    }
    scroller.scrollLeft = scrollLeft;
    scroller.scrollTop = scrollTop;
    rove();
    const swimButton =
      swimFocus === undefined
        ? undefined
        : [...scroller.querySelectorAll<HTMLElement>('.gn-kanban-swim')]
            .find((s) => s.dataset.swim === swimFocus)
            ?.querySelector<HTMLElement>('.gn-kanban-swim-fold');
    if (swimButton) swimButton.focus();
    else if (focused) focusActive();
  }

  // ------------------------------------------------------------------ focus

  const cards = (): HTMLElement[] => [...scroller.querySelectorAll<HTMLElement>('.gn-kanban-card')];
  const headEl = (laneKey: string): HTMLElement | undefined =>
    [...scroller.querySelectorAll<HTMLElement>('.gn-kanban-toggle')].find(
      (h) => h.dataset.lane === laneKey,
    );
  const cardEl = (key: string): HTMLElement | undefined =>
    cards().find((c) => c.dataset.id === key);
  const cellEl = (lane: Band, swim: Band | null): HTMLElement | undefined =>
    [...scroller.querySelectorAll<HTMLElement>('.gn-kanban-cell')].find(
      (c) => c.dataset.lane === lane.key && c.dataset.swim === (swim?.key ?? ''),
    );

  /** Gives the tab stop to the active card or header (or the first card, or first header). */
  function rove(): void {
    const items = [...scroller.querySelectorAll<HTMLElement>('.gn-kanban-card, .gn-kanban-toggle')];
    for (const i of items) i.tabIndex = -1;
    const target =
      (active.card !== undefined && cardEl(active.card)) ||
      (active.lane !== undefined && headEl(active.lane)) ||
      cards()[0] ||
      scroller.querySelector<HTMLElement>('.gn-kanban-toggle');
    if (target) target.tabIndex = 0;
  }

  function focusActive(): void {
    scroller.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
  }

  function focusItem(item: HTMLElement): void {
    active =
      item.dataset.id !== undefined ? { card: item.dataset.id } : { lane: item.dataset.lane };
    rove();
    item.focus();
    item.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }

  /** Where a card element is: its lane, swimlane and place among the shown cards. */
  const placeOf = (card: HTMLElement) => {
    const cell = card.parentElement!;
    const lane = laneMap.get(cell.dataset.lane!)!;
    const swim = swims ? swimMap.get(cell.dataset.swim!)! : null;
    const vi = [...cell.querySelectorAll('.gn-kanban-card')].indexOf(card);
    return { cell, lane, swim, vi };
  };

  /** The card and header elements of a lane, top to bottom: the header first. */
  const column = (laneKey: string): HTMLElement[] => {
    const head = headEl(laneKey);
    const out: HTMLElement[] = head ? [head] : [];
    for (const cell of scroller.querySelectorAll<HTMLElement>('.gn-kanban-cell'))
      if (cell.dataset.lane === laneKey)
        out.push(...cell.querySelectorAll<HTMLElement>('.gn-kanban-card'));
    return out;
  };

  /** The lane `step` lanes away (on screen: right is +1), past collapsed ones when `open`. */
  const laneBeside = (lane: Band, step: number, open: boolean): Band | undefined => {
    const dir = isRtl() ? -step : step;
    for (let i = lanes.indexOf(lane) + dir; i >= 0 && i < lanes.length; i += dir)
      if (!open || !laneCollapsed.has(lanes[i].key)) return lanes[i];
    return undefined;
  };

  /** Moves the focus with the arrow keys, Home and End. True when the key was one of them. */
  function navigate(item: HTMLElement, key: string): boolean {
    const laneKey = item.dataset.lane ?? item.parentElement?.dataset.lane;
    const lane = laneKey !== undefined ? laneMap.get(laneKey) : undefined;
    if (!lane) return false;
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      const next = laneBeside(lane, key === 'ArrowRight' ? 1 : -1, false);
      if (!next) return true;
      let target = headEl(next.key);
      if (item.classList.contains('gn-kanban-card')) {
        const { swim, vi } = placeOf(item);
        const cell = cellEl(next, swim);
        const list = cell ? [...cell.querySelectorAll<HTMLElement>('.gn-kanban-card')] : [];
        if (list.length) target = list[Math.min(vi, list.length - 1)];
      }
      if (target) focusItem(target);
      return true;
    }
    const col = column(lane.key);
    const i = col.indexOf(item);
    const target =
      key === 'ArrowDown'
        ? col[i + 1]
        : key === 'ArrowUp'
          ? col[i - 1]
          : key === 'Home'
            ? (col[1] ?? col[0])
            : key === 'End'
              ? col[col.length - 1]
              : undefined;
    if (key !== 'ArrowDown' && key !== 'ArrowUp' && key !== 'Home' && key !== 'End') return false;
    if (target) focusItem(target);
    return true;
  }

  // ------------------------------------------------------------------ keyboard moves

  function pickUp(row: R): void {
    const lane = laneOf(row);
    const swim = swimOf(row);
    if (!lane || swim === undefined || !movable(row)) return;
    const vi = visibleRows(lane, swim).indexOf(row);
    carry = { row, lane, swim, vi, fromLane: lane };
    cardEl(idKey(row))?.classList.add('gn-kanban-grabbed');
    root.classList.add('gn-kanban-carrying');
    announce(
      text('kanbanPickedUp', placeVars(row, lane, swim, vi, visibleRows(lane, swim).length)),
    );
  }

  /** Shows the carried card where it would land, and reads the place out. */
  function preview(): void {
    const c = carry!;
    const card = cardEl(idKey(c.row));
    const cell = cellEl(c.lane, c.swim);
    if (!card || !cell) return;
    const others = [...cell.querySelectorAll<HTMLElement>('.gn-kanban-card')].filter(
      (x) => x !== card,
    );
    moving = true;
    cell.insertBefore(card, others[c.vi] ?? null);
    card.focus();
    moving = false;
    card.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    const count = visibleRows(c.lane, c.swim, c.row).length + 1;
    announce(text('kanbanMovedTo', placeVars(c.row, c.lane, c.swim, c.vi, count)));
  }

  function carryKey(e: KeyboardEvent): void {
    const c = carry!;
    const others = () => visibleRows(c.lane, c.swim, c.row).length;
    const openSwims = (swims ?? []).filter((s) => !swimCollapsed.has(s.key));
    const swimStep = (step: number): Band | undefined =>
      c.swim ? openSwims[openSwims.indexOf(c.swim) + step] : undefined;
    switch (e.key) {
      case 'ArrowUp': {
        if (c.vi > 0) c.vi--;
        else {
          const prev = swimStep(-1);
          if (!prev) break;
          c.swim = prev;
          c.vi = others();
        }
        preview();
        break;
      }
      case 'ArrowDown': {
        if (c.vi < others()) c.vi++;
        else {
          const next = swimStep(1);
          if (!next) break;
          c.swim = next;
          c.vi = 0;
        }
        preview();
        break;
      }
      case 'ArrowLeft':
      case 'ArrowRight': {
        const next = laneBeside(c.lane, e.key === 'ArrowRight' ? 1 : -1, true);
        if (!next) break;
        if (isFull(next, c.row)) {
          announce(text('kanbanLaneFull', { lane: next.title, limit: num(next.limit!) }));
          break;
        }
        c.lane = next;
        c.vi = Math.min(c.vi, others());
        preview();
        break;
      }
      case 'Home':
        c.vi = 0;
        preview();
        break;
      case 'End':
        c.vi = others();
        preview();
        break;
      case ' ':
      case 'Enter':
        drop();
        break;
      case 'Escape':
        cancelCarry(true);
        break;
      case 'Tab':
        cancelCarry(false);
        return;
      default:
        return;
    }
    e.preventDefault();
  }

  function drop(): void {
    const c = carry!;
    carry = null;
    root.classList.remove('gn-kanban-carrying');
    const all = cellRows(c.lane, c.swim).filter((r) => r !== c.row);
    const index = fullIndex(all, visibleRows(c.lane, c.swim, c.row), c.vi);
    active = { card: idKey(c.row) };
    commitMove(c.row, c.lane, c.swim, index, 'keyboard');
    focusActive();
  }

  function cancelCarry(refocus: boolean): void {
    const c = carry;
    if (!c) return;
    carry = null;
    root.classList.remove('gn-kanban-carrying');
    active = { card: idKey(c.row) };
    render();
    if (refocus) focusActive();
    announce(text('kanbanCancelled', { card: nameOf(c.row), lane: c.fromLane.title }));
  }

  listeners.on<KeyboardEvent>(root, 'keydown', (e) => {
    if (drag?.started) return;
    if (carry) {
      carryKey(e);
      return;
    }
    const item = closest(e.target, '.gn-kanban-card, .gn-kanban-toggle', scroller);
    // keys in a control drawn inside a card (cardRenderer) are the control's
    if (!item || e.target !== item || e.altKey || e.ctrlKey || e.metaKey) return;
    if (item.classList.contains('gn-kanban-toggle')) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleLane(item.dataset.lane!);
        return;
      }
    } else {
      const row = rowByKey(item.dataset.id);
      if (row && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault();
        if (e.key === 'Enter' && opts.onCardClick) opts.onCardClick(row, e);
        else pickUp(row);
        return;
      }
    }
    if (navigate(item, e.key)) e.preventDefault();
  });

  listeners.on<FocusEvent>(root, 'focusin', (e) => {
    const item = closest(e.target, '.gn-kanban-card, .gn-kanban-toggle', scroller);
    if (!item || moving) return;
    active =
      item.dataset.id !== undefined ? { card: item.dataset.id } : { lane: item.dataset.lane };
    rove();
  });

  listeners.on<FocusEvent>(root, 'focusout', (e) => {
    if (!carry || moving) return;
    const next = e.relatedTarget as Node | null;
    if (!next || !root.contains(next)) cancelCarry(false);
  });

  // ------------------------------------------------------------------ clicks

  listeners.on<MouseEvent>(root, 'click', (e) => {
    if (suppressClick) return;
    const swimBtn = closest(e.target, '.gn-kanban-swim-fold', scroller);
    if (swimBtn) {
      toggleSwimlane(swimBtn.closest<HTMLElement>('.gn-kanban-swim')!.dataset.swim!);
      return;
    }
    const strip = closest(e.target, '.gn-kanban-cell.gn-kanban-collapsed', scroller);
    if (strip) {
      toggleLane(strip.dataset.lane!);
      return;
    }
    const head = closest(e.target, '.gn-kanban-head', scroller);
    if (head) {
      // the toggle itself is what assistive technology clicks (it has role=button)
      if (
        head.classList.contains('gn-kanban-collapsed') ||
        closest(e.target, '.gn-kanban-fold', head) ||
        closest(e.target, '.gn-kanban-toggle', head) === e.target
      )
        toggleLane(head.dataset.lane!);
      return;
    }
    const card = closest(e.target, '.gn-kanban-card', scroller);
    const row = card && rowByKey(card.dataset.id);
    if (card && row) {
      active = { card: card.dataset.id };
      rove();
      // a press does not focus the card (it is held back so a drag selects no text)
      card.focus({ preventScroll: true });
      opts.onCardClick?.(row, e);
    }
  });

  // ------------------------------------------------------------------ dragging

  /** The cell under a point, and the place among its cards the point is before. */
  function hit(d: Drag<R>): void {
    const under = document.elementFromPoint?.(d.x, d.y) ?? null;
    const cell = closest(under, '.gn-kanban-cell', scroller);
    if (!cell || cell.classList.contains('gn-kanban-collapsed')) return;
    const lane = laneMap.get(cell.dataset.lane!);
    const swim = swims ? swimMap.get(cell.dataset.swim!) : null;
    if (!lane || swim === undefined) return;
    if (d.refused && d.refused !== cell) d.refused.classList.remove('gn-kanban-refuse');
    d.refused = undefined;
    if (isFull(lane, d.row)) {
      cell.classList.add('gn-kanban-refuse');
      d.refused = cell;
      d.placeholder!.remove();
      d.target = null;
      return;
    }
    const list = [...cell.querySelectorAll<HTMLElement>('.gn-kanban-card')].filter(
      (c) => c !== d.card,
    );
    let vi = list.findIndex((c) => {
      const r = c.getBoundingClientRect();
      return d.y < r.top + r.height / 2;
    });
    if (vi < 0) vi = list.length;
    cell.insertBefore(d.placeholder!, list[vi] ?? null);
    d.target = { lane, swim, vi };
  }

  /** Scrolls the board while the pointer is near its edge, a frame at a time. */
  function autoScroll(): void {
    const d = drag;
    if (!d?.started) return;
    const r = scroller.getBoundingClientRect();
    const speed = (near: number, far: number): number =>
      near < EDGE
        ? -Math.ceil((Math.min(EDGE, EDGE - near) / EDGE) * MAX_SPEED)
        : far < EDGE
          ? Math.ceil((Math.min(EDGE, EDGE - far) / EDGE) * MAX_SPEED)
          : 0;
    if (r.width && r.height) {
      const dx = speed(d.x - r.left, r.right - d.x);
      const dy = speed(d.y - r.top, r.bottom - d.y);
      if (dx || dy) {
        scroller.scrollLeft += dx;
        scroller.scrollTop += dy;
        hit(d);
      }
    }
    d.frame = requestAnimationFrame(autoScroll);
  }

  function startDrag(d: Drag<R>): void {
    if (carry) cancelCarry(false);
    d.started = true;
    const rect = d.card.getBoundingClientRect();
    const ghost = d.card.cloneNode(true) as HTMLElement;
    ghost.classList.add('gn-kanban-ghost');
    ghost.removeAttribute('tabindex');
    ghost.removeAttribute('role');
    ghost.removeAttribute('aria-describedby');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.style.width = `${rect.width}px`;
    root.appendChild(ghost);
    d.ghost = ghost;
    d.offsetX = d.startX - rect.left;
    d.offsetY = d.startY - rect.top;
    const placeholder = el('div', 'gn-kanban-placeholder');
    placeholder.style.height = `${rect.height}px`;
    d.card.parentElement!.insertBefore(placeholder, d.card);
    d.placeholder = placeholder;
    const { lane, swim, vi } = placeOf(d.card);
    d.fromLane = lane;
    d.target = { lane, swim, vi };
    d.card.classList.add('gn-kanban-source');
    root.classList.add('gn-kanban-dragging');
    if (d.touch)
      d.listeners.on(document, 'touchmove', (e) => e.preventDefault(), { passive: false });
    follow(d);
    if (typeof requestAnimationFrame === 'function') d.frame = requestAnimationFrame(autoScroll);
  }

  function follow(d: Drag<R>): void {
    placeFixed(d.ghost!, d.x - d.offsetX, d.y - d.offsetY);
    hit(d);
  }

  function endDrag(commit: boolean): void {
    const d = drag;
    if (!d) return;
    drag = null;
    clearTimeout(d.timer);
    if (d.frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(d.frame);
    d.listeners.dispose();
    if (!d.started) return;
    d.ghost?.remove();
    d.placeholder?.remove();
    d.refused?.classList.remove('gn-kanban-refuse');
    d.card.classList.remove('gn-kanban-source');
    root.classList.remove('gn-kanban-dragging');
    suppressClick = true;
    setTimeout(() => (suppressClick = false), 0);
    const t = d.target;
    if (commit && t) {
      const all = cellRows(t.lane, t.swim).filter((r) => r !== d.row);
      const index = fullIndex(all, visibleRows(t.lane, t.swim, d.row), t.vi);
      commitMove(d.row, t.lane, t.swim, index, 'pointer');
    } else {
      render();
      if (!commit)
        announce(text('kanbanCancelled', { card: nameOf(d.row), lane: d.fromLane!.title }));
    }
  }

  listeners.on<PointerEvent>(root, 'pointerdown', (e) => {
    if (drag || carry || e.button !== 0 || e.isPrimary === false) return;
    const card = closest(e.target, '.gn-kanban-card', scroller);
    if (!card || closest(e.target, 'button, a, input, textarea, select, [contenteditable]', card))
      return;
    const row = rowByKey(card.dataset.id);
    if (!row || !movable(row)) return;
    const d: Drag<R> = {
      row,
      card,
      pointerId: e.pointerId,
      touch: e.pointerType === 'touch',
      startX: e.clientX,
      startY: e.clientY,
      x: e.clientX,
      y: e.clientY,
      started: false,
      timer: 0,
      frame: 0,
      listeners: new Listeners(),
      offsetX: 0,
      offsetY: 0,
      target: null,
    };
    drag = d;
    if (!d.touch) e.preventDefault(); // no text selection while dragging
    if (d.touch) d.timer = window.setTimeout(() => drag === d && startDrag(d), TOUCH_HOLD);
    d.listeners.on<PointerEvent>(document, 'pointermove', (ev) => {
      if (ev.pointerId !== d.pointerId) return;
      d.x = ev.clientX;
      d.y = ev.clientY;
      if (!d.started) {
        const dist = Math.hypot(d.x - d.startX, d.y - d.startY);
        if (d.touch) {
          if (dist > TOUCH_SLOP) endDrag(false); // a swipe: the page scrolls
          return;
        }
        if (dist < DRAG_THRESHOLD) return;
        startDrag(d);
        return;
      }
      ev.preventDefault();
      follow(d);
    });
    d.listeners.on<PointerEvent>(document, 'pointerup', (ev) => {
      if (ev.pointerId === d.pointerId) endDrag(true);
    });
    d.listeners.on<PointerEvent>(document, 'pointercancel', (ev) => {
      if (ev.pointerId === d.pointerId) endDrag(false);
    });
    d.listeners.on<KeyboardEvent>(document, 'keydown', (ev) => {
      if (ev.key === 'Escape' && d.started) {
        ev.preventDefault();
        endDrag(false);
      }
    });
  });

  // ------------------------------------------------------------------ the handle

  function toggleLane(key: KanbanKey, collapsed?: boolean): void {
    const k = keyOf(key);
    if (!laneMap.has(k)) return;
    const to = collapsed ?? !laneCollapsed.has(k);
    if (to) laneCollapsed.add(k);
    else laneCollapsed.delete(k);
    if (carry) cancelCarry(false);
    render();
  }

  function toggleSwimlane(key: KanbanKey, collapsed?: boolean): void {
    const k = keyOf(key);
    if (!swimMap.has(k)) return;
    const to = collapsed ?? !swimCollapsed.has(k);
    if (to) swimCollapsed.add(k);
    else swimCollapsed.delete(k);
    if (carry) cancelCarry(false);
    render();
  }

  const stopMoves = (): void => {
    endDrag(false);
    if (carry) {
      carry = null;
      root.classList.remove('gn-kanban-carrying');
    }
  };

  const setData = (data: R[]): void => {
    stopMoves();
    rows = opts.orderField ? sortByOrder(data ?? [], opts.orderField) : [...(data ?? [])];
    derive(true);
    render();
  };

  rows = opts.orderField
    ? sortByOrder(options.data ?? [], opts.orderField)
    : [...(options.data ?? [])];
  derive(true, true);
  render();

  return {
    element: root,
    setData,
    getData,
    setOptions(next) {
      stopMoves();
      const { data: _ignored, ...rest } = next as KanbanOptions<R>;
      void _ignored;
      const given = 'lanes' in rest || 'swimlanes' in rest;
      const reset =
        given ||
        (rest.laneField !== undefined && rest.laneField !== opts.laneField) ||
        (rest.swimlaneField !== opts.swimlaneField && 'swimlaneField' in rest);
      opts = { ...opts, ...rest };
      if (rest.orderField) rows = sortByOrder(rows, rest.orderField);
      derive(reset, given);
      render();
    },
    addCard(row, lane, index) {
      stopMoves();
      if (lane !== undefined) writeValue(row, opts.laneField, laneMap.get(keyOf(lane))?.id ?? lane);
      rows.push(row);
      derive(false);
      const l = laneOf(row);
      const s = swimOf(row);
      if (l && s !== undefined) {
        rows = placeRow(rows, row, inCell(l, s), index ?? Infinity);
        renumber(l, s);
      }
      render();
      opts.onChange?.(getData());
    },
    removeCard(id) {
      const row = rowByKey(keyOf(id));
      if (!row) return false;
      stopMoves();
      const l = laneOf(row);
      const s = swimOf(row);
      rows = rows.filter((r) => r !== row);
      renumber(l, s);
      if (active.card === keyOf(id)) active = {};
      render();
      opts.onChange?.(getData());
      return true;
    },
    moveCard(id, laneId, index, swimId) {
      const row = rowByKey(keyOf(id));
      const lane = laneMap.get(keyOf(laneId));
      if (!row || !lane) return false;
      const swim = swims ? (swimId !== undefined ? swimMap.get(keyOf(swimId)) : swimOf(row)) : null;
      if (swim === undefined) return false;
      stopMoves();
      const others = cellRows(lane, swim).filter((r) => r !== row).length;
      const at = Math.max(0, Math.min(index ?? others, others));
      return commitMove(row, lane, swim, at, 'api');
    },
    setFilter(filter) {
      stopMoves();
      opts = { ...opts, filter };
      render();
    },
    toggleLane,
    toggleSwimlane,
    getLanes(): KanbanLaneState[] {
      return lanes.map((lane) => {
        const count = laneCount(lane);
        return {
          id: lane.id,
          title: lane.title,
          ...(lane.limit != null ? { limit: lane.limit } : {}),
          count,
          overLimit: lane.limit != null && count > lane.limit,
          collapsed: laneCollapsed.has(lane.key),
        };
      });
    },
    focusCard(id) {
      const card = cardEl(keyOf(id));
      if (!card) return false;
      focusItem(card);
      return true;
    },
    refresh() {
      stopMoves();
      derive(false);
      render();
    },
    destroy() {
      stopMoves();
      destroyed = true;
      listeners.dispose();
      root.remove();
    },
  };
}
