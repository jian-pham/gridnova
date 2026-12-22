import { placeFixed } from './elements';
import { textOf, type TextSource } from './texts';
import { TimeField } from './TimeField';

/** Options of a `TimePopup`. */
export interface TimePopupOptions {
  /** Where the popup is put while it shows (the grid root). */
  container: HTMLElement;
  api?: TextSource;
  hour12: boolean;
  periods: [string, string];
  /** Minutes the minutes arrows and Up / Down add. Default 1. */
  step?: number;
  /** No Clear button (a required column). */
  noClear?: boolean;
  rtl?: boolean;
  /** Reads a pasted time as seconds since midnight. */
  parse?: (text: string) => number | null;
  /** The boxes changed: what they hold (null: empty, undefined: no valid time). */
  onChange?: (seconds: number | null | undefined) => void;
  /** Now: the current time, set in the boxes. */
  onNow?: (seconds: number) => void;
  onClear?: () => void;
  onOk?: () => void;
  onCancel?: () => void;
  /** Escape in the popup: it closes; the owner takes the focus back. */
  onClose?: () => void;
}

let popupSeq = 0;

/**
 * The time editor's popup, laid out as the calendar is: hours, minutes and seconds boxes with
 * an up and a down arrow on each (and AM / PM), then Now and Clear, Cancel and OK. It opens
 * under its anchor; a press outside it, a scroll under it or a resize closes it.
 */
export class TimePopup {
  readonly el: HTMLDivElement;
  readonly id: string;
  readonly field: TimeField;
  private anchor?: HTMLElement;
  private owner?: HTMLElement;

  constructor(private readonly o: TimePopupOptions) {
    const t = (key: string, fallback: string) => textOf(o.api, key, fallback);
    this.id = `gn-timepop-${++popupSeq}`;
    const el = (this.el = document.createElement('div'));
    // the calendar's box, buttons and footer
    el.className = 'gn-calendar gn-time-popup';
    el.id = this.id;
    el.hidden = true;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', t('timeDialog', 'Choose time'));
    if (o.rtl) el.dir = 'rtl';

    this.field = new TimeField({
      api: o.api,
      hour12: o.hour12,
      periods: o.periods,
      seconds: true,
      step: o.step,
      spinners: true,
      parse: o.parse,
      onChange: () => o.onChange?.(this.field.value),
    });
    const body = document.createElement('div');
    body.className = 'gn-time-popup-body';
    body.appendChild(this.field.el);

    const foot = document.createElement('div');
    foot.className = 'gn-cal-foot';
    foot.appendChild(
      this.button('gn-cal-today gn-cal-now', t('calendarNow', 'Now'), () => {
        const d = new Date();
        const secs = d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
        this.field.value = secs;
        o.onNow?.(secs);
      }),
    );
    if (!o.noClear)
      foot.appendChild(
        this.button('gn-cal-clear', t('calendarClear', 'Clear'), () => o.onClear?.()),
      );
    foot.appendChild(
      this.button('gn-cal-cancel', t('calendarCancel', 'Cancel'), () => o.onCancel?.()),
    );
    foot.appendChild(this.button('gn-cal-ok', t('calendarOk', 'OK'), () => o.onOk?.()));
    el.append(body, foot);

    el.addEventListener('mousedown', (e) => {
      e.stopPropagation(); // not a press on the grid
      if (!(e.target instanceof HTMLInputElement) && e.target !== this.field.period)
        e.preventDefault();
    });
    // the keys the boxes leave: Enter is OK, Escape closes; none reach the grid but Tab
    el.addEventListener('keydown', (e) => {
      if (e.isComposing || e.key === 'Tab') return;
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        o.onOk?.();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.hide();
        o.onClose?.();
      }
    });
  }

  private button(className: string, text: string, onClick: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = className;
    b.tabIndex = -1;
    b.textContent = text;
    b.addEventListener('click', onClick);
    return b;
  }

  get open(): boolean {
    return this.el.isConnected && !this.el.hidden;
  }

  /** Shows the popup under `anchor` (over it when there is no room below). */
  show(anchor: HTMLElement, owner: HTMLElement = anchor): void {
    this.anchor = anchor;
    this.owner = owner;
    owner.setAttribute('aria-controls', this.id);
    owner.setAttribute('aria-expanded', 'true');
    this.el.hidden = false;
    if (!this.el.isConnected) {
      this.o.container.appendChild(this.el);
      document.addEventListener('mousedown', this.away, true);
      document.addEventListener('scroll', this.scrolled, true);
      window.addEventListener('resize', this.closeNow);
    }
    const r = anchor.getBoundingClientRect();
    const w = this.el.offsetWidth;
    const h = this.el.offsetHeight || 200;
    let left = this.o.rtl ? r.right - w : r.left;
    left = Math.max(4, Math.min(left, window.innerWidth - w - 4));
    const below = window.innerHeight - r.bottom;
    placeFixed(this.el, left, below < h + 4 && r.top > below ? r.top - 2 - h : r.bottom + 2);
  }

  private readonly away = (e: Event): void => {
    const target = e.target as Node | null;
    if (target && (this.el.contains(target) || this.anchor?.contains(target))) return;
    this.hide();
  };

  /** A scroll that moves the anchor (the grid, the page) closes it; one inside it does not. */
  private readonly scrolled = (e: Event): void => {
    const t = e.target;
    const a = this.anchor;
    if (t === document || (t instanceof Node && a && t.contains(a) && !a.contains(t))) this.hide();
  };

  private readonly closeNow = (): void => this.hide();

  hide(): void {
    document.removeEventListener('mousedown', this.away, true);
    document.removeEventListener('scroll', this.scrolled, true);
    window.removeEventListener('resize', this.closeNow);
    this.el.hidden = true;
    this.el.remove();
    this.owner?.setAttribute('aria-expanded', 'false');
  }

  destroy(): void {
    this.hide();
  }
}
