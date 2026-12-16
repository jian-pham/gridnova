import type { GridCore } from '../core/GridCore';
import type { MouseHandler } from './MouseHandler';
import type { RowDragHandler } from './RowDragHandler';
import type { HeaderHandler } from './HeaderHandler';

/** How long a finger rests before a touch becomes a drag (or, released, a context menu). */
const LONG_PRESS = 450;
/** Movement, in pixels, that turns a waiting touch into a scroll. */
const SLOP = 8;
/** Two taps on one cell within this many ms are a double tap. */
const DOUBLE_TAP = 350;

type Kind = 'cells' | 'fill' | 'row' | 'header';

interface Press {
  id: number;
  kind: Kind;
  start: PointerEvent;
  /** `wait`: not yet a drag (a scroll or tap would end it); `drag`: the grid owns the finger. */
  mode: 'wait' | 'drag';
  timer: number;
  moved: boolean;
  /** Became a drag by a long press, not by pressing a handle. */
  long: boolean;
}

/**
 * Touch and pen input. The mouse handlers keep the mouse; this turns finger gestures into
 * the same actions:
 * - a tap focuses a cell (or sorts a column), a double tap edits;
 * - a finger that moves right away scrolls the grid, as on any page;
 * - a long press then a drag selects a range of cells (or moves a column);
 *   a long press released in place opens the context menu (or the header menu);
 * - the fill handle, row drag handles and column resize handles drag at once.
 */
export class TouchHandler<T> {
  private press: Press | null = null;
  private lastTap: { at: number; cell: Element | null } = { at: 0, cell: null };
  /** Time of the last touch, to drop the context menu the browser opens on a long press. */
  private lastTouch = 0;

  constructor(
    private readonly g: GridCore<T>,
    private readonly mouse: MouseHandler<T>,
    private readonly rowDrag: RowDragHandler<T>,
    private readonly header: HeaderHandler<T>,
  ) {}

  attach(): void {
    const { g } = this;
    g.listeners.on<PointerEvent>(g.frame.body.el, 'pointerdown', (e) => this.onBodyDown(e));
    g.listeners.on<PointerEvent>(g.frame.header.el, 'pointerdown', (e) => this.onHeaderDown(e));
    g.listeners.on<PointerEvent>(document, 'pointermove', (e) => this.onMove(e));
    g.listeners.on<PointerEvent>(document, 'pointerup', (e) => this.onUp(e));
    g.listeners.on<PointerEvent>(document, 'pointercancel', (e) => this.onCancel(e));
    // once the grid owns the finger, moving it must not scroll the page
    g.listeners.on<TouchEvent>(
      document,
      'touchmove',
      (e) => {
        if (this.press?.mode === 'drag' && e.cancelable) e.preventDefault();
      },
      { passive: false },
    );
    g.listeners.on<MouseEvent>(
      g.root,
      'contextmenu',
      (e) => {
        if (Date.now() - this.lastTouch < 1000) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
      { capture: true },
    );
  }

  /** True for a touch or pen press the grid should handle. */
  private wants(e: PointerEvent): boolean {
    if (e.pointerType === 'mouse' || !e.isPrimary) return false;
    if (!this.g.owns(e.target)) return false;
    // a press whose end never arrived (the finger left the window) gives way to a new one
    if (this.press) this.abort();
    // inputs (editors, filter fields) take their own touches
    return !(e.target as Element).closest('input, select, textarea, button, [contenteditable]');
  }

  private begin(e: PointerEvent, kind: Kind, mode: Press['mode']): void {
    this.lastTouch = Date.now();
    // no emulated mouse events after this touch: this handler does what they would
    e.preventDefault();
    const press: Press = {
      id: e.pointerId,
      kind,
      start: e,
      mode,
      timer: 0,
      moved: false,
      long: false,
    };
    if (mode === 'wait') press.timer = window.setTimeout(() => this.longPress(press), LONG_PRESS);
    else this.capture(e.pointerId);
    this.press = press;
  }

  /**
   * Sends the finger's events to the grid root while it drags: rows redraw as the grid
   * scrolls, and the element first touched may leave the page with its events.
   */
  private capture(id: number): void {
    try {
      this.g.root.setPointerCapture?.(id);
    } catch {
      // the pointer is already gone
    }
  }

  private abort(): void {
    const p = this.press!;
    this.end();
    if (p.kind === 'row') this.rowDrag.finish(false);
    else if (p.mode === 'drag' && p.kind !== 'header') this.mouse.endDrag(p.start);
  }

  private onBodyDown(e: PointerEvent): void {
    if (!this.wants(e)) return;
    const target = e.target as Element;
    if (target.closest('.gn-row-drag')) {
      this.begin(e, 'row', 'drag');
      this.rowDrag.onDown(e);
    } else if (target.closest('.gn-range-handle')) {
      this.begin(e, 'fill', 'drag');
      this.mouse.onMouseDown(e);
    } else {
      this.begin(e, 'cells', 'wait');
    }
  }

  private onHeaderDown(e: PointerEvent): void {
    if (!this.wants(e)) return;
    const target = e.target as Element;
    if (target.closest('.gn-filter-cell, .gn-header-tool')) return;
    if (target.closest('.gn-resize')) {
      this.begin(e, 'header', 'drag');
      this.header.onMouseDown(e); // follows the pointer until it lifts
      return;
    }
    this.begin(e, 'header', 'wait');
  }

  private longPress(press: Press): void {
    if (this.press !== press || press.mode !== 'wait') return;
    press.mode = 'drag';
    press.long = true;
    this.capture(press.id);
    navigator.vibrate?.(10);
    if (press.kind === 'cells') this.mouse.onMouseDown(press.start);
    // the header follows the finger itself; released in place it opens the menu instead
    else this.header.onMouseDown(press.start, { noClick: true });
  }

  private onMove(e: PointerEvent): void {
    const p = this.press;
    if (!p || e.pointerId !== p.id) return;
    const far = Math.hypot(e.clientX - p.start.clientX, e.clientY - p.start.clientY) > SLOP;
    if (p.mode === 'wait') {
      // the finger moved before the long press: the browser scrolls
      if (far) this.end();
      return;
    }
    if (far) p.moved = true;
    if (p.kind === 'cells' || p.kind === 'fill') this.mouse.onDragMove(e);
    else if (p.kind === 'row') this.rowDrag.onMove(e);
  }

  private onUp(e: PointerEvent): void {
    const p = this.press;
    if (!p || e.pointerId !== p.id) return;
    this.lastTouch = Date.now();
    this.end();
    if (p.mode === 'wait') return this.tap(p, e);
    if (p.kind === 'row') return this.rowDrag.finish(true);
    if (p.kind === 'header') {
      if (p.long && !p.moved) this.header.onContextMenu(withTarget(e, p.start.target));
      return;
    }
    this.mouse.endDrag(e);
    if (p.kind === 'cells' && p.long && !p.moved)
      this.mouse.onContextMenu(withTarget(e, p.start.target));
  }

  private onCancel(e: PointerEvent): void {
    if (this.press && e.pointerId === this.press.id) this.abort();
  }

  private end(): void {
    if (this.press) clearTimeout(this.press.timer);
    this.press = null;
  }

  /** A short touch: what a click does. */
  private tap(p: Press, e: PointerEvent): void {
    const { g } = this;
    if (p.kind === 'header') {
      const target = p.start.target as Element;
      if (target.closest('.gn-filter-btn')) return; // the native click opens the filter
      const col = this.header.leafAt(target);
      if (!col) return;
      if (col.special === 'check') this.header.onMouseDown(p.start);
      else this.header.click(col, e);
      return;
    }
    this.mouse.onMouseDown(p.start);
    this.mouse.endDrag(e);
    const cell = (p.start.target as Element).closest('.gn-cell');
    const now = Date.now();
    if (cell && this.lastTap.cell === cell && now - this.lastTap.at < DOUBLE_TAP) {
      this.lastTap = { at: 0, cell: null };
      this.mouse.ignoreDblClickUntil = now + 600;
      if (g.owns(cell)) this.mouse.onDblClick(withTarget(e, p.start.target));
    } else this.lastTap = { at: now, cell };
  }
}

/** The event, reporting another target (where the press started). */
function withTarget<E extends Event>(e: E, target: EventTarget | null): E {
  return new Proxy(e, {
    get: (obj, key) => {
      if (key === 'target') return target;
      const v = Reflect.get(obj, key, obj);
      return typeof v === 'function' ? v.bind(obj) : v;
    },
  });
}
