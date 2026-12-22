import type { GridCore } from '../core/GridCore';
import type { IconSpec, MenuEntry, MenuItem } from '../types';
import { el, placeFixed } from './elements';

/**
 * A small popup menu, used for the header menu and `grid.openMenu`.
 * Keyboard: arrows move, Enter / Space choose, Right opens a submenu, Left / Esc close.
 */
export class Menu<T> {
  /** Open levels: the root menu, then any open submenus. */
  private levels: HTMLElement[] = [];
  private offs: Array<() => void> = [];
  private returnFocus: HTMLElement | null = null;

  constructor(private readonly g: GridCore<T>) {}

  get isOpen(): boolean {
    return this.levels.length > 0;
  }

  /** Opens at viewport coordinates (e.g. a mouse event's clientX / clientY). */
  open(items: MenuItem[], x: number, y: number): void {
    this.close();
    if (!items.length) return;
    this.returnFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const menu = this.build(items, 0);
    this.place(menu, x, y);
    this.focusItem(menu, 0);

    // Scrolling does not close it: the content scrolls under the menu, which stays where it
    // was opened (it is fixed to the viewport). An outside press, resize or window blur does.
    const outside = (e: Event) => {
      if (!this.levels.some((m) => m.contains(e.target as Node))) this.close();
    };
    const close = () => this.close();
    document.addEventListener('mousedown', outside, true);
    window.addEventListener('resize', close);
    window.addEventListener('blur', close);
    this.offs.push(
      () => document.removeEventListener('mousedown', outside, true),
      () => window.removeEventListener('resize', close),
      () => window.removeEventListener('blur', close),
    );
  }

  close(): void {
    if (!this.levels.length) return;
    for (const m of this.levels) m.remove();
    this.levels = [];
    this.offs.forEach((off) => off());
    this.offs = [];
    const back = this.returnFocus;
    this.returnFocus = null;
    if (back?.isConnected) back.focus({ preventScroll: true });
  }

  private build(items: MenuItem[], level: number): HTMLElement {
    const menu = el('div', 'gn-menu', this.g.root);
    menu.setAttribute('role', 'menu');
    menu.tabIndex = -1;
    this.fill(menu, items, level);
    menu.addEventListener('keydown', (e) => this.onKey(e, menu, items, level));
    menu.addEventListener('contextmenu', (e) => e.preventDefault());
    this.levels[level] = menu;
    return menu;
  }

  /** Draws the items of a menu, in place of those it showed. */
  private fill(menu: HTMLElement, items: MenuItem[], level: number): void {
    menu.replaceChildren();
    menu.classList.remove('gn-menu-with-icons');
    const hasChecks = items.some((i) => i !== 'separator' && i.checked !== undefined);
    const hasIcons = items.some((i) => i !== 'separator' && i.icon);
    if (hasChecks || hasIcons) menu.classList.add('gn-menu-with-icons');

    for (const item of items) {
      if (item === 'separator') {
        el('div', 'gn-menu-separator', menu).setAttribute('role', 'separator');
        continue;
      }
      const row = el('div', 'gn-menu-item', menu);
      row.setAttribute('role', item.checked !== undefined ? 'menuitemcheckbox' : 'menuitem');
      row.tabIndex = -1;
      if (item.id) row.dataset.id = item.id;
      if (item.level) row.style.setProperty('--gn-menu-level', String(item.level));
      if (item.className) row.classList.add(...item.className.split(/\s+/).filter(Boolean));
      if (item.checked !== undefined) row.setAttribute('aria-checked', String(item.checked));
      if (item.disabled) {
        row.classList.add('gn-disabled');
        row.setAttribute('aria-disabled', 'true');
      }
      const icon = el('span', 'gn-menu-icon', row);
      if (item.checked === 'mixed') icon.classList.add('gn-menu-mixed');
      else if (item.checked) icon.classList.add('gn-menu-check');
      else if (item.icon) icon.appendChild(renderIcon(item.icon));
      el('span', 'gn-menu-label', row).textContent = item.label;
      if (item.hint) el('span', 'gn-menu-hint', row).textContent = item.hint;
      if (item.items?.length) {
        row.classList.add('gn-menu-parent');
        row.setAttribute('aria-haspopup', 'menu');
      }

      row.addEventListener('mouseenter', () => {
        this.closeAbove(level);
        row.focus({ preventScroll: true });
        if (item.items?.length && !item.disabled) this.openSub(row, item, level);
      });
      row.addEventListener('click', (e) => {
        e.stopPropagation();
        this.choose(row, item, level, items);
      });
    }
  }

  private choose(row: HTMLElement, item: MenuEntry, level: number, items: MenuItem[]): void {
    if (item.disabled) return;
    if (item.items?.length) {
      this.openSub(row, item, level);
      const sub = this.levels[level + 1];
      if (sub) this.focusItem(sub, 0);
      return;
    }
    if (item.keepOpen) return this.chooseAndStay(row, item, level, items);
    this.close();
    this.g.events.emit('menuItemClick', { item });
    item.action?.();
  }

  /**
   * Runs a `keepOpen` item's action and draws its menu again, scrolled where it was, with the
   * focus on the same item: the next one can be chosen at once.
   */
  private chooseAndStay(row: HTMLElement, item: MenuEntry, level: number, items: MenuItem[]): void {
    const menu = this.levels[level];
    const at = [...menu.querySelectorAll(':scope > .gn-menu-item')].indexOf(row);
    const scroll = menu.scrollTop;
    this.g.events.emit('menuItemClick', { item });
    item.action?.();
    // the action may have closed the menu (it opened a dialog)
    if (this.levels[level] !== menu) return;
    this.closeAbove(level);
    this.fill(menu, items, level);
    menu.scrollTop = scroll;
    const rows = menu.querySelectorAll<HTMLElement>(':scope > .gn-menu-item');
    rows[at]?.focus({ preventScroll: true });
  }

  private openSub(row: HTMLElement, item: MenuEntry, level: number): void {
    row.dataset.key ??= String(++menuKeys);
    if (this.levels[level + 1]?.dataset.parent === row.dataset.key) return; // already open
    this.closeAbove(level);
    const sub = this.build(item.items!, level + 1);
    sub.dataset.parent = row.dataset.key;
    const r = row.getBoundingClientRect();
    this.place(sub, r.right - 2, r.top - 4, r.left + 2);
  }

  /** Closes submenus deeper than `level`. */
  private closeAbove(level: number): void {
    for (const m of this.levels.splice(level + 1)) m.remove();
  }

  private onKey(e: KeyboardEvent, menu: HTMLElement, items: MenuItem[], level: number): void {
    e.stopPropagation();
    const rows = [...menu.querySelectorAll<HTMLElement>(':scope > .gn-menu-item')];
    const entries = items.filter((i): i is MenuEntry => i !== 'separator');
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const move = (step: number) => {
      for (let k = 1; k <= rows.length; k++) {
        const next = (at + step * k + rows.length * k) % rows.length;
        if (!entries[next].disabled) return this.focusItem(menu, next);
      }
    };
    switch (e.key) {
      case 'ArrowDown':
        move(1);
        break;
      case 'ArrowUp':
        move(-1);
        break;
      case 'Home':
        this.focusItem(menu, 0);
        break;
      case 'End':
        this.focusItem(menu, rows.length - 1);
        break;
      case 'Enter':
      case ' ':
        if (at >= 0) this.choose(rows[at], entries[at], level, items);
        break;
      case 'ArrowRight':
        if (at >= 0 && entries[at].items?.length) this.choose(rows[at], entries[at], level, items);
        break;
      case 'ArrowLeft':
      case 'Escape':
        if (level > 0) {
          this.closeAbove(level - 1);
          const parent = this.levels[level - 1];
          const key = menu.dataset.parent;
          parent.querySelector<HTMLElement>(`[data-key="${key}"]`)?.focus();
        } else if (e.key === 'Escape') this.close();
        break;
      case 'Tab':
        this.close();
        break;
      default:
        return;
    }
    e.preventDefault();
  }

  private focusItem(menu: HTMLElement, index: number): void {
    const rows = menu.querySelectorAll<HTMLElement>(':scope > .gn-menu-item');
    let i = index;
    while (i < rows.length && rows[i].classList.contains('gn-disabled')) i++;
    const row = rows[i] ?? rows[index];
    row?.focus({ preventScroll: true });
    // a menu taller than its room scrolls: the keyboard keeps the focused item in view
    row?.scrollIntoView?.({ block: 'nearest' });
  }

  /** Positions inside the viewport; `flipX` is where to go when there is no room on the right. */
  private place(menu: HTMLElement, x: number, y: number, flipX?: number): void {
    menu.style.left = '0px';
    menu.style.top = '0px';
    const { width, height } = menu.getBoundingClientRect();
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = document.documentElement.clientHeight || window.innerHeight;
    let left = x;
    if (left + width > vw - 4) left = flipX !== undefined ? flipX - width : vw - width - 4;
    const top = Math.min(y, vh - height - 4);
    placeFixed(menu, Math.max(4, left), Math.max(4, top));
  }
}

let menuKeys = 0;

/** Any icon spec as a node for a menu item. */
function renderIcon(spec: IconSpec): Node {
  if (typeof spec === 'function') return spec();
  if (typeof spec === 'string') {
    const wrap = document.createElement('span');
    wrap.className = 'gn-icon';
    wrap.innerHTML = spec;
    return wrap;
  }
  return spec.cloneNode(true);
}
