import { toDate } from '../../utils/value';
import { el } from '../../ui/elements';
import { checkboxInput } from '../../ui/checkboxControl';
import type { CheckboxControl, CheckboxParams } from '../../types';

/** One distinct value of the column, as the filter popup lists it. */
export interface DateTreeEntry {
  key: string;
  value: unknown;
  label: string;
  count: number;
}

/** A year, a month or a day of the tree; or, at the top, a value that is not a date. */
export interface DateTreeNode {
  /** `2024`, `2024-3`, `2024-3-5`, or `=<key>` for a value that is not a date. */
  id: string;
  /** 1 for years, 2 for months, 3 for days. */
  level: number;
  label: string;
  /** Rows below the node. */
  count: number;
  /** The keys of the values below the node (a day may hold several times). */
  keys: string[];
  /** What the search box matches, lower case. */
  text: string;
  children: DateTreeNode[];
  parent: DateTreeNode | null;
}

/** An Intl formatter, or null when the locale is not one Intl knows. */
function formatter(
  locale: string | undefined,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  try {
    return new Intl.DateTimeFormat(locale, options);
  } catch {
    return new Intl.DateTimeFormat(undefined, options);
  }
}

/**
 * The values of a date column as years → months → days, in date order. Values that are not
 * dates (blanks, text) follow the years as nodes of their own, in the order given.
 */
export function buildDateTree(entries: DateTreeEntry[], locale?: string): DateTreeNode[] {
  const yearFmt = formatter(locale, { year: 'numeric' });
  const monthFmt = formatter(locale, { month: 'long' });
  const dayFmt = formatter(locale, { day: 'numeric' });
  const years = new Map<number, DateTreeNode>();
  const rest: DateTreeNode[] = [];
  const node = (
    id: string,
    level: number,
    label: string,
    text: string,
    parent: DateTreeNode | null,
  ): DateTreeNode => ({ id, level, label, count: 0, keys: [], text, children: [], parent });
  for (const e of entries) {
    const d = toDate(e.value);
    if (!d) {
      const n = node(`=${e.key}`, 1, e.label, e.label.toLowerCase(), null);
      n.count = e.count;
      n.keys.push(e.key);
      rest.push(n);
      continue;
    }
    const y = d.getFullYear();
    const m = d.getMonth();
    const day = d.getDate();
    let year = years.get(y);
    if (!year) {
      const label = yearFmt.format(d);
      year = node(String(y), 1, label, `${y} ${label}`.toLowerCase(), null);
      years.set(y, year);
    }
    const monthId = `${y}-${m + 1}`;
    let month = year.children.find((c) => c.id === monthId);
    if (!month) {
      const label = monthFmt.format(d);
      month = node(monthId, 2, label, label.toLowerCase(), year);
      year.children.push(month);
    }
    const dayId = `${monthId}-${day}`;
    let leaf = month.children.find((c) => c.id === dayId);
    if (!leaf) {
      leaf = node(dayId, 3, dayFmt.format(d), '', month);
      month.children.push(leaf);
    }
    // a day matches the search by the column's own text of its values
    leaf.text += `${e.label.toLowerCase()}\n`;
    for (const n of [leaf, month, year]) {
      n.count += e.count;
      n.keys.push(e.key);
    }
  }
  const tail = (id: string) => +id.slice(id.lastIndexOf('-') + 1);
  const out = [...years.values()].sort((a, b) => +a.id - +b.id);
  for (const year of out) {
    year.children.sort((a, b) => tail(a.id) - tail(b.id));
    for (const month of year.children) month.children.sort((a, b) => tail(a.id) - tail(b.id));
  }
  return [...out, ...rest];
}

/**
 * The nodes the search keeps: those that match, everything under a match, and the branches
 * leading to a match. Null when there is no search (everything is kept).
 */
export function keptNodes(roots: DateTreeNode[], query: string): Set<DateTreeNode> | null {
  if (!query) return null;
  const kept = new Set<DateTreeNode>();
  const all = (n: DateTreeNode) => {
    kept.add(n);
    n.children.forEach(all);
  };
  const visit = (n: DateTreeNode): boolean => {
    if (n.text.includes(query)) {
      all(n);
      return true;
    }
    let any = false;
    for (const c of n.children) if (visit(c)) any = true;
    if (any) kept.add(n);
    return any;
  };
  roots.forEach(visit);
  return kept;
}

/** Hooks of the tree into its filter popup. */
export interface DateTreeHost {
  /** The ticked value keys, shared with the popup's (Select all) and its OK. */
  checked: Set<string>;
  /** Called after a tick changes `checked`. */
  changed: () => void;
  /** Makes the drawn check boxes (`components.checkbox`); the browser's when not given. */
  checkbox?: (params: CheckboxParams) => CheckboxControl;
}

/**
 * A date column's value list as a WAI-ARIA tree: years → months → days with tri-state check
 * marks. One tab stop (roving tabindex); ↑ / ↓ move, → opens a branch or goes into it, ←
 * closes it or goes to its parent (mirrored right to left), Home / End, Space ticks.
 */
export class DateTreeList {
  readonly roots: DateTreeNode[];
  private expanded = new Set<string>();
  /** The branches open before a search: the search opens every kept branch. */
  private beforeSearch: Set<string> | null = null;
  private kept: Set<DateTreeNode> | null = null;
  /** Value keys below each node that the search shows. */
  private shownKeys = new Map<DateTreeNode, string[]>();
  private byId = new Map<string, DateTreeNode>();
  /** The node that holds the tab stop. */
  private active: string | null = null;
  private query = '';
  /** Rows of each value key. */
  private counts = new Map<string, number>();
  /** The drawn check box of each item shown. */
  private boxes = new Map<HTMLElement, CheckboxControl>();

  constructor(
    private readonly list: HTMLElement,
    entries: DateTreeEntry[],
    locale: string | undefined,
    private readonly host: DateTreeHost,
    private readonly limit: number,
    /** Right to left: → and ← swap, as the tree is drawn mirrored. */
    private readonly rtl = false,
  ) {
    this.roots = buildDateTree(entries, locale);
    for (const e of entries) this.counts.set(e.key, e.count);
    const index = (n: DateTreeNode) => {
      this.byId.set(n.id, n);
      n.children.forEach(index);
    };
    this.roots.forEach(index);
    // one year opens by itself: there is nothing else to pick from
    const years = this.roots.filter((n) => n.children.length);
    if (years.length === 1) this.expanded.add(years[0].id);
    list.setAttribute('role', 'tree');
    list.classList.add('gn-fm-tree');
    list.addEventListener('keydown', (e) => this.onKey(e));
    list.addEventListener('click', (e) => this.onClick(e));
    // a click keeps the focus on the item, not on the check box drawn in it
    list.addEventListener('mousedown', (e) => {
      if ((e.target as HTMLElement).closest('.gn-fm-twisty, .gn-fm-check')) e.preventDefault();
    });
  }

  /**
   * Filters by the search text (lower case) and draws the rows. Returns the value keys
   * shown, which (Select all) acts on, and how many rows that is.
   */
  paint(query: string): { keys: string[]; rows: number } {
    if (query !== this.query) {
      if (query && !this.query) this.beforeSearch = new Set(this.expanded);
      if (!query && this.beforeSearch) {
        this.expanded = this.beforeSearch;
        this.beforeSearch = null;
      }
      this.query = query;
      this.kept = keptNodes(this.roots, query);
      if (this.kept) {
        this.expanded = new Set([...this.kept].filter((n) => n.children.length).map((n) => n.id));
      }
    }
    this.shownKeys.clear();
    const collect = (n: DateTreeNode): string[] => {
      const keys = n.children.length
        ? n.children.filter((c) => this.isKept(c)).flatMap(collect)
        : n.keys;
      this.shownKeys.set(n, keys);
      return keys;
    };
    const keys = this.roots.filter((n) => this.isKept(n)).flatMap(collect);
    return { keys, rows: this.draw() };
  }

  /** Redraws the check marks after the ticked keys changed outside (Select all). */
  refresh(): void {
    for (const item of this.items()) this.paintCheck(item, this.byId.get(item.dataset.node!)!);
  }

  private isKept(n: DateTreeNode): boolean {
    return !this.kept || this.kept.has(n);
  }

  /** The rows in view: kept nodes whose parents are open. */
  private visible(): DateTreeNode[] {
    const out: DateTreeNode[] = [];
    const walk = (nodes: DateTreeNode[]) => {
      for (const n of nodes) {
        if (!this.isKept(n)) continue;
        out.push(n);
        if (n.children.length && this.expanded.has(n.id)) walk(n.children);
      }
    };
    walk(this.roots);
    return out;
  }

  /** Draws the rows; returns how many there are before the limit. */
  private draw(): number {
    const rows = this.visible();
    const focused = this.list.contains(document.activeElement);
    this.list.replaceChildren();
    for (const box of this.boxes.values()) box.destroy?.();
    this.boxes.clear();
    if (!rows.some((n) => n.id === this.active)) this.active = rows[0]?.id ?? null;
    for (const n of rows.slice(0, this.limit)) {
      const siblings = (n.parent ? n.parent.children : this.roots).filter((c) => this.isKept(c));
      const item = el('div', 'gn-fm-item gn-fm-tree-item', this.list);
      item.setAttribute('role', 'treeitem');
      item.dataset.node = n.id;
      item.setAttribute('aria-level', String(n.level));
      item.setAttribute('aria-setsize', String(siblings.length));
      item.setAttribute('aria-posinset', String(siblings.indexOf(n) + 1));
      item.style.setProperty('--gn-fm-level', String(n.level - 1));
      item.tabIndex = n.id === this.active ? 0 : -1;
      const twisty = el('span', 'gn-fm-twisty', item);
      twisty.setAttribute('aria-hidden', 'true');
      if (n.children.length) {
        const open = this.expanded.has(n.id);
        item.setAttribute('aria-expanded', String(open));
        twisty.classList.add(open ? 'gn-open' : 'gn-closed');
      }
      // drawn only: the item is the control and carries aria-checked
      const box = (this.host.checkbox ?? checkboxInput)({
        checked: false,
        className: 'gn-fm-check',
        decorative: true,
        onChange: () => {},
      });
      item.appendChild(box.el);
      this.boxes.set(item, box);
      el('span', 'gn-fm-label', item).textContent = n.label;
      // while searching, the rows of the values shown
      const count = this.kept
        ? (this.shownKeys.get(n) ?? []).reduce((sum, k) => sum + (this.counts.get(k) ?? 0), 0)
        : n.count;
      el('span', 'gn-fm-count', item).textContent = count ? String(count) : '';
      this.paintCheck(item, n);
    }
    if (focused) this.focusActive();
    return rows.length;
  }

  private paintCheck(item: HTMLElement, n: DateTreeNode): void {
    const keys = this.shownKeys.get(n) ?? n.keys;
    const on = keys.filter((k) => this.host.checked.has(k)).length;
    const state = on === 0 ? 'false' : on === keys.length ? 'true' : 'mixed';
    item.setAttribute('aria-checked', state);
    const box = this.boxes.get(item);
    if (!box) return;
    box.checked = state === 'true';
    box.indeterminate = state === 'mixed';
  }

  private items(): HTMLElement[] {
    return [...this.list.querySelectorAll<HTMLElement>('.gn-fm-tree-item')];
  }

  private itemOf(id: string | null): HTMLElement | null {
    return this.items().find((i) => i.dataset.node === id) ?? null;
  }

  private focusActive(): void {
    this.itemOf(this.active)?.focus({ preventScroll: false });
  }

  /** Moves the tab stop (and the focus) to a node's row. */
  private moveTo(id: string | undefined): void {
    if (!id) return;
    for (const i of this.items()) i.tabIndex = i.dataset.node === id ? 0 : -1;
    this.active = id;
    this.focusActive();
  }

  /** Ticks every shown value below a node, or unticks them when all are ticked. */
  private toggle(n: DateTreeNode): void {
    const keys = this.shownKeys.get(n) ?? n.keys;
    const all = keys.every((k) => this.host.checked.has(k));
    for (const k of keys) {
      if (all) this.host.checked.delete(k);
      else this.host.checked.add(k);
    }
    this.refresh();
    this.host.changed();
  }

  private setOpen(n: DateTreeNode, open: boolean): void {
    if (open) this.expanded.add(n.id);
    else this.expanded.delete(n.id);
    this.active = n.id;
    this.draw();
  }

  private onClick(e: MouseEvent): void {
    const item = (e.target as HTMLElement).closest<HTMLElement>('.gn-fm-tree-item');
    const n = item && this.byId.get(item.dataset.node!);
    if (!item || !n) return;
    // the check box is drawn only: the item does the ticking
    e.preventDefault();
    this.active = n.id;
    if ((e.target as HTMLElement).closest('.gn-fm-twisty') && n.children.length) {
      this.setOpen(n, !this.expanded.has(n.id));
      this.focusActive();
      return;
    }
    this.toggle(n);
    this.moveTo(n.id);
  }

  private onKey(e: KeyboardEvent): void {
    const item = (e.target as HTMLElement).closest<HTMLElement>('.gn-fm-tree-item');
    const n = item && this.byId.get(item.dataset.node!);
    if (!item || !n) return;
    const ids = this.items().map((i) => i.dataset.node!);
    const at = ids.indexOf(n.id);
    const open = this.expanded.has(n.id);
    let handled = true;
    const flip: Record<string, string> = { ArrowLeft: 'ArrowRight', ArrowRight: 'ArrowLeft' };
    const key = this.rtl ? (flip[e.key] ?? e.key) : e.key;
    switch (key) {
      case 'ArrowDown':
        this.moveTo(ids[at + 1]);
        break;
      case 'ArrowUp':
        this.moveTo(ids[at - 1]);
        break;
      case 'Home':
        this.moveTo(ids[0]);
        break;
      case 'End':
        this.moveTo(ids[ids.length - 1]);
        break;
      case 'ArrowRight':
        if (!n.children.length) break;
        if (!open) {
          this.setOpen(n, true);
          this.focusActive();
        } else this.moveTo(n.children.find((c) => this.isKept(c))?.id);
        break;
      case 'ArrowLeft':
        if (n.children.length && open) {
          this.setOpen(n, false);
          this.focusActive();
        } else this.moveTo(n.parent?.id);
        break;
      case ' ':
        this.toggle(n);
        break;
      default:
        handled = false;
    }
    if (handled) e.preventDefault();
  }
}
