import type {
  GridComponents,
  SelectControl,
  SelectFactory,
  SelectItem,
  SelectParams,
} from '../types';
import { placeFixed } from './elements';
import { DEFAULT_LOCALE_TEXT } from '../core/locale';

let listSeq = 0;

/** One line of a `PopupList`. */
export interface ListEntry {
  label: string;
  /** Its key, on the line as `data-value`. */
  value?: string;
  /** The value the control holds now: drawn bold. */
  current?: boolean;
}

/**
 * A list that drops down under a control, on a layer of the grid root like the menus: the
 * cell does not clip it and the theme applies. The keyboard stays in the control, which moves
 * the active line (`aria-activedescendant`); a click picks. Used by the combo editor and the
 * grid's drop-downs.
 */
export class PopupList {
  readonly el: HTMLDivElement;
  readonly id: string;
  private count = 0;
  active = -1;
  /** Names a choice with an empty label for screen readers, which read nothing otherwise. */
  blankLabel = '';

  constructor(
    private readonly container: HTMLElement,
    private readonly owner: HTMLElement,
    private readonly onPick: (index: number) => void,
    className = '',
  ) {
    this.id = `gn-list-${++listSeq}`;
    this.el = document.createElement('div');
    this.el.className = `gn-list ${className}`.trim();
    this.el.id = this.id;
    this.el.setAttribute('role', 'listbox');
    this.el.hidden = true;
    owner.setAttribute('aria-controls', this.id);
  }

  /** Shown: in the container (it is put there only while it shows, so a control the grid
   * drops without `destroy` leaves nothing behind). */
  get open(): boolean {
    return this.el.isConnected && !this.el.hidden;
  }

  get size(): number {
    return this.count;
  }

  /** Fills the list; `active` is the line to mark (-1: none). */
  render(entries: ListEntry[], active: number, optionClass = ''): void {
    this.count = entries.length;
    this.el.replaceChildren(
      ...entries.map((entry, i) => {
        const item = document.createElement('div');
        item.className = `gn-list-option ${optionClass}`.trim();
        item.id = `${this.id}-${i}`;
        item.setAttribute('role', 'option');
        // an empty choice still takes a line
        item.textContent = entry.label || '\u00a0';
        if (!entry.label && this.blankLabel) item.setAttribute('aria-label', this.blankLabel);
        if (entry.current) item.classList.add('gn-current');
        if (entry.value !== undefined) item.dataset.value = entry.value;
        // keep the focus in the control
        item.addEventListener('mousedown', (e) => e.preventDefault());
        item.addEventListener('click', () => this.onPick(i));
        return item;
      }),
    );
    this.setActive(active);
  }

  setActive(i: number): void {
    this.active = Math.max(-1, Math.min(this.count - 1, i));
    this.el.querySelectorAll('.gn-list-option').forEach((item, j) => {
      item.classList.toggle('gn-active', j === this.active);
      item.setAttribute('aria-selected', String(j === this.active));
      if (j === this.active) (item as HTMLElement).scrollIntoView?.({ block: 'nearest' });
    });
    if (this.active >= 0)
      this.owner.setAttribute('aria-activedescendant', `${this.id}-${this.active}`);
    else this.owner.removeAttribute('aria-activedescendant');
  }

  /** Shows the list under `anchor` (over it when there is no room below). */
  show(anchor: HTMLElement): void {
    this.el.hidden = !this.count;
    this.owner.setAttribute('aria-expanded', String(!this.el.hidden));
    if (this.el.hidden) return this.el.remove();
    if (!this.el.isConnected) {
      this.container.appendChild(this.el);
      document.addEventListener('mousedown', this.away, true);
      // the list is fixed: when what is under it scrolls (the grid, the page), it would stay
      // behind, so it closes as a native select does
      document.addEventListener('scroll', this.scrolled, true);
      window.addEventListener('resize', this.closeNow);
    }
    const r = anchor.getBoundingClientRect();
    this.el.style.minWidth = `${r.width}px`;
    const below = window.innerHeight - r.bottom;
    const above = below < 200 && r.top > below;
    const h = this.el.getBoundingClientRect().height;
    placeFixed(this.el, r.left, above ? r.top - 2 - h : r.bottom + 2);
    // a long list: the active line in view
    this.setActive(this.active);
  }

  /** A press outside, or the control gone with what held it (a popup closed): closes. */
  private readonly away = (e: Event): void => {
    const target = e.target as Node | null;
    if (
      this.owner.isConnected &&
      target &&
      (this.el.contains(target) || this.owner.contains(target))
    )
      return;
    this.hide();
  };

  /**
   * A scroll that moves the control (the grid, the page) closes it, as a native select does;
   * one in the list or inside the control itself does not.
   */
  private readonly scrolled = (e: Event): void => {
    const t = e.target;
    const o = this.owner;
    if (t === document || (t instanceof Node && t.contains(o) && !o.contains(t))) this.hide();
  };

  private readonly closeNow = (): void => this.hide();

  hide(): void {
    document.removeEventListener('mousedown', this.away, true);
    document.removeEventListener('scroll', this.scrolled, true);
    window.removeEventListener('resize', this.closeNow);
    this.el.hidden = true;
    this.el.remove();
    this.owner.setAttribute('aria-expanded', 'false');
  }

  destroy(): void {
    this.hide();
  }
}

/** How long typed letters add up to one search ("ma" for March) in a drop-down. */
const TYPEAHEAD_MS = 600;

/**
 * The grid's own drop-down: a button that opens a `PopupList`. Keys as in a native select:
 * arrows, Home / End, Enter or Space, Alt+Down, typing the first letters; Escape closes.
 */
export const listSelect: SelectFactory = (p: SelectParams): SelectControl => {
  let items: SelectItem[] = p.options;
  let value = p.value;
  let disabled = false;
  const el = document.createElement('div');
  el.className = `gn-select ${p.className ?? ''}`.trim();
  el.tabIndex = 0;
  el.setAttribute('role', 'combobox');
  el.setAttribute('aria-haspopup', 'listbox');
  el.setAttribute('aria-expanded', 'false');
  if (p.label) el.setAttribute('aria-label', p.label);
  const text = document.createElement('span');
  text.className = 'gn-select-text';
  el.appendChild(text);

  const indexOf = (key: string) => items.findIndex((o) => o.value === key);
  const draw = () => {
    const i = indexOf(value);
    text.textContent = i >= 0 ? items[i].label : '';
    // the chosen key, for styles and tests
    el.dataset.value = value;
  };
  const choose = (i: number, tell: boolean) => {
    const item = items[i];
    if (!item) return;
    const changed = item.value !== value;
    value = item.value;
    draw();
    if (tell && (changed || p.editor)) p.onChange(value);
  };

  const list = new PopupList(p.container, el, (i) => {
    choose(i, true);
    if (!p.editor) list.hide();
  });
  list.blankLabel = p.blankLabel ?? '';
  const open = () => {
    list.render(
      items.map((o) => ({ label: o.label, value: o.value, current: o.value === value })),
      indexOf(value),
    );
    list.show(el);
  };
  const move = (to: number) => {
    const i = Math.max(0, Math.min(items.length - 1, to));
    list.setActive(i);
    // an editor holds what is marked: Enter and Tab are the grid's and save it
    if (p.editor) choose(i, false);
  };

  let typed = '';
  let typedAt = 0;
  /** Marks (or, closed, chooses) the next choice that starts with what was typed. */
  const typeahead = (key: string) => {
    const now = Date.now();
    typed = now - typedAt > TYPEAHEAD_MS ? key : typed + key;
    typedAt = now;
    const q = typed.toLowerCase();
    const from = list.open ? list.active : indexOf(value);
    // one letter again: the next match; more letters: the first match from here
    const start = typed.length === 1 ? from + 1 : Math.max(0, from);
    for (let k = 0; k < items.length; k++) {
      const i = (start + k) % items.length;
      if (!items[i].label.toLowerCase().startsWith(q)) continue;
      if (list.open) move(i);
      else choose(i, true);
      return;
    }
  };

  el.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || disabled) return;
    // the grid would take the click as one on the cell
    e.stopPropagation();
    e.preventDefault();
    el.focus();
    if (list.open && !p.editor) list.hide();
    else open();
  });
  el.addEventListener('blur', () => list.hide());
  el.addEventListener('keydown', (e) => {
    if (e.isComposing || disabled) return;
    const { key } = e;
    if (list.open) {
      if (key === 'ArrowDown' || key === 'ArrowUp')
        move(list.active + (key === 'ArrowDown' ? 1 : -1));
      else if (key === 'Home' || key === 'PageUp') move(key === 'Home' ? 0 : list.active - 10);
      else if (key === 'End' || key === 'PageDown')
        move(key === 'End' ? items.length - 1 : list.active + 10);
      else if (p.editor) {
        // Enter, Tab and Escape go on to the grid
        if (key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) typeahead(key);
        else return;
      } else if (key === 'Enter' || (key === ' ' && !typed)) {
        choose(list.active, true);
        list.hide();
      } else if (key === 'Escape') list.hide();
      else if (key === 'Tab') {
        list.hide();
        return;
      } else if (key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) typeahead(key);
      else return;
    } else if (p.editor && (key === 'ArrowDown' || key === 'ArrowUp' || key === ' ')) {
      // an editor whose list closed (the grid scrolled): the keys open it again
      open();
    } else if (p.editor && key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      open();
      typeahead(key);
    } else if (p.editor) {
      // Enter, Tab and Escape: the grid's
      return;
    } else if (
      key === 'Enter' ||
      key === ' ' ||
      key === 'F4' ||
      ((key === 'ArrowDown' || key === 'ArrowUp') && e.altKey)
    )
      open();
    else if (key === 'ArrowDown' || key === 'ArrowUp') {
      // closed: the arrows step through the choices, as in a native select
      const i = indexOf(value) + (key === 'ArrowDown' ? 1 : -1);
      if (i >= 0 && i < items.length) choose(i, true);
    } else if (key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) typeahead(key);
    else return;
    e.preventDefault();
    e.stopPropagation();
  });

  draw();
  return {
    el,
    get value() {
      return value;
    },
    set value(v: string) {
      value = v;
      draw();
    },
    get disabled() {
      return disabled;
    },
    set disabled(on: boolean) {
      disabled = on;
      el.tabIndex = on ? -1 : 0;
      el.setAttribute('aria-disabled', String(on));
      el.classList.toggle('gn-select-disabled', on);
      if (on) list.hide();
    },
    setOptions(options) {
      items = options;
      draw();
      if (list.open) open();
    },
    focus() {
      el.focus();
      if (p.editor && !disabled) open();
    },
    destroy: () => list.destroy(),
  };
};

/** The browser's `<select>` behind the same interface (`nativeControls`). */
export const nativeSelect: SelectFactory = (p: SelectParams): SelectControl => {
  const el = document.createElement('select');
  el.className = p.className ?? '';
  if (p.label) el.setAttribute('aria-label', p.label);
  const fill = (options: SelectItem[]) =>
    el.replaceChildren(...options.map((o) => new Option(o.label, o.value)));
  fill(p.options);
  el.value = p.value;
  el.addEventListener('change', () => p.onChange(el.value));
  return {
    el,
    get value() {
      return el.value;
    },
    set value(v: string) {
      el.value = v;
    },
    get disabled() {
      return el.disabled;
    },
    set disabled(on: boolean) {
      el.disabled = on;
    },
    setOptions: fill,
    focus() {
      el.focus();
      // an editor opens the list right away where the browser allows it
      if (p.editor) (el as HTMLSelectElement & { showPicker?: () => void }).showPicker?.();
    },
  };
};

/** The options that pick the drop-down. */
interface ControlOptions {
  components?: GridComponents;
  nativeControls?: boolean | 'touch';
  localeText?: { blank?: string };
}

const touchScreen = () =>
  typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

/** True when the options ask for the browser's own controls (`nativeControls`). */
export function useNative(opts: ControlOptions): boolean {
  return opts.nativeControls === true || (opts.nativeControls === 'touch' && touchScreen());
}

/** A drop-down as the grid's options ask: the app's own, the browser's, or the grid's. */
export function createSelect(opts: ControlOptions, p: SelectParams): SelectControl {
  // an empty choice needs a name for screen readers
  p = { blankLabel: opts.localeText?.blank ?? DEFAULT_LOCALE_TEXT.blank, ...p };
  const own = opts.components?.select;
  if (own) return own(p);
  return (useNative(opts) ? nativeSelect : listSelect)(p);
}
