import type { CheckboxControl, FindMatch, FindOptions, InputControl, RowNode } from '../../types';
import type { Column } from '../../model/ColumnModel';
import type { GridCore } from '../../core/GridCore';
import type { CellUpdate } from '../../services/EditService';
import { el } from '../../ui/elements';
import { runShortcut } from '../../interaction/keys';
import type { FeatureService } from '../../core/modules';

declare module '../../core/modules' {
  interface FeatureServices<T> {
    /** Find and replace (`openFind`, `find`). */
    find: FindBar<T>;
  }
}

interface Hit<T> {
  node: RowNode<T>;
  col: Column<T>;
}

/**
 * Find and replace (Ctrl+F / Ctrl+H): a bar over the grid's top right corner. Searches the
 * text of every displayed data cell (all pages, the rows of open groups), highlights the
 * matches and moves the focus between them.
 */
export class FindBar<T> implements FeatureService {
  private bar: HTMLElement | null = null;
  private input!: InputControl;
  private replaceInput!: InputControl;
  private replaceRow!: HTMLElement;
  private count!: HTMLElement;
  private caseBox!: CheckboxControl;
  private wholeBox!: CheckboxControl;

  query = '';
  options: FindOptions = {};
  hits: Hit<T>[] = [];
  /** Index in `hits` of the current match, or -1. */
  current = -1;
  /** Matching column ids by row, for painting. */
  private byNode = new Map<RowNode<T>, Set<string>>();
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly g: GridCore<T>) {
    // the rows or their text changed: search again
    const again = () => this.query && this.scheduleSearch(false);
    for (const name of [
      'cellValuesChanged',
      'filterChanged',
      'sortChanged',
      'groupByChanged',
      'rowToggled',
      'allRowsToggled',
      'rowsAdded',
      'rowsDeleted',
      'rowDataChanged',
      'rowsLoaded',
    ] as const)
      g.events.on(name, again);
  }

  get isOpen(): boolean {
    return !!this.bar;
  }

  get enabled(): boolean {
    return this.g.opts.findBar !== false;
  }

  /** Is this cell a match, and is it the current one? For painting. */
  matchOf(node: RowNode<T>, colId: string): 0 | 1 | 2 {
    if (!this.query) return 0;
    if (!this.byNode.get(node)?.has(colId)) return 0;
    const cur = this.hits[this.current];
    return cur && cur.node === node && cur.col.colId === colId ? 2 : 1;
  }

  open(replace = false, query?: string): void {
    const { g } = this;
    if (!this.bar) this.build();
    this.replaceRow.hidden = !(replace && this.canReplace());
    this.bar!.classList.toggle('gn-find-replacing', !this.replaceRow.hidden);
    if (query !== undefined) {
      this.input.value = query;
      this.search(query, this.options, true);
    } else if (!this.input.value) {
      // start from the text of the focused cell, as editors do
      const f = g.selection.focus;
      const node = f && g.display.rows[f.rowIndex];
      const col = f && g.columns.displayed[f.colIndex];
      if (node && col?.isData && !node.group && !node.loading && !g.selection.isMulti) {
        const text = g.view.textOf(col, node);
        if (text && text.length < 100) {
          this.input.value = text;
          this.search(text, this.options, false);
        }
      }
    }
    this.input.focus();
    this.input.select?.();
  }

  destroy(): void {
    this.close();
  }

  close(): void {
    if (!this.bar) return;
    if (this.timer) clearTimeout(this.timer);
    this.input.destroy?.();
    this.replaceInput.destroy?.();
    this.bar.remove();
    this.bar = null;
    this.query = '';
    this.hits = [];
    this.byNode.clear();
    this.current = -1;
    this.g.renderer.paint();
    if (!this.g.destroyed) this.g.grid.focus({ preventScroll: true });
  }

  private canReplace(): boolean {
    const { g } = this;
    return g.columns.displayed.some((c) => c.isData && (c.def.editable ?? g.opts.editable));
  }

  private build(): void {
    const { g } = this;
    const t = (k: Parameters<typeof g.text>[0]) => g.text(k);
    const bar = el('div', 'gn-find', g.root);
    bar.setAttribute('role', 'search');
    bar.setAttribute('aria-label', t('findLabel'));
    this.bar = bar;

    const row = el('div', 'gn-find-row', bar);
    this.input = g.inputControl({
      value: '',
      kind: 'search',
      className: 'gn-find-input',
      label: t('findPlaceholder'),
      placeholder: t('findPlaceholder'),
      onInput: () => this.scheduleSearch(true),
    });
    row.appendChild(this.input.el);
    this.count = el('span', 'gn-find-count', row);
    this.count.setAttribute('aria-live', 'polite');
    const btn = (
      cls: string,
      text: string,
      title: string,
      fn: () => void,
      parent: HTMLElement = row,
    ) => {
      const b = el('button', `gn-find-btn ${cls}`, parent) as HTMLButtonElement;
      b.type = 'button';
      b.textContent = text;
      b.title = title;
      b.setAttribute('aria-label', title);
      b.addEventListener('click', fn);
      return b;
    };
    btn('gn-find-prev', '↑', t('findPrev'), () => this.step(-1));
    btn('gn-find-next', '↓', t('findNext'), () => this.step(1));
    btn('gn-find-close', '×', t('findClose'), () => this.close());

    const opts = el('div', 'gn-find-row gn-find-options', bar);
    const check = (label: string) => {
      const wrap = el('label', 'gn-find-check', opts);
      const box = this.g.checkboxControl({
        checked: false,
        className: 'gn-find-check-box',
        onChange: () => {
          this.options = { matchCase: this.caseBox.checked, wholeCell: this.wholeBox.checked };
          this.search(this.input.value, this.options, true);
        },
      });
      wrap.appendChild(box.el);
      el('span', 'gn-find-check-label', wrap).textContent = label;
      return box;
    };
    this.caseBox = check(t('findMatchCase'));
    this.wholeBox = check(t('findWholeCell'));

    this.replaceRow = el('div', 'gn-find-row gn-find-replace', bar);
    this.replaceInput = g.inputControl({
      value: '',
      className: 'gn-find-input',
      label: t('findReplacePlaceholder'),
      placeholder: t('findReplacePlaceholder'),
      onInput: () => {},
    });
    this.replaceRow.appendChild(this.replaceInput.el);
    btn(
      'gn-find-replace-one',
      t('findReplace'),
      t('findReplace'),
      () => this.replaceCurrent(),
      this.replaceRow,
    );
    btn(
      'gn-find-replace-all',
      t('findReplaceAll'),
      t('findReplaceAll'),
      () => this.replaceAll(),
      this.replaceRow,
    );

    bar.addEventListener('keydown', (e) => {
      e.stopPropagation(); // typing here is not for the grid
      if (runShortcut(this.g, e, true)) return; // `registerShortcut(…, { inEditors: true })`
      if (e.key === 'Escape') {
        e.preventDefault();
        this.close();
      } else if (e.key === 'Enter' && this.replaceInput.el.contains(e.target as Node)) {
        e.preventDefault();
        if (e.ctrlKey || e.metaKey) this.replaceAll();
        else this.replaceCurrent();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (this.timer) this.search(this.input.value, this.options, true);
        this.step(e.shiftKey ? -1 : 1);
      } else if ((e.ctrlKey || e.metaKey) && (e.key === 'f' || e.key === 'h')) {
        e.preventDefault();
        this.open(e.key === 'h');
      }
    });
    bar.addEventListener('mousedown', (e) => e.stopPropagation());
    this.paintCount();
  }

  private scheduleSearch(go: boolean): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.search(this.bar ? this.input.value : this.query, this.options, go);
    }, 120);
  }

  /**
   * Finds the cells whose text matches. `go` moves the focus to the first match at or after
   * the focused cell. Returns the matches.
   */
  search(query: string, options: FindOptions = {}, go = true): FindMatch[] {
    const { g } = this;
    const prev = this.hits[this.current];
    this.query = query;
    this.options = options;
    this.hits = [];
    this.byNode.clear();
    this.current = -1;
    if (query) {
      const needle = options.matchCase ? query : query.toLowerCase();
      const cols = g.columns.displayed.filter((c) => c.isData);
      for (const node of g.pipeline.rows) {
        if (node.group || node.loading) continue;
        for (const col of cols) {
          let text = g.view.textOf(col, node);
          if (!options.matchCase) text = text.toLowerCase();
          if (options.wholeCell ? text !== needle : !text.includes(needle)) continue;
          this.hits.push({ node, col });
          let set = this.byNode.get(node);
          if (!set) this.byNode.set(node, (set = new Set()));
          set.add(col.colId);
        }
      }
    }
    if (this.hits.length) {
      if (prev)
        this.current = this.hits.findIndex((h) => h.node === prev.node && h.col === prev.col);
      if (go || this.current < 0) this.current = this.firstFromFocus();
      if (go) this.reveal();
    }
    this.paintCount();
    g.renderer.paint();
    return this.hits.map((h) => ({ rowId: h.node.id, colId: h.col.colId }));
  }

  /** The first match at or after the focused cell, in reading order. */
  private firstFromFocus(): number {
    const { g } = this;
    const f = g.selection.focus;
    if (!f) return 0;
    const offset = g.opts.pagination ? g.state.page * g.state.pageSize : 0;
    const row = f.rowIndex + offset;
    const order = new Map<RowNode<T>, number>();
    g.pipeline.rows.forEach((n, i) => order.set(n, i));
    const colOrder = (c: Column<T>) => g.columns.displayed.indexOf(c);
    const at = this.hits.findIndex((h) => {
      const r = order.get(h.node) ?? 0;
      return r > row || (r === row && colOrder(h.col) >= f.colIndex);
    });
    return at < 0 ? 0 : at;
  }

  /** Next (1) or previous (-1) match, wrapping around. */
  step(dir: 1 | -1): void {
    if (!this.hits.length) return;
    this.current = (this.current + dir + this.hits.length) % this.hits.length;
    this.reveal();
    this.paintCount();
    this.g.renderer.paint();
  }

  private reveal(): void {
    const { g } = this;
    const hit = this.hits[this.current];
    if (!hit) return;
    const row = g.view.reveal(hit.node);
    const col = g.columns.displayed.indexOf(hit.col);
    if (row < 0 || col < 0) return;
    g.select.setFocus({ rowIndex: row, colIndex: col }, false);
  }

  private paintCount(): void {
    if (!this.bar) return;
    const { g } = this;
    this.count.textContent = !this.query
      ? ''
      : this.hits.length
        ? g.text('findCount', { current: this.current + 1, total: this.hits.length })
        : g.text('findNone');
    this.bar.classList.toggle('gn-find-empty', !!this.query && !this.hits.length);
  }

  /** The cell value after replacing the search text in it. */
  private replaced(hit: Hit<T>, replacement: string): unknown {
    const { g } = this;
    const { node, col } = hit;
    const text = g.view.textOf(col, node);
    let next: string;
    if (this.options.wholeCell) next = replacement;
    else {
      const flags = this.options.matchCase ? 'g' : 'gi';
      const pattern = new RegExp(this.query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags);
      next = text.replace(pattern, () => replacement);
    }
    return col.type === 'text' && !col.def.formatter && !col.labelled
      ? next
      : col.parse(next, node.data);
  }

  /** Replaces the current match, then moves on to the next one. */
  replaceCurrent(replacement = this.replaceInput?.value ?? ''): boolean {
    const { g } = this;
    const hit = this.hits[this.current];
    if (!hit) return false;
    const row = g.pipeline.rows.indexOf(hit.node);
    if (!g.isEditable(hit.node, hit.col, row)) {
      if (g.protection.blocks(hit.node, hit.col, row))
        g.protection.refuse('replace', hit.node, hit.col);
      this.step(1);
      return false;
    }
    const value = this.replaced(hit, replacement);
    const at = this.current;
    g.edits.apply([{ node: hit.node, col: hit.col, value }], 'replace');
    this.search(this.query, this.options, false);
    if (this.hits.length) {
      this.current = Math.min(at, this.hits.length - 1);
      this.reveal();
      this.paintCount();
      g.renderer.paint();
    }
    return true;
  }

  /** Replaces every match in editable cells, as one undo step. Returns how many cells changed. */
  replaceAll(replacement = this.replaceInput?.value ?? ''): number {
    const { g } = this;
    const items: CellUpdate<T>[] = [];
    let locked: (typeof this.hits)[number] | undefined;
    for (const hit of this.hits) {
      const row = g.pipeline.rows.indexOf(hit.node);
      if (g.isEditable(hit.node, hit.col, row))
        items.push({ node: hit.node, col: hit.col, value: this.replaced(hit, replacement) });
      else if (!locked && g.protection.blocks(hit.node, hit.col, row)) locked = hit;
    }
    if (locked) g.protection.refuse('replace', locked.node, locked.col);
    const changes = items.length ? g.edits.apply(items, 'replace') : [];
    this.search(this.query, this.options, false);
    if (this.bar) this.count.textContent = g.text('findReplaced', { count: changes.length });
    return changes.length;
  }
}
