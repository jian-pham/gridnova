import type { GridCore } from '../../core/GridCore';
import type {
  Density,
  IconSpec,
  MenuItem,
  ToolbarButton,
  ToolbarExportFormat,
  ToolbarItemName,
  ToolbarOptions,
} from '../../types';
import { appendContent } from '../../ui/CellView';
import { el } from '../../ui/elements';
import { columnChooserItems } from '../../ui/headerMenu';
import type { FeatureService } from '../../core/modules';
import type { InputControl } from '../../types';

declare module '../../core/modules' {
  interface FeatureServices<T> {
    /** The toolbar (`toolbar`). */
    toolbar: Toolbar<T>;
  }
}

const DEFAULT_ITEMS: ToolbarItemName[] = [
  'search',
  'spacer',
  'columns',
  'filterBuilder',
  'density',
  'export',
];
const DEFAULT_FORMATS: ToolbarExportFormat[] = ['csv', 'excel', 'pdf', 'word', 'print'];
const DENSITIES: Density[] = ['compact', 'standard', 'comfortable'];
const DENSITY_TEXT = {
  compact: 'densityCompact',
  standard: 'densityStandard',
  comfortable: 'densityComfortable',
} as const;
const EXPORT_TEXT = {
  csv: 'exportCsv',
  excel: 'exportExcel',
  pdf: 'exportPdf',
  word: 'exportWord',
  print: 'toolbarPrint',
} as const;
/** Below this width the buttons show their icons only (the label stays their name). */
const NARROW = 560;

const svg = (body: string) =>
  `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const ICONS = {
  search: svg('<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14"/>'),
  columns: svg(
    '<rect x="2" y="2.5" width="12" height="11" rx="1.5"/><path d="M6 2.5v11M10 2.5v11"/>',
  ),
  filterBuilder: svg('<path d="M2 3h12l-4.5 5.5V13L6.5 11.5V8.5z"/>'),
  density: svg('<path d="M2.5 3.5h11M2.5 6.5h11M2.5 9.5h11M2.5 12.5h11"/>'),
  export: svg('<path d="M8 2v8M4.5 6.5 8 10l3.5-3.5M2.5 11.5v2h11v-2"/>'),
  print: svg(
    '<path d="M4.5 6V2.5h7V6"/><rect x="2" y="6" width="12" height="5.5" rx="1"/><path d="M4.5 9.5h7v4h-7z"/>',
  ),
  undo: svg('<path d="M5.5 3 2.5 6l3 3"/><path d="M2.5 6h7a4 4 0 0 1 0 8H7"/>'),
  redo: svg('<path d="M10.5 3l3 3-3 3"/><path d="M13.5 6h-7a4 4 0 0 0 0 8H9"/>'),
  clear: svg('<path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/>'),
};

/**
 * The bar above the grid (`toolbar`): a quick search box, Columns / Filters / Density /
 * Export menus, print, undo, redo and items of the app's own. A WAI-ARIA toolbar: one tab
 * stop, the arrow keys move between its items.
 */
export class Toolbar<T> implements FeatureService {
  readonly el: HTMLElement;
  /** The `toolbar` option the items were built for: rebuilt only when it changes. */
  private built: unknown = undefined;
  /** The `localeText` the labels were written in: a new language rebuilds the items. */
  private builtText: unknown = undefined;
  private input: InputControl | null = null;
  private clearButton: HTMLButtonElement | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private buttons = new Map<string, HTMLButtonElement>();

  constructor(private readonly g: GridCore<T>) {
    this.el = el('div', 'gn-toolbar');
    g.frame.mount(this.el, 'top', 10);
    this.el.hidden = true;
    this.el.setAttribute('role', 'toolbar');
    this.el.addEventListener('keydown', (e) => this.onKey(e));
    this.el.addEventListener('focusin', (e) => this.rove(e.target as HTMLElement));
    g.events.on('historyChanged', () => this.update());
  }

  /** The option as an object, or null when there is no toolbar. */
  get options(): ToolbarOptions<T> | null {
    const o = this.g.opts.toolbar;
    if (!o) return null;
    if (o === true) return {};
    return Array.isArray(o) ? { items: o } : o;
  }

  beforeLayout(): void {
    this.render();
  }

  laidOut(): void {
    this.fit();
  }

  destroy(): void {
    this.dispose();
  }

  /** Shows the bar (building its items when the option changed); called on every redraw. */
  render(): void {
    const { g } = this;
    const o = this.options;
    this.el.hidden = !o;
    g.root.classList.toggle('gn-has-toolbar', !!o);
    if (!o) {
      if (this.built !== undefined) this.clear();
      return;
    }
    if (this.built !== g.opts.toolbar || this.builtText !== g.opts.localeText) {
      this.build(o);
      this.built = g.opts.toolbar;
      this.builtText = g.opts.localeText;
    }
    this.update();
    this.fit();
  }

  /** Icons only when the grid is narrow. */
  fit(): void {
    if (this.el.hidden) return;
    const w = this.g.root.clientWidth;
    this.el.classList.toggle('gn-toolbar-narrow', w > 0 && w < NARROW);
  }

  private clear(): void {
    clearTimeout(this.timer);
    this.g.mounts.disposeWithin(this.el);
    this.input?.destroy?.();
    this.el.replaceChildren();
    this.input = this.clearButton = null;
    this.buttons.clear();
    this.built = undefined;
  }

  private build(o: ToolbarOptions<T>): void {
    const { g } = this;
    this.clear();
    this.el.setAttribute('aria-label', g.text('toolbarLabel'));
    for (const item of o.items ?? DEFAULT_ITEMS) {
      if (typeof item === 'object') this.custom(item);
      else this.builtin(item, o);
    }
    // one tab stop: the first item until another one is used
    const first = this.items()[0];
    if (first) this.rove(first);
  }

  private builtin(name: ToolbarItemName, o: ToolbarOptions<T>): void {
    const { g } = this;
    const api = g.api;
    switch (name) {
      case 'search':
        return this.searchBox();
      case 'separator': {
        const line = el('span', 'gn-toolbar-separator', this.el);
        line.setAttribute('role', 'separator');
        line.setAttribute('aria-orientation', 'vertical');
        return;
      }
      case 'spacer':
        el('span', 'gn-toolbar-spacer', this.el);
        return;
      case 'columns':
        this.button(name, g.text('toolbarColumns'), ICONS.columns, () => columnChooserItems(g));
        return;
      case 'filterBuilder':
        this.button(name, g.text('toolbarFilters'), ICONS.filterBuilder, () =>
          g.feature('filterBuilder').open(),
        );
        return;
      case 'density':
        this.button(name, g.text('toolbarDensity'), ICONS.density, () =>
          DENSITIES.map((d): MenuItem => ({
            id: `density:${d}`,
            label: g.text(DENSITY_TEXT[d]),
            checked: (g.opts.density ?? 'standard') === d,
            action: () => g.setDensity(d),
          })),
        );
        return;
      case 'export':
        this.button(name, g.text('toolbarExport'), ICONS.export, () => this.exportItems(o));
        return;
      case 'print':
        this.button(name, g.text('toolbarPrint'), ICONS.print, () => {
          void api.print(o.exportOptions?.print);
        });
        return;
      case 'undo':
        this.button(name, g.text('toolbarUndo'), ICONS.undo, () => api.undo());
        return;
      case 'redo':
        this.button(name, g.text('toolbarRedo'), ICONS.redo, () => api.redo());
        return;
    }
  }

  /** The Export menu: the formats asked for; Word only when the grid can write it. */
  private exportItems(o: ToolbarOptions<T>): MenuItem[] {
    const { g } = this;
    const api = g.api;
    const opts = o.exportOptions ?? {};
    const word = (api as unknown as { exportWord?: (options?: unknown) => void }).exportWord;
    const run: Record<ToolbarExportFormat, (() => void) | null> = {
      csv: () => api.exportCsv(opts.csv),
      excel: () => void api.exportExcel(opts.excel),
      pdf: () => api.exportPdf(opts.pdf),
      word: typeof word === 'function' ? () => word.call(api, opts.word) : null,
      print: () => void api.print(opts.print),
    };
    const items: MenuItem[] = [];
    // by default, the file formats whose module the grid has (all of them from `gridnova`)
    const formats =
      o.exportFormats ??
      DEFAULT_FORMATS.filter((f) => f === 'csv' || f === 'print' || g.modules.has(f));
    for (const format of formats) {
      const action = run[format];
      if (action)
        items.push({ id: `export:${format}`, label: g.text(EXPORT_TEXT[format]), action });
    }
    return items;
  }

  private searchBox(): void {
    const { g } = this;
    const box = el('span', 'gn-toolbar-search', this.el);
    el('span', 'gn-toolbar-icon', box).innerHTML = ICONS.search;
    const delay = this.options?.searchDelay ?? 250;
    const input = g.inputControl({
      value: g.state.quickFilter,
      kind: 'search',
      className: 'gn-toolbar-search-input gn-toolbar-item',
      label: g.text('toolbarSearchLabel'),
      placeholder: g.text('toolbarSearch'),
      onInput: (text) => {
        clear.hidden = !text;
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.applySearch(), delay);
      },
    });
    input.el.dataset.id = 'search';
    box.appendChild(input.el);
    const clear = el('button', 'gn-toolbar-search-clear', box);
    clear.type = 'button';
    clear.tabIndex = -1; // Escape clears from the keyboard
    clear.setAttribute('aria-label', g.text('toolbarClearSearch'));
    clear.title = g.text('toolbarClearSearch');
    clear.innerHTML = ICONS.clear;
    clear.hidden = !input.value;
    clear.addEventListener('click', () => {
      input.value = '';
      clear.hidden = true;
      this.applySearch();
      input.focus();
    });
    this.input = input;
    this.clearButton = clear;
  }

  private applySearch(): void {
    clearTimeout(this.timer);
    const { g } = this;
    if (g.destroyed || !this.input) return;
    if (this.input.value !== g.state.quickFilter) g.view.setQuickFilter(this.input.value);
  }

  private button(
    id: string,
    label: string,
    icon: IconSpec | undefined,
    press: (() => void) | (() => MenuItem[]),
    menu = false,
  ): HTMLButtonElement {
    const btn = el('button', 'gn-toolbar-button gn-toolbar-item', this.el);
    btn.type = 'button';
    btn.dataset.id = id;
    btn.title = label;
    // the label hides on narrow grids: the name must not
    btn.setAttribute('aria-label', label);
    if (icon) addIconTo(el('span', 'gn-toolbar-icon', btn), icon);
    if (label) el('span', 'gn-toolbar-label', btn).textContent = label;
    const opensMenu = menu || ['columns', 'density', 'export'].includes(id);
    if (opensMenu) btn.setAttribute('aria-haspopup', 'menu');
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      const out = press();
      if (!opensMenu || !Array.isArray(out)) return;
      const r = btn.getBoundingClientRect();
      this.g.menu.open(out, this.g.rtl ? r.right : r.left, r.bottom + 2);
    });
    this.buttons.set(id, btn);
    return btn;
  }

  private custom(item: ToolbarButton<T>): void {
    const { g } = this;
    if (item.render) {
      const host = el('span', 'gn-toolbar-custom', this.el);
      host.dataset.id = item.id;
      appendContent(g, host, item.render(g.api), host);
      return;
    }
    const { items } = item;
    const btn = this.button(
      item.id,
      item.label ?? '',
      item.icon,
      items ? () => (typeof items === 'function' ? items() : items) : () => item.onClick?.(g.api),
      !!items,
    );
    if (item.title) btn.title = item.title;
    if (!item.label && !item.title) btn.removeAttribute('aria-label');
    btn.disabled = !!item.disabled;
  }

  /** Brings the items in line with the grid: search text, undo state, active filters. */
  update(): void {
    const { g } = this;
    const input = this.input;
    if (
      input &&
      !input.el.contains(document.activeElement) &&
      input.value !== g.state.quickFilter
    ) {
      input.value = g.state.quickFilter;
      if (this.clearButton) this.clearButton.hidden = !input.value;
    }
    const undo = this.buttons.get('undo');
    if (undo) undo.disabled = !g.history.canUndo;
    const redo = this.buttons.get('redo');
    if (redo) redo.disabled = !g.history.canRedo;
    const filters = this.buttons.get('filterBuilder');
    if (filters) {
      const on = !!g.state.advancedFilter;
      filters.classList.toggle('gn-active', on);
      filters.setAttribute('aria-pressed', String(on));
    }
    const density = this.buttons.get('density');
    density?.setAttribute('data-density', g.opts.density ?? 'standard');
  }

  // ------------------------------------------------------------ keyboard

  /** The items the arrow keys move between, in order. */
  private items(): HTMLElement[] {
    return [...this.el.querySelectorAll<HTMLElement>('.gn-toolbar-item')].filter(
      (x) => !(x as HTMLButtonElement).disabled,
    );
  }

  /** Makes `item` the toolbar's one tab stop. */
  private rove(item: HTMLElement): void {
    if (!item.classList?.contains('gn-toolbar-item')) return;
    for (const x of this.el.querySelectorAll<HTMLElement>('.gn-toolbar-item'))
      x.tabIndex = x === item ? 0 : -1;
  }

  private onKey(e: KeyboardEvent): void {
    const target = e.target as HTMLElement;
    if (this.input?.el.contains(target)) {
      if (e.key === 'Escape' && this.input.value) {
        e.preventDefault();
        this.input.value = '';
        if (this.clearButton) this.clearButton.hidden = true;
        this.applySearch();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        this.applySearch();
      } else if (e.key === 'ArrowDown') {
        // on to the rows
        e.preventDefault();
        this.applySearch();
        this.g.grid.focus({ preventScroll: true });
      }
      // the arrows move the caret in the text, not between items
      return;
    }
    if (!target.classList.contains('gn-toolbar-item')) return;
    const items = this.items();
    const at = items.indexOf(target);
    const forward = this.g.rtl ? 'ArrowLeft' : 'ArrowRight';
    const back = this.g.rtl ? 'ArrowRight' : 'ArrowLeft';
    let next: number;
    if (e.key === forward) next = (at + 1) % items.length;
    else if (e.key === back) next = (at - 1 + items.length) % items.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = items.length - 1;
    else if (e.key === 'ArrowDown' && target.getAttribute('aria-haspopup') === 'menu') {
      e.preventDefault();
      target.click();
      return;
    } else return;
    e.preventDefault();
    const item = items[next];
    if (!item) return;
    this.rove(item);
    item.focus();
  }

  dispose(): void {
    this.clear();
  }
}

/** An icon spec into a host element. */
function addIconTo(host: HTMLElement, spec: IconSpec): void {
  host.setAttribute('aria-hidden', 'true');
  if (typeof spec === 'function') host.appendChild(spec());
  else if (typeof spec === 'string') host.innerHTML = spec;
  else host.appendChild(spec.cloneNode(true));
}
