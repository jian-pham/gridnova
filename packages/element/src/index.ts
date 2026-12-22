import {
  createGrid,
  GRID_EVENTS,
  type ColumnDef,
  type Grid,
  type GridEventName,
  type GridOptions,
  type RowData,
} from 'gridnova';

export * from 'gridnova';
export {
  defineChart,
  GridNovaChartElement,
  type GridNovaChartElementOptions,
  type GridNovaMarkClickDetail,
  type GridNovaTypeChangeDetail,
} from './chart';

/** Grid options other than `columns` and `rowData`, which have their own properties. */
export type GridNovaElementOptions<T = RowData> = Partial<
  Omit<GridOptions<T>, 'columns' | 'rowData'>
>;

type AttrType = 'string' | 'number' | 'boolean';

/** Scalar options that can also be set as HTML attributes. */
const ATTRIBUTES: Record<string, [option: string, type: AttrType]> = {
  theme: ['theme', 'string'],
  locale: ['locale', 'string'],
  'row-height': ['rowHeight', 'number'],
  'header-height': ['headerHeight', 'number'],
  'page-size': ['pageSize', 'number'],
  'tooltip-delay': ['tooltipDelay', 'number'],
  'row-selection': ['rowSelection', 'string'],
  'new-row-position': ['newRowPosition', 'string'],
  'validation-mode': ['validationMode', 'string'],
  density: ['density', 'string'],
  editable: ['editable', 'boolean'],
  pagination: ['pagination', 'boolean'],
  'row-numbers': ['rowNumbers', 'boolean'],
  'status-column': ['statusColumn', 'boolean'],
  'checkbox-column': ['checkboxColumn', 'boolean'],
  'filter-row': ['filterRow', 'boolean'],
  'group-panel': ['groupPanel', 'boolean'],
  'side-panel': ['sidePanel', 'boolean'],
  'status-bar': ['statusBar', 'boolean'],
  toolbar: ['toolbar', 'boolean'],
  'flash-changes': ['flashChanges', 'boolean'],
  rtl: ['rtl', 'boolean'],
};

/** Options that only apply when the grid is created. */
const CREATE_ONLY = new Set(['plugins']);

/** `cellValueChanged` → `gn-cell-value-changed`. */
export function eventName(name: GridEventName): string {
  return `gn-${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
}

function parseAttr(value: string | null, type: AttrType): unknown {
  if (value === null) return undefined;
  if (type === 'boolean') return value !== 'false';
  if (type === 'number') {
    const n = Number(value);
    return value.trim() === '' || Number.isNaN(n) ? undefined : n;
  }
  return value;
}

// Importing on the server must not throw: there is no HTMLElement there.
const Base = (typeof HTMLElement === 'undefined' ? class {} : HTMLElement) as typeof HTMLElement;

/**
 * `<gridnova-grid>`: the grid as a custom element, for plain pages and any framework.
 *
 * Rendered in the light DOM, so `gridnova/style.css`, the theme classes and the `--gn-*`
 * variables of the page apply as they do to `createGrid`.
 */
export class GridNovaElement<T = RowData> extends Base {
  static get observedAttributes(): string[] {
    return Object.keys(ATTRIBUTES);
  }

  #grid: Grid<T> | null = null;
  #host: HTMLDivElement | null = null;
  #columns: ColumnDef<T>[] = [];
  #rowData: T[] = [];
  #options: GridNovaElementOptions<T> = {};
  /** What the grid was last given, to send only what changed. */
  #applied: Record<string, unknown> = {};
  #offs: Array<() => void> = [];
  #destroyPending = false;

  /** The grid API (`save`, `getChanges`, …), or null while the element is not in the page. */
  get api(): Grid<T> | null {
    return this.#grid;
  }

  get columns(): ColumnDef<T>[] {
    return this.#columns;
  }
  set columns(columns: ColumnDef<T>[]) {
    this.#columns = columns ?? [];
    this.#grid?.setColumns(this.#columns);
  }

  get rowData(): T[] {
    return this.#rowData;
  }
  set rowData(rows: T[]) {
    this.#rowData = rows ?? [];
    this.#grid?.setRowData(this.#rowData);
  }

  /** Every other grid option. Attributes, when present, win over the same key here. */
  get options(): GridNovaElementOptions<T> {
    return this.#options;
  }
  set options(options: GridNovaElementOptions<T>) {
    this.#options = options ?? {};
    this.#sync();
  }

  connectedCallback(): void {
    // Properties set before the element was defined sit on the instance and hide the setters.
    for (const key of ['columns', 'rowData', 'options'] as const) {
      if (Object.prototype.hasOwnProperty.call(this, key)) {
        const value = (this as Record<string, unknown>)[key];
        delete (this as Record<string, unknown>)[key];
        (this as Record<string, unknown>)[key] = value;
      }
    }
    this.#destroyPending = false;
    if (this.#grid) return; // moved in the page: keep the grid and its state
    // custom elements are inline by default, which gives the grid no height
    const display = getComputedStyle(this).display;
    if (!display || display === 'inline') this.style.display = 'block';
    const host = document.createElement('div');
    host.style.height = '100%';
    host.style.minHeight = '0';
    this.appendChild(host);
    this.#host = host;
    const options = this.#effective();
    const grid = createGrid<T>(host, {
      ...(options as GridNovaElementOptions<T>),
      columns: this.#columns,
      rowData: this.#rowData,
    });
    this.#grid = grid;
    this.#applied = options;
    for (const name of GRID_EVENTS) {
      this.#offs.push(
        grid.on(name, (payload: unknown) => {
          const p = payload as { cancel?: () => void };
          const event = new CustomEvent(eventName(name), {
            detail: payload,
            bubbles: true,
            composed: true,
            cancelable: typeof p?.cancel === 'function',
          });
          // preventDefault() on a cancelable event cancels the grid operation
          if (!this.dispatchEvent(event) && p?.cancel) p.cancel();
        }),
      );
    }
  }

  disconnectedCallback(): void {
    // A move (remove + insert in the same task) reconnects before this runs.
    this.#destroyPending = true;
    queueMicrotask(() => {
      if (this.#destroyPending) this.#destroy();
    });
  }

  attributeChangedCallback(): void {
    this.#sync();
  }

  #destroy(): void {
    this.#destroyPending = false;
    this.#offs.forEach((off) => off());
    this.#offs = [];
    this.#grid?.destroy();
    this.#grid = null;
    this.#host?.remove();
    this.#host = null;
    this.#applied = {};
  }

  /** `options` with the attributes on top. */
  #effective(): Record<string, unknown> {
    const out: Record<string, unknown> = { ...this.#options };
    for (const [attr, [option, type]] of Object.entries(ATTRIBUTES)) {
      const value = parseAttr(this.getAttribute(attr), type);
      if (value !== undefined) out[option] = value;
    }
    return out;
  }

  #sync(): void {
    const grid = this.#grid;
    if (!grid) return;
    const next = this.#effective();
    const prev = this.#applied;
    const changed: Record<string, unknown> = {};
    for (const key of new Set([...Object.keys(prev), ...Object.keys(next)])) {
      if (prev[key] !== next[key] && !CREATE_ONLY.has(key)) changed[key] = next[key];
    }
    this.#applied = next;
    if (Object.keys(changed).length) grid.setOptions(changed);
  }
}

/**
 * Registers the element under `tag` (default `gridnova-grid`) and returns its class.
 * Calling it again for a tag already defined returns the existing class.
 */
export function define(tag = 'gridnova-grid'): typeof GridNovaElement {
  if (typeof customElements === 'undefined') return GridNovaElement;
  const existing = customElements.get(tag);
  if (existing) return existing as typeof GridNovaElement;
  // One class can back only one tag, so each tag gets its own subclass.
  const cls = class extends GridNovaElement {};
  customElements.define(tag, cls);
  return cls as unknown as typeof GridNovaElement;
}
