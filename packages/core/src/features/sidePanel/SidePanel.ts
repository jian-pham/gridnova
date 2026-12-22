import type {
  CheckboxControl,
  ColumnDef,
  DateInterval,
  PivotConfig,
  PivotShowAs,
  PivotValue,
  SidePanelName,
  SidePanelOptions,
} from '../../types';
import type { GridCore } from '../../core/GridCore';
import type { Column } from '../../model/ColumnModel';
import { cssEscape } from '../../utils/value';
import { DATE_INTERVALS, parseIntervalName } from '../../model/dateInterval';
import { createSelect } from '../../ui/Select';
import { el } from '../../ui/elements';
import type { FeatureService } from '../../core/modules';

declare module '../../core/modules' {
  interface FeatureServices<T> {
    /** The side panel (`sidePanel`, `openSidePanel`). */
    sidePanel: SidePanel<T>;
  }
}

const ALL_PANELS: SidePanelName[] = ['columns', 'filters', 'pivot'];
const DEFAULT_PANELS: SidePanelName[] = ['columns', 'filters'];
const PIVOT_AGGREGATES = ['sum', 'avg', 'min', 'max', 'count'] as const;
/**
 * Choices of the "show as" picker of a pivot value; '' shows the value itself. The two
 * differences stand for `{ differenceFrom }` along the last row field, from the previous item.
 */
const PIVOT_SHOW_AS = [
  '',
  'percentOfTotal',
  'percentOfRow',
  'percentOfColumn',
  'percentOfParentRow',
  'percentOfParentColumn',
  'runningTotal',
  'differenceFrom',
  'percentDifferenceFrom',
  'rank',
] as const;
type ShowAsChoice = (typeof PIVOT_SHOW_AS)[number];

/** The picker's choice for a value's `showAs`. */
function showAsChoice(showAs: PivotShowAs | undefined): ShowAsChoice {
  if (!showAs) return '';
  if (typeof showAs === 'string') return showAs;
  if ('differenceFrom' in showAs)
    return showAs.percent ? 'percentDifferenceFrom' : 'differenceFrom';
  return 'rank';
}

/** The `showAs` of a choice; the current one is kept when it is of that kind (its field, item). */
function showAsOf(
  choice: ShowAsChoice,
  current: PivotShowAs | undefined,
  field: string | undefined,
): PivotShowAs | undefined {
  if (!choice) return undefined;
  if (choice === 'differenceFrom' || choice === 'percentDifferenceFrom') {
    const percent = choice === 'percentDifferenceFrom' || undefined;
    if (current && typeof current === 'object' && 'differenceFrom' in current) {
      const next = { ...current, percent };
      if (!percent) delete next.percent;
      return next;
    }
    return { differenceFrom: field ?? '', item: 'previous', ...(percent ? { percent } : {}) };
  }
  if (choice === 'rank' && current && typeof current === 'object' && 'rank' in current)
    return current;
  return choice;
}
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const TAB_TEXT = { columns: 'sideColumns', filters: 'sideFilters', pivot: 'sidePivot' } as const;

/**
 * A panel at the right of the grid (`sidePanel`), opened from tabs on its edge:
 * - Columns: show / hide, find, drag to reorder, group rows by a column; header groups make
 *   it a tree, each group foldable and with a box for all its columns;
 * - Filters: the columns with a filter, to open or clear them;
 * - Pivot: turns pivot mode on and picks its rows, columns and values.
 */
export class SidePanel<T> implements FeatureService {
  readonly el: HTMLElement;
  private readonly tabs: HTMLElement;
  private readonly body: HTMLElement;
  private current: SidePanelName | null = null;
  private search = '';

  constructor(private readonly g: GridCore<T>) {
    this.el = el('div', 'gn-side');
    g.frame.mount(this.el, 'bottom', 40);
    this.el.hidden = true;
    this.tabs = el('div', 'gn-side-tabs', this.el);
    this.tabs.setAttribute('role', 'tablist');
    this.tabs.setAttribute('aria-orientation', 'vertical');
    this.body = el('div', 'gn-side-body', this.el);
    this.body.setAttribute('role', 'tabpanel');
    const redraw = () => this.current && this.fill();
    for (const name of [
      'columnsChanged',
      'columnVisible',
      'columnMoved',
      'columnPinned',
      'groupByChanged',
      'filterChanged',
      'pivotChanged',
    ] as const)
      g.events.on(name, redraw);
  }

  private get options(): SidePanelOptions | null {
    const o = this.g.opts.sidePanel;
    return o ? (o === true ? {} : o) : null;
  }

  private get panels(): SidePanelName[] {
    const list = this.options?.panels ?? DEFAULT_PANELS;
    return list.filter((p) => ALL_PANELS.includes(p));
  }

  beforeLayout(): void {
    this.render();
  }

  /** Shows the tabs (and the panel open at start); called on every redraw of the grid. */
  render(): void {
    const { g } = this;
    const o = this.options;
    this.el.hidden = !o;
    g.root.classList.toggle('gn-has-side', !!o);
    if (!o) {
      this.current = null;
      g.root.classList.remove('gn-side-open');
      return;
    }
    if (this.current === null && o.open && !this.started) this.current = o.open;
    this.started = true;
    g.root.style.setProperty('--gn-side-width', `${o.width ?? 260}px`);
    this.tabs.replaceChildren(
      ...this.panels.map((name) => {
        const tab = el('button', 'gn-side-tab');
        (tab as HTMLButtonElement).type = 'button';
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-selected', String(this.current === name));
        tab.dataset.panel = name;
        // the label turns sideways inside a plain button: buttons size vertical text badly
        el('span', 'gn-side-tab-label', tab).textContent = g.text(TAB_TEXT[name]);
        tab.classList.toggle('gn-active', this.current === name);
        tab.addEventListener('click', () => this.toggle(name));
        return tab;
      }),
    );
    g.root.classList.toggle('gn-side-open', !!this.current);
    this.body.hidden = !this.current;
    if (this.current) this.fill();
  }

  private started = false;

  get open(): SidePanelName | null {
    return this.current;
  }

  /** Opens a panel (or closes it when it is open already and `name` is not forced). */
  toggle(name: SidePanelName | null, force?: boolean): void {
    if (!this.options) return;
    const next = name && (force || this.current !== name) ? name : null;
    if (next === this.current) return;
    this.current = next && this.panels.includes(next) ? next : null;
    // the grid gets narrower or wider: lay it out again
    this.g.renderer.redraw();
  }

  private fill(): void {
    // the lists redraw after every change: give the keyboard focus back to the same control
    const active = document.activeElement as HTMLElement | null;
    const inside = active && this.body.contains(active) ? active : null;
    const owner = inside?.closest<HTMLElement>('[data-col-id], [data-group-id]');
    const colId = owner?.dataset.colId;
    const groupId = owner?.dataset.groupId;
    const cls = inside?.className.split(' ')[0];
    if (this.current === 'columns') this.fillColumns();
    else if (this.current === 'filters') this.fillFilters();
    else if (this.current === 'pivot') this.fillPivot();
    if (inside && !inside.isConnected && cls) {
      const sel = colId
        ? `[data-col-id="${cssEscape(colId)}"] .${cls}`
        : groupId
          ? `[data-group-id="${cssEscape(groupId)}"] .${cls}`
          : `.${cls}`;
      this.body.querySelector<HTMLElement>(sel)?.focus();
    }
  }

  // ------------------------------------------------------------ columns

  private fillColumns(): void {
    const { g } = this;
    const body = this.body;
    // keep the search box (and its focus) while the list redraws
    if (!body.querySelector('.gn-side-search') || body.dataset.panel !== 'columns') {
      body.replaceChildren();
      body.dataset.panel = 'columns';
      const input = g.inputControl({
        value: this.search,
        kind: 'search',
        className: 'gn-side-search',
        label: g.text('sideSearch'),
        placeholder: g.text('sideSearch'),
        onInput: (text) => {
          this.search = text;
          this.fillColumns();
        },
      });
      body.appendChild(input.el);
      el('div', 'gn-side-groups', body);
      el('div', 'gn-side-list', body).setAttribute('role', 'list');
    }
    this.fillGroups(body.querySelector('.gn-side-groups')!);

    const list = body.querySelector<HTMLElement>('.gn-side-list')!;
    const q = this.search.trim().toLowerCase();
    const cols = g.columns.all.filter(
      (c) => c.isData && !c.special && (!q || this.label(c).toLowerCase().includes(q)),
    );
    const grouped = new Set(g.opts.groupBy);
    // header groups make a tree; a search lists the matches flat, each with its groups' names
    if (q || !cols.some((c) => c.groups.length)) {
      list.replaceChildren(
        ...cols.map((col) => this.columnItem(col, grouped, !q, this.label(col))),
      );
      return;
    }
    list.replaceChildren(...this.columnTree(cols, grouped));
  }

  /** Header groups folded in the Columns list, by id; kept while the grid lives. */
  private readonly folded = new Set<string>();

  /**
   * The Columns list as a tree: each header group above its columns, one step further in per
   * level. A group split by a column moved out of it is listed once per part, and each part's
   * box shows and hides its own columns.
   */
  private columnTree(cols: Column<T>[], grouped: Set<string>): HTMLElement[] {
    const { g } = this;
    interface Branch {
      def: ColumnDef<T>;
      id: string;
      colIds: string[];
      box: CheckboxControl;
      /** Folded here or above: its items are not drawn. */
      folded: boolean;
    }
    const out: HTMLElement[] = [];
    const branches: Branch[] = [];
    const seen = new Map<string, number>();
    let open: Branch[] = [];
    for (const col of cols) {
      // close the groups this column is not under, open the ones it is newly under
      let k = 0;
      while (k < open.length && open[k].def === col.groups[k]) k++;
      open = open.slice(0, k);
      for (; k < col.groups.length; k++) {
        const def = col.groups[k];
        const base = g.columns.groupIdOf(def) ?? def.header ?? String(k);
        const n = (seen.get(base) ?? 0) + 1;
        seen.set(base, n);
        const id = n > 1 ? `${base}:${n}` : base;
        const hidden = open.some((b) => b.folded);
        const colIds: string[] = [];
        const branch: Branch = {
          def,
          id,
          colIds,
          folded: hidden || this.folded.has(id),
          box: g.checkboxControl({
            checked: false,
            className: 'gn-side-check',
            onChange: () => this.toggleBranch(colIds),
          }),
        };
        if (!hidden) out.push(this.groupItem(id, def, k, branch.box));
        branches.push(branch);
        open.push(branch);
      }
      for (const b of open) b.colIds.push(col.colId);
      if (!open.some((b) => b.folded)) {
        const item = this.columnItem(col, grouped, true, col.header);
        if (col.groups.length) item.style.setProperty('--gn-side-level', String(col.groups.length));
        out.push(item);
      }
    }
    // the boxes, once every group knows its columns
    const visible = g.columns.all.filter((c) => c.isData && !c.special && !c.hidden).length;
    for (const b of branches) {
      const under = this.columnsOf(b.colIds);
      const shown = under.filter((c) => !c.hidden).length;
      b.box.checked = shown === under.length;
      b.box.indeterminate = shown > 0 && shown < under.length;
      // hiding a group whose columns are all shown must leave some column shown
      b.box.disabled = shown === under.length && shown >= visible;
    }
    return out;
  }

  private columnsOf(colIds: string[]): Column<T>[] {
    return colIds.map((id) => this.g.columns.get(id)).filter((c): c is Column<T> => !!c);
  }

  /** A header group's item: its fold button, and a box for all its columns. */
  private groupItem(
    id: string,
    def: ColumnDef<T>,
    level: number,
    box: CheckboxControl,
  ): HTMLElement {
    const item = el('div', 'gn-side-item gn-side-branch');
    item.setAttribute('role', 'listitem');
    item.dataset.groupId = id;
    if (level) item.style.setProperty('--gn-side-level', String(level));
    const open = !this.folded.has(id);
    const fold = el('button', `gn-side-fold${open ? ' gn-open' : ''}`, item) as HTMLButtonElement;
    fold.type = 'button';
    fold.setAttribute('aria-expanded', String(open));
    fold.setAttribute('aria-label', def.header ?? id);
    fold.addEventListener('click', () => {
      if (open) this.folded.add(id);
      else this.folded.delete(id);
      this.fill();
    });
    const label = el('label', 'gn-side-label', item);
    label.appendChild(box.el);
    el('span', 'gn-side-name', label).textContent = def.header ?? '';
    return item;
  }

  /** Shows all the columns of a group, or hides them all when they are all shown. */
  private toggleBranch(colIds: string[]): void {
    const under = this.columnsOf(colIds);
    const show = under.some((c) => c.hidden);
    for (const c of under) if (c.hidden === show) this.g.api.setColumnVisible(c.colId, show);
  }

  /** A column's item: grip, box, name, pin mark and group-by button. */
  private columnItem(
    col: Column<T>,
    grouped: Set<string>,
    movable: boolean,
    name: string,
  ): HTMLElement {
    const { g } = this;
    const item = el('div', 'gn-side-item');
    item.setAttribute('role', 'listitem');
    item.dataset.colId = col.colId;
    if (movable && col.def.movable !== false) {
      const grip = el('span', 'gn-side-grip', item);
      grip.setAttribute('aria-hidden', 'true');
      grip.addEventListener('pointerdown', (e) =>
        this.dragColumn(e, col, item.parentElement as HTMLElement),
      );
    }
    const label = el('label', 'gn-side-label', item);
    const box = g.checkboxControl({
      checked: !col.hidden,
      className: 'gn-side-check',
      onChange: (on) => g.api.setColumnVisible(col.colId, on),
    });
    label.appendChild(box.el);
    el('span', 'gn-side-name', label).textContent = name;
    if (col.pinned) el('span', 'gn-side-pin', item).textContent = col.pinned === 'left' ? '⇤' : '⇥';
    if (!g.rows.isTree) {
      const on = grouped.has(col.colId) || (!!col.field && grouped.has(col.field));
      const btn = el('button', `gn-side-group${on ? ' gn-active' : ''}`, item);
      (btn as HTMLButtonElement).type = 'button';
      btn.textContent = '⊞';
      btn.title = g.text(on ? 'menuUngroup' : 'menuGroupBy', { column: col.header });
      btn.setAttribute('aria-label', btn.title);
      btn.setAttribute('aria-pressed', String(on));
      btn.addEventListener('click', () => this.toggleGroup(col));
    }
    return item;
  }

  /** Header text, with the header groups it sits under. */
  private label(col: Column<T>): string {
    const path = col.groups.map((g) => g.header).filter(Boolean);
    return [...path, col.header].join(' › ');
  }

  private fillGroups(box: HTMLElement): void {
    const { g } = this;
    box.replaceChildren();
    if (g.rows.isTree) return;
    el('div', 'gn-side-heading', box).textContent = g.text('sideRowGroups');
    const ids = g.opts.groupBy;
    if (!ids.length) {
      el('div', 'gn-side-hint', box).textContent = g.text('sideRowGroupsEmpty');
      return;
    }
    const chips = el('div', 'gn-side-chips', box);
    for (const id of ids) {
      const col = g.columns.find(id);
      const chip = el('span', 'gn-side-chip', chips);
      el('span', 'gn-side-chip-label', chip).textContent = col?.header ?? id;
      const x = el('button', 'gn-side-chip-remove', chip) as HTMLButtonElement;
      x.type = 'button';
      x.textContent = '×';
      x.setAttribute('aria-label', g.text('menuUngroup', { column: col?.header ?? id }));
      x.addEventListener('click', () => g.api.setGroupBy(ids.filter((v) => v !== id)));
    }
  }

  private toggleGroup(col: Column<T>): void {
    const ids = this.g.opts.groupBy;
    const on = ids.includes(col.colId) || (!!col.field && ids.includes(col.field));
    this.g.api.setGroupBy(
      on ? ids.filter((x) => x !== col.colId && x !== col.field) : [...ids, col.colId],
    );
  }

  /** Drags a column in the list by its grip: a line shows where it goes. */
  private dragColumn(e: PointerEvent, col: Column<T>, list: HTMLElement): void {
    if (e.button !== 0) return;
    e.preventDefault();
    const { g } = this;
    // the columns' items: a group's item is not a place to drop
    const items = [...list.querySelectorAll<HTMLElement>('.gn-side-item[data-col-id]')];
    const from = items.find((i) => i.dataset.colId === col.colId)!;
    from.classList.add('gn-dragging');
    const line = el('div', 'gn-side-drop', list);
    line.hidden = true;
    let before: string | null | undefined;
    const move = (ev: PointerEvent) => {
      before = undefined;
      for (const item of items) {
        const r = item.getBoundingClientRect();
        if (ev.clientY < r.top + r.height / 2) {
          before = item.dataset.colId!;
          line.style.top = `${item.offsetTop - 1}px`;
          break;
        }
      }
      if (before === undefined && items.length) {
        const last = items[items.length - 1];
        before = null;
        line.style.top = `${last.offsetTop + last.offsetHeight - 1}px`;
      }
      line.hidden = false;
    };
    const up = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', up);
      from.classList.remove('gn-dragging');
      line.remove();
      if (before !== undefined && before !== col.colId) g.cols.moveBefore(col.colId, before);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', up);
  }

  // ------------------------------------------------------------ pivot

  /** Pivot settings being put together; applied as soon as they have a value. */
  private draft: PivotConfig<T> = { rows: [], columns: [], values: [] };
  private pivotWanted = false;

  private fillPivot(): void {
    const { g } = this;
    const body = this.body;
    body.replaceChildren();
    body.dataset.panel = 'pivot';
    const live = g.pivot.config;
    if (live) {
      this.draft = { ...live, columns: live.columns ?? [] };
      this.pivotWanted = true;
    }
    // turned off from outside (the API, a saved state): the box follows
    else if (this.draft.values.length) this.pivotWanted = false;
    const source = g.pivot.sourceColumns();
    const fields = source.all.filter((c) => c.isData && !c.special);
    const nameOf = (id: string) => source.find(id)?.header ?? id;

    const mode = el('label', 'gn-side-pivot-mode', body);
    const box = g.checkboxControl({
      checked: this.pivotWanted,
      className: 'gn-side-check',
      onChange: (on) => {
        this.pivotWanted = on;
        this.applyPivot();
      },
    });
    mode.appendChild(box.el);
    el('span', 'gn-side-pivot-mode-label', mode).textContent = g.text('sidePivotMode');

    const zone = (
      key: 'rows' | 'columns' | 'values',
      title: 'sidePivotRows' | 'sidePivotColumns' | 'sidePivotValues',
    ) => {
      el('div', 'gn-side-heading', body).textContent = g.text(title);
      const chips = el('div', 'gn-side-chips gn-side-pivot-zone', body);
      chips.dataset.zone = key;
      const list = this.draft[key] ?? [];
      if (!list.length) el('span', 'gn-side-hint', chips).textContent = '—';
      list.forEach((entry, i) => {
        const spec: PivotValue<T> = typeof entry === 'string' ? { field: entry } : entry;
        const id = spec.field ?? spec.id ?? '';
        const chip = el('span', 'gn-side-chip', chips);
        el('span', 'gn-side-chip-label', chip).textContent = spec.calculate
          ? (spec.header ?? id)
          : nameOf(id);
        // a date field of the rows or columns: by day, month, year, …
        const base = key !== 'values' ? (parseIntervalName(id)?.base ?? id) : '';
        if (key !== 'values' && source.find(base)?.type === 'date') {
          const sel = createSelect(g.opts, {
            options: [
              { value: '', label: g.text('intervalNone') },
              ...DATE_INTERVALS.map((v) => ({
                value: v,
                label: capital(g.text(`interval${capital(v)}` as 'intervalYear')),
              })),
            ],
            value: parseIntervalName(id)?.interval ?? '',
            className: 'gn-side-interval',
            label: g.text('sidePivotInterval', { column: nameOf(base) }),
            container: g.root,
            onChange: (interval) => {
              const names = [...(this.draft[key] ?? [])];
              names[i] = interval ? `${base}:${interval as DateInterval}` : base;
              this.draft = { ...this.draft, [key]: names };
              this.applyPivot();
            },
          });
          chip.appendChild(sel.el);
        }
        if (key === 'values' && !spec.calculate) {
          const current =
            typeof spec.aggregate === 'string'
              ? spec.aggregate
              : source.get(id)?.type === 'number'
                ? 'sum'
                : 'count';
          const sel = createSelect(g.opts, {
            options: PIVOT_AGGREGATES.map((a) => ({
              value: a,
              label: g.text(`agg${a[0].toUpperCase()}${a.slice(1)}` as 'aggSum'),
            })),
            value: current,
            className: 'gn-side-agg',
            label: nameOf(id),
            container: g.root,
            onChange: (aggregate) => {
              const values = [...this.draft.values];
              values[i] = { ...spec, aggregate };
              this.draft = { ...this.draft, values };
              this.applyPivot();
            },
          });
          chip.appendChild(sel.el);
        }
        if (key === 'values') {
          const showAs = createSelect(g.opts, {
            options: PIVOT_SHOW_AS.map((v) => ({
              value: v,
              label: g.text(`pivotShowAs${v ? capital(v) : 'Value'}` as 'pivotShowAsValue'),
            })),
            value: showAsChoice(spec.showAs),
            className: 'gn-side-show-as',
            label: g.text('sidePivotShowAs', { column: chip.textContent ?? id }),
            container: g.root,
            onChange: (v) => {
              const values = [...this.draft.values];
              const next: PivotValue<T> = { ...spec };
              const draft = this.draft;
              const along = draft.rows.at(-1) ?? draft.columns?.at(-1);
              const showAs = showAsOf(v as ShowAsChoice, spec.showAs, along);
              if (showAs) next.showAs = showAs;
              else delete next.showAs;
              values[i] = next;
              this.draft = { ...this.draft, values };
              this.applyPivot();
            },
          });
          chip.appendChild(showAs.el);
        }
        const x = el('button', 'gn-side-chip-remove', chip) as HTMLButtonElement;
        x.type = 'button';
        x.textContent = '×';
        x.setAttribute('aria-label', g.text('sidePivotRemove', { column: nameOf(id) }));
        x.addEventListener('click', () => {
          this.draft = { ...this.draft, [key]: list.filter((_, j) => j !== i) };
          this.applyPivot();
        });
      });
    };
    zone('rows', 'sidePivotRows');
    zone('columns', 'sidePivotColumns');
    zone('values', 'sidePivotValues');

    el('div', 'gn-side-heading', body).textContent = g.text('sidePivotFields');
    const list = el('div', 'gn-side-list', body);
    list.setAttribute('role', 'list');
    const has = (key: 'rows' | 'columns', id: string) => (this.draft[key] ?? []).includes(id);
    for (const col of fields) {
      const item = el('div', 'gn-side-item gn-side-pivot-field', list);
      item.setAttribute('role', 'listitem');
      item.dataset.colId = col.colId;
      el('span', 'gn-side-name', item).textContent = this.label(col);
      const add = (
        key: 'rows' | 'columns' | 'values',
        mark: string,
        label: 'sidePivotAddRow' | 'sidePivotAddColumn' | 'sidePivotAddValue',
      ) => {
        const btn = el(
          'button',
          `gn-side-pivot-add gn-side-pivot-${key}`,
          item,
        ) as HTMLButtonElement;
        btn.type = 'button';
        btn.textContent = mark;
        btn.title = g.text(label, { column: col.header });
        btn.setAttribute('aria-label', btn.title);
        btn.disabled = key !== 'values' && has(key, col.colId);
        btn.addEventListener('click', () => {
          const d = this.draft;
          // a field is a row or a column, not both
          const rows = d.rows.filter((x) => x !== col.colId);
          const columns = (d.columns ?? []).filter((x) => x !== col.colId);
          if (key === 'rows') this.draft = { ...d, rows: [...rows, col.colId], columns };
          else if (key === 'columns') this.draft = { ...d, rows, columns: [...columns, col.colId] };
          else this.draft = { ...d, values: [...d.values, col.colId] };
          if (!this.pivotWanted && this.draft.values.length) this.pivotWanted = true;
          this.applyPivot();
        });
      };
      add('rows', '≡', 'sidePivotAddRow');
      add('columns', '⦀', 'sidePivotAddColumn');
      add('values', 'Σ', 'sidePivotAddValue');
    }
    if (!this.draft.values.length)
      el('div', 'gn-side-hint', body).textContent = g.text('sidePivotEmpty');
  }

  /** Shows the draft (pivot mode needs at least one value), or the rows again. */
  private applyPivot(): void {
    const { g } = this;
    const on = this.pivotWanted && this.draft.values.length > 0;
    if (on) g.api.setPivot({ ...g.pivot.config, ...this.draft });
    else if (g.pivot.active) g.api.setPivot(null);
    else this.fill();
  }

  // ------------------------------------------------------------ filters

  private fillFilters(): void {
    const { g } = this;
    const body = this.body;
    body.replaceChildren();
    body.dataset.panel = 'filters';
    const filter = g.state.filter;
    const active = Object.keys(filter).filter((id) => filter[id]);
    const head = el('div', 'gn-side-heading', body);
    head.textContent = g.text('sideFilters');
    const advanced = !!g.state.advancedFilter;
    if (active.length || g.state.quickFilter || advanced) {
      const clear = el('button', 'gn-side-clear', head) as HTMLButtonElement;
      clear.type = 'button';
      clear.textContent = g.text('sideClearFilters');
      clear.addEventListener('click', () => {
        g.api.setFilterModel({});
        g.api.setQuickFilter('');
        if (g.state.advancedFilter) g.api.setAdvancedFilter(null);
      });
    }
    const list = el('div', 'gn-side-list', body);
    list.setAttribute('role', 'list');
    // shown when the option asks for it, or when a filter set by code would otherwise be invisible
    if (g.opts.filterBuilder || advanced) {
      const cls = `gn-side-item gn-side-filter gn-side-builder${advanced ? ' gn-active' : ''}`;
      const item = el('div', cls, list);
      item.setAttribute('role', 'listitem');
      const open = el('button', 'gn-side-filter-open', item) as HTMLButtonElement;
      open.type = 'button';
      el('span', 'gn-side-name', open).textContent = g.text('menuFilterBuilder');
      if (advanced) el('span', 'gn-side-badge', open).textContent = g.text('sideFilterBuilderOn');
      open.addEventListener('click', () => g.feature('filterBuilder').open());
      if (advanced) {
        const x = el('button', 'gn-side-chip-remove', item) as HTMLButtonElement;
        x.type = 'button';
        x.textContent = '×';
        x.setAttribute('aria-label', g.text('filterClear'));
        x.addEventListener('click', () => g.api.setAdvancedFilter(null));
      }
    }
    for (const col of g.columns.all) {
      if (!col.isData || col.special || !g.maybe('filterMenu')?.enabled(col)) continue;
      const on = !!filter[col.colId];
      const item = el('div', `gn-side-item gn-side-filter${on ? ' gn-active' : ''}`, list);
      item.setAttribute('role', 'listitem');
      item.dataset.colId = col.colId;
      const open = el('button', 'gn-side-filter-open', item) as HTMLButtonElement;
      open.type = 'button';
      el('span', 'gn-side-name', open).textContent = this.label(col);
      if (on) el('span', 'gn-side-badge', open).textContent = g.text('sideFiltered');
      open.addEventListener('click', () => g.feature('filterMenu').open(col, item));
      if (on) {
        const x = el('button', 'gn-side-chip-remove', item) as HTMLButtonElement;
        x.type = 'button';
        x.textContent = '×';
        x.setAttribute('aria-label', g.text('sideClearFilter', { column: col.header }));
        x.addEventListener('click', () => g.api.setColumnFilter(col.colId, null));
      }
    }
  }
}
