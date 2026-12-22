import type { CellEditor, CellParams, EditorFactory, EditorParams, RowData } from '../types';
import { textOf } from '../ui/texts';
import { placeFixed } from '../ui/elements';
import { isSame } from '../utils/value';

/** One node of a tree select. */
export interface TreeOption {
  /** The value stored in the cell when the node is picked. */
  value: unknown;
  /** The text shown for the node. */
  label: string;
  /** The nodes under it. */
  children?: TreeOption[];
  /** Shown but cannot be picked or (un)checked. */
  disabled?: boolean;
  /** False: a heading only. In single mode it cannot be picked; in multiple mode its box
   * checks its children but its own value is not stored. */
  selectable?: boolean;
}

/** Options of `treeSelectEditor`, `treeSelectRenderer` and `treeFormatter`. */
export interface TreeSelectOptions<T = RowData> {
  /** The nodes, or the row's nodes. */
  tree: TreeOption[] | ((row: T) => TreeOption[]);
  /** Check boxes; the value is an array. */
  multiple?: boolean;
  /** Only nodes without children are picked (stored, in multiple mode). */
  leafOnly?: boolean;
  /**
   * A search box over the tree.
   * @defaultValue true
   */
  search?: boolean;
  /** Show the whole path ("Asia / Vietnam / Hanoi") instead of the label. */
  showPath?: boolean;
  /**
   * Between the parts of a path.
   * @defaultValue ' / '
   */
  separator?: string;
}

/** Options of `treeLabel`. */
export interface TreeLabelOptions {
  /** Gives the whole path ("Asia / Vietnam / Hanoi") instead of the node's label. */
  showPath?: boolean;
  /**
   * Between the parts of a path.
   * @defaultValue ' / '
   */
  separator?: string;
}

const isLeaf = (n: TreeOption) => !n.children?.length;
const canPick = (n: TreeOption, leafOnly?: boolean) =>
  !n.disabled && n.selectable !== false && (!leafOnly || isLeaf(n));

/** The nodes from the top down to the one holding `value`; empty when none does. */
export function treePath(tree: TreeOption[], value: unknown): TreeOption[] {
  for (const n of tree) {
    if (isSame(n.value, value) && !(value == null || value === '')) return [n];
    if (n.children?.length) {
      const below = treePath(n.children, value);
      if (below.length) return [n, ...below];
    }
  }
  return [];
}

/**
 * The text of a value: the node's label, or with `showPath` its path. An array (multiple
 * mode) gives its texts joined by ", ". A value the tree does not hold shows as itself.
 */
export function treeLabel(tree: TreeOption[], value: unknown, opts: TreeLabelOptions = {}): string {
  if (Array.isArray(value)) return value.map((v) => treeLabel(tree, v, opts)).join(', ');
  if (value == null || value === '') return '';
  const path = treePath(tree, value);
  if (!path.length) return String(value);
  return opts.showPath
    ? path.map((n) => n.label).join(opts.separator ?? ' / ')
    : path[path.length - 1].label;
}

const treeOf = <T>(o: TreeSelectOptions<T>, row: T): TreeOption[] =>
  (typeof o.tree === 'function' ? o.tree(row) : o.tree) ?? [];

/** The column's `treeSelect` options under the ones given (the given win). */
function resolve<T>(p: CellParams<T>, own?: Partial<TreeSelectOptions<T>>): TreeSelectOptions<T> {
  const fromDef = (p.column.def as { treeSelect?: Partial<TreeSelectOptions<T>> }).treeSelect;
  return { tree: [], ...fromDef, ...own } as TreeSelectOptions<T>;
}

/** A cell renderer showing a tree value's label or path (as text, never parsed). */
export function treeSelectRenderer<T extends RowData = RowData>(
  options?: Partial<TreeSelectOptions<T>>,
): (params: CellParams<T>) => string {
  return (params) => {
    const o = resolve(params, options);
    return treeLabel(treeOf(o, params.row), params.value, o);
  };
}

/** A column `formatter` with the same text, for export, the clipboard and the filters. */
export function treeFormatter<T = RowData>(
  options?: Partial<TreeSelectOptions<T>>,
): (value: unknown, params: CellParams<T>) => string {
  return (value, params) => {
    const o = resolve(params, options);
    return treeLabel(treeOf(o, params.row), value, o);
  };
}

/** A node as it shows: under the open nodes, or under the search. */
interface Line {
  node: TreeOption;
  level: number;
  parent: Line | null;
  setSize: number;
  posInSet: number;
}

type Check = 'on' | 'off' | 'mixed';

let treeSeq = 0;

/**
 * A tree on a layer of the grid root, like `PopupList`: in the container only while it shows,
 * a press outside closes it, a press on a line keeps the focus in the control.
 */
class TreePopup {
  readonly el: HTMLDivElement;
  readonly id = `gn-tree-${++treeSeq}`;

  constructor(
    private readonly container: HTMLElement,
    private readonly owner: HTMLElement,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'gn-list gn-tree-list';
    this.el.id = this.id;
    this.el.setAttribute('role', 'tree');
    this.el.hidden = true;
    // a press anywhere in the tree keeps the focus in the box
    this.el.addEventListener('mousedown', (e) => e.preventDefault());
    owner.setAttribute('aria-controls', this.id);
  }

  get open(): boolean {
    return this.el.isConnected && !this.el.hidden;
  }

  show(anchor: HTMLElement): void {
    this.el.hidden = false;
    this.owner.setAttribute('aria-expanded', 'true');
    if (!this.el.isConnected) {
      this.container.appendChild(this.el);
      document.addEventListener('mousedown', this.away, true);
      document.addEventListener('scroll', this.scrolled, true);
      window.addEventListener('resize', this.closeNow);
    }
    const r = anchor.getBoundingClientRect();
    this.el.style.minWidth = `${Math.max(r.width, 220)}px`;
    const h = this.el.getBoundingClientRect().height;
    const below = window.innerHeight - r.bottom;
    const above = below < Math.min(h, 260) + 4 && r.top > below;
    placeFixed(this.el, r.left, above ? r.top - 2 - h : r.bottom + 2);
  }

  /** A scroll that moves the box (the grid, the page) closes it, as with `PopupList`. */
  private readonly scrolled = (e: Event): void => {
    const t = e.target;
    const o = this.owner;
    if (t === document || (t instanceof Node && t.contains(o) && !o.contains(t))) this.hide();
  };

  private readonly closeNow = (): void => this.hide();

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

  hide(): void {
    document.removeEventListener('mousedown', this.away, true);
    document.removeEventListener('scroll', this.scrolled, true);
    window.removeEventListener('resize', this.closeNow);
    this.el.hidden = true;
    this.el.remove();
    this.owner.setAttribute('aria-expanded', 'false');
  }
}

/** The label with the searched text marked. */
function labelNode(label: string, q: string): HTMLElement {
  const span = document.createElement('span');
  span.className = 'gn-tree-label';
  const at = q ? label.toLowerCase().indexOf(q) : -1;
  if (at < 0) {
    span.textContent = label || '\u00a0';
    return span;
  }
  const mark = document.createElement('mark');
  mark.className = 'gn-tree-match';
  mark.textContent = label.slice(at, at + q.length);
  span.append(label.slice(0, at), mark, label.slice(at + q.length));
  return span;
}

/**
 * An editor that picks from a tree (`TreeOption`): a box with the chosen label or path over
 * a tree that drops down. Arrows move, Right / Left (mirrored in RTL) open and close a branch,
 * Home / End jump, typing in the search box filters and opens the branches that match.
 * Single mode: Enter or a click picks and saves. Multiple mode: check boxes (a parent shows
 * whether all, some or none of its children are checked), Space toggles, Enter saves.
 * The options given win over the column's `treeSelect` options.
 */
export function treeSelectEditor<T extends RowData = RowData>(
  options?: Partial<TreeSelectOptions<T>>,
): EditorFactory<T> {
  return (p: EditorParams<T>): CellEditor => {
    const o = resolve(p, options);
    const tree = treeOf(o, p.row);
    const multiple = !!o.multiple;
    const searchable = o.search !== false;
    const container = p.api.elements?.root ?? document.body;
    const rtl = () => !!container.closest('.gn-rtl, [dir="rtl"]');

    // ------------------------------------------------------------ state
    let chosen: unknown = multiple ? undefined : p.value;
    /** Multiple mode: the checked leaves (a branch's state comes from its children). */
    const checked = new Set<TreeOption>();
    const expanded = new Set<TreeOption>();
    let q = '';
    let lines: Line[] = [];
    let active = -1;
    /** The last key moved in the tree (so Space toggles even with text in the box). */
    let navigated = false;

    const walk = (nodes: TreeOption[], fn: (n: TreeOption) => void) =>
      nodes.forEach((n) => {
        fn(n);
        if (n.children) walk(n.children, fn);
      });
    const checkOf = (n: TreeOption): Check => {
      if (isLeaf(n)) return checked.has(n) ? 'on' : 'off';
      const states = n.children!.map(checkOf);
      if (states.every((s) => s === 'on')) return 'on';
      return states.every((s) => s === 'off') ? 'off' : 'mixed';
    };
    const setTree = (n: TreeOption, on: boolean) =>
      walk([n], (m) => {
        // a disabled node keeps what it has
        if (!isLeaf(m) || m.disabled) return;
        if (on) checked.add(m);
        else checked.delete(m);
      });
    /** The checked values: the leaves with `leafOnly`, else the topmost fully checked nodes
     * (a branch stands for all under it). */
    const values = (): unknown[] => {
      const out: unknown[] = [];
      const visit = (nodes: TreeOption[]) =>
        nodes.forEach((n) => {
          const state = checkOf(n);
          if (state === 'off') return;
          if (state === 'on' && n.selectable !== false && (!o.leafOnly || isLeaf(n)))
            out.push(n.value);
          else if (n.children) visit(n.children);
        });
      visit(tree);
      return out;
    };

    const initial = multiple
      ? Array.isArray(p.value)
        ? p.value
        : p.value == null
          ? []
          : [p.value]
      : [p.value];
    for (const v of initial) {
      const path = treePath(tree, v);
      if (!path.length) continue;
      if (multiple) {
        // a stored branch stands for all of it
        const n = path[path.length - 1];
        walk([n], (m) => isLeaf(m) && checked.add(m));
      }
      // the current value's branch opens
      path.slice(0, -1).forEach((n) => expanded.add(n));
    }

    // ------------------------------------------------------------ elements
    const wrap = document.createElement('div');
    wrap.className = `gn-editor gn-editor-treeselect${multiple ? ' gn-treeselect-multiple' : ''}`;
    let focusEl: HTMLElement;
    let box: HTMLInputElement | null = null;
    const text = document.createElement('span');
    text.className = 'gn-treeselect-text';
    if (searchable) {
      box = document.createElement('input');
      box.className = 'gn-treeselect-input';
      box.setAttribute('aria-autocomplete', 'list');
      box.setAttribute('aria-label', textOf(p.api, 'treeSelectSearch', 'Search'));
      focusEl = box;
      wrap.appendChild(box);
    } else {
      wrap.tabIndex = 0;
      focusEl = wrap;
      wrap.appendChild(text);
    }
    focusEl.setAttribute('role', 'combobox');
    focusEl.setAttribute('aria-haspopup', 'tree');
    focusEl.setAttribute('aria-expanded', 'false');
    const popup = new TreePopup(container, focusEl);
    if (multiple) popup.el.setAttribute('aria-multiselectable', 'true');

    const label = () => (multiple ? treeLabel(tree, values(), o) : treeLabel(tree, chosen, o));
    const drawBox = () => {
      const l = label();
      text.textContent = l;
      if (box) box.placeholder = l;
    };

    // ------------------------------------------------------------ lines
    const matches = (n: TreeOption): boolean => n.label.toLowerCase().includes(q);
    const hasMatch = (n: TreeOption): boolean => matches(n) || !!n.children?.some(hasMatch);
    const build = () => {
      const out: Line[] = [];
      const add = (nodes: TreeOption[], level: number, parent: Line | null, under: boolean) => {
        // with a search: what matches, the branches leading to it, and what is under a match
        const shown = q && !under ? nodes.filter(hasMatch) : nodes;
        shown.forEach((node, i) => {
          const line: Line = { node, level, parent, setSize: shown.length, posInSet: i + 1 };
          out.push(line);
          if (!isLeaf(node) && expanded.has(node))
            add(node.children!, level + 1, line, under || (!!q && matches(node)));
        });
      };
      add(tree, 1, null, false);
      lines = out;
    };

    const lineId = (i: number) => `${popup.id}-${i}`;
    const draw = () => {
      build();
      active = Math.min(active, lines.length - 1);
      if (!lines.length) {
        const empty = document.createElement('div');
        empty.className = 'gn-tree-empty';
        empty.textContent = textOf(p.api, 'treeSelectEmpty', 'No matches');
        popup.el.replaceChildren(empty);
      } else popup.el.replaceChildren(...lines.map(lineEl));
      setActive(active);
    };

    const lineEl = (line: Line, i: number): HTMLElement => {
      const { node } = line;
      const el = document.createElement('div');
      el.className = 'gn-list-option gn-tree-item';
      el.id = lineId(i);
      el.setAttribute('role', 'treeitem');
      el.setAttribute('aria-level', String(line.level));
      el.setAttribute('aria-setsize', String(line.setSize));
      el.setAttribute('aria-posinset', String(line.posInSet));
      el.style.setProperty('--gn-tree-level', String(line.level - 1));
      if (node.disabled) {
        el.setAttribute('aria-disabled', 'true');
        el.classList.add('gn-disabled');
      }
      const toggle = document.createElement('span');
      toggle.className = 'gn-tree-toggle';
      if (isLeaf(node)) toggle.classList.add('gn-tree-leaf');
      else {
        const open = expanded.has(node);
        el.setAttribute('aria-expanded', String(open));
        toggle.classList.toggle('gn-open', open);
        toggle.addEventListener('click', (e) => {
          e.stopPropagation();
          active = i;
          flip(node);
        });
      }
      el.appendChild(toggle);
      if (multiple) {
        const state = checkOf(node);
        el.setAttribute('aria-checked', state === 'mixed' ? 'mixed' : String(state === 'on'));
        const box = document.createElement('span');
        box.className = 'gn-tree-check';
        if (state !== 'off') box.classList.add(state === 'on' ? 'gn-on' : 'gn-mixed');
        el.appendChild(box);
      } else {
        const on = treePath(tree, chosen).at(-1) === node;
        el.setAttribute('aria-selected', String(on));
        el.classList.toggle('gn-current', on);
        if (!canPick(node, o.leafOnly)) el.classList.add('gn-tree-heading');
      }
      el.appendChild(labelNode(node.label, q));
      el.addEventListener('click', () => {
        active = i;
        if (multiple) toggleCheck(node);
        else if (canPick(node, o.leafOnly)) {
          chosen = node.value;
          p.commit();
        } else if (!isLeaf(node)) flip(node);
      });
      return el;
    };

    const setActive = (i: number) => {
      active = Math.max(-1, Math.min(lines.length - 1, i));
      popup.el.querySelectorAll<HTMLElement>('.gn-tree-item').forEach((el, j) => {
        el.classList.toggle('gn-active', j === active);
        if (j === active) el.scrollIntoView?.({ block: 'nearest' });
      });
      if (active >= 0) focusEl.setAttribute('aria-activedescendant', lineId(active));
      else focusEl.removeAttribute('aria-activedescendant');
    };

    const flip = (n: TreeOption, open = !expanded.has(n)) => {
      if (open) expanded.add(n);
      else expanded.delete(n);
      draw();
    };
    const toggleCheck = (n: TreeOption) => {
      if (n.disabled || (isLeaf(n) && n.selectable === false)) return;
      setTree(n, checkOf(n) !== 'on');
      drawBox();
      draw();
    };

    const search = () => {
      q = (box?.value ?? '').trim().toLowerCase();
      navigated = false;
      if (q) {
        // open every branch on the way to a match
        const visit = (nodes: TreeOption[]): boolean => {
          let found = false;
          for (const n of nodes) {
            const below = !!n.children?.length && visit(n.children);
            if (below) expanded.add(n);
            found = found || below || matches(n);
          }
          return found;
        };
        visit(tree);
      }
      build();
      // the first match is active
      draw();
      setActive(q ? lines.findIndex((l) => matches(l.node)) : currentIndex());
    };

    const currentIndex = () => {
      if (multiple) return lines.findIndex((l) => checkOf(l.node) === 'on');
      const node = treePath(tree, chosen).at(-1);
      return node ? lines.findIndex((l) => l.node === node) : -1;
    };

    const open = () => {
      draw();
      popup.show(wrap);
      setActive(active);
    };

    // ------------------------------------------------------------ keys
    focusEl.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      const { key } = e;
      const line = lines[active];
      const forward = rtl() ? 'ArrowLeft' : 'ArrowRight';
      const back = rtl() ? 'ArrowRight' : 'ArrowLeft';
      if (!popup.open && (key === 'ArrowDown' || key === 'ArrowUp' || key === 'F4')) open();
      else if (key === 'ArrowDown' || key === 'ArrowUp') {
        navigated = true;
        setActive(active + (key === 'ArrowDown' ? 1 : -1));
      } else if (key === 'Home' || key === 'End') {
        navigated = true;
        setActive(key === 'Home' ? 0 : lines.length - 1);
      } else if (key === forward && line && !isLeaf(line.node)) {
        navigated = true;
        if (!expanded.has(line.node)) flip(line.node, true);
        else setActive(active + 1);
      } else if (key === back && line) {
        navigated = true;
        if (!isLeaf(line.node) && expanded.has(line.node)) flip(line.node, false);
        else if (line.parent) setActive(lines.indexOf(line.parent));
      } else if (key === ' ' && multiple && line && (!box || !box.value || navigated)) {
        toggleCheck(line.node);
      } else if (key === 'Enter' && !multiple && line && popup.open) {
        if (canPick(line.node, o.leafOnly)) {
          chosen = line.node.value;
          return; // the grid saves it
        }
        if (isLeaf(line.node)) return;
        flip(line.node);
      } else if (
        key === 'Tab' &&
        !multiple &&
        line &&
        navigated &&
        canPick(line.node, o.leafOnly)
      ) {
        chosen = line.node.value;
        return;
      } else return;
      // the tree's own keys stay here
      e.preventDefault();
      e.stopPropagation();
    });
    box?.addEventListener('input', search);
    // full-row editing keeps the editor while the user is in other cells
    focusEl.addEventListener('blur', () => popup.hide());
    wrap.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      if (e.target !== box) e.preventDefault();
      focusEl.focus();
      if (!popup.open) open();
    });

    drawBox();
    return {
      el: wrap,
      focus() {
        focusEl.focus();
        if (box && p.initialKey !== undefined && p.initialKey.length === 1) {
          box.value = p.initialKey;
          search();
        } else {
          build();
          active = currentIndex();
        }
        open();
      },
      getValue() {
        if (!multiple) return chosen;
        const out = values();
        // unchanged: the same array, so nothing is written
        const before = p.value;
        return Array.isArray(before) &&
          out.length === before.length &&
          out.every((v, i) => isSame(v, before[i]))
          ? before
          : out;
      },
      destroy: () => popup.hide(),
    };
  };
}
