/**
 * Shared helpers for the stories: a scope that creates grids and tears them down when the story
 * goes away, small toolbar and log widgets, and demo data. Stories stay self-contained otherwise.
 */
import {
  createCalendar,
  createChart,
  createGrid,
  createKanban,
  createWorkbook,
  type ChartHandle,
  type ChartOptions,
  type CalendarEvent,
  type EventCalendarHandle,
  type EventCalendarOptions,
  type KanbanHandle,
  type KanbanOptions,
  type Workbook,
  type WorkbookOptions,
  type ColumnDef,
  type Grid,
  type GridOptions,
  type LocaleText,
  type RowData,
} from 'gridnova';
import * as de from 'gridnova/locales/de';
import * as es from 'gridnova/locales/es';
import * as id from 'gridnova/locales/id';
import * as itLocale from 'gridnova/locales/it';
import * as nl from 'gridnova/locales/nl';
import * as pl from 'gridnova/locales/pl';
import * as ptBR from 'gridnova/locales/pt-BR';
import * as ru from 'gridnova/locales/ru';
import * as th from 'gridnova/locales/th';
import * as tr from 'gridnova/locales/tr';
import * as fr from 'gridnova/locales/fr';
import * as ja from 'gridnova/locales/ja';
import * as ko from 'gridnova/locales/ko';
import * as vi from 'gridnova/locales/vi';
import * as zh from 'gridnova/locales/zh';

/** The parts of Storybook's story context the helpers read. Tests pass a plain object. */
export interface StoryCtx {
  /** The story id, for the docs source of its grids. */
  id?: string;
  canvasElement?: HTMLElement;
  globals?: Record<string, unknown>;
  /** 'docs' on a docs page, which shows the description itself. */
  viewMode?: string;
  parameters?: { docs?: { description?: { story?: string } } };
}

export interface Scope {
  /** The story's root element, returned to Storybook. */
  root: HTMLElement;
  /** Creates a grid in a new box (in `parent`, default the root) and destroys it on cleanup. */
  grid<T = RowData>(
    options: GridOptions<T>,
    box?: { height?: number; parent?: HTMLElement },
  ): Grid<T>;
  /**
   * Creates a workbook (a grid per sheet, tabs under them) in a new box, with the toolbar's
   * theme and language on every sheet, and destroys it on cleanup.
   */
  workbook(options: WorkbookOptions, box?: { height?: number }): Workbook;
  /**
   * Creates a chart without a grid (`createChart`) in a new box (in `parent`, default the
   * root), with the toolbar's theme and language, and destroys it on cleanup.
   */
  chart<R = RowData>(
    options: ChartOptions<R>,
    box?: { height?: number; parent?: HTMLElement },
  ): ChartHandle<R>;
  /**
   * Creates an event calendar (`createCalendar`) in a new box, with the toolbar's theme and
   * language, and destroys it on cleanup. The direction comes from the story's root.
   */
  calendar<E extends CalendarEvent = CalendarEvent>(
    options: EventCalendarOptions<E>,
    box?: { height?: number; parent?: HTMLElement },
  ): EventCalendarHandle<E>;
  /**
   * Creates a Kanban board (`createKanban`) in a new box (in `parent`, default the root), with
   * the toolbar's theme and language, and destroys it on cleanup. The direction comes from the
   * story's root, which the board follows.
   */
  kanban<R = RowData>(
    options: KanbanOptions<R>,
    box?: { height?: number; parent?: HTMLElement },
  ): KanbanHandle<R>;
  /** A row of buttons and inputs above the grid. */
  toolbar(): HTMLElement;
  /** A line of explanation for the mode the controls picked, under the story's description. */
  note(text: string): void;
  /** A button in `bar`. */
  button(bar: HTMLElement, label: string, onClick: () => void): HTMLButtonElement;
  /** Two or more boxes side by side. */
  columns(): HTMLElement;
  /** A line in the story's log panel, newest on top. */
  log(text: string): void;
  /** Runs `fn` when the story is torn down. */
  onCleanup(fn: () => void): void;
  /** setInterval, cleared on cleanup. */
  every(ms: number, fn: () => void): void;
}

const cleanups = new Map<unknown, () => void>();
const FALLBACK_KEY = Symbol('no-canvas');

/** Tears down what the story rendered into `canvas` (grids, timers, channels). */
export function cleanupStory(canvas?: unknown): void {
  const key = canvas ?? FALLBACK_KEY;
  const fn = cleanups.get(key);
  cleanups.delete(key);
  fn?.();
}

/** Tears down every story still mounted. */
export function cleanupAll(): void {
  for (const key of [...cleanups.keys()]) cleanupStory(key);
}

/** Number of stories still mounted (for tests). */
export function mountedCount(): number {
  return cleanups.size;
}

/** The theme picked in the toolbar ("Grid theme"), as grid root classes. */
export function globalTheme(ctx?: StoryCtx): string {
  const t = ctx?.globals?.gridTheme;
  return typeof t === 'string' ? t : '';
}

/** The built-in translations, by the code picked in the toolbar ("Language"). */
export const LOCALES: Record<string, { text?: LocaleText; locale: string; name: string }> = {
  en: { locale: 'en-US', name: 'English' },
  vi: { text: vi.vi, locale: vi.locale, name: 'Tiếng Việt' },
  ja: { text: ja.ja, locale: ja.locale, name: '日本語' },
  zh: { text: zh.zh, locale: zh.locale, name: '中文' },
  ko: { text: ko.ko, locale: ko.locale, name: '한국어' },
  fr: { text: fr.fr, locale: fr.locale, name: 'Français' },
  de: { text: de.de, locale: de.locale, name: 'Deutsch' },
  es: { text: es.es, locale: es.locale, name: 'Español' },
  'pt-BR': { text: ptBR.ptBR, locale: ptBR.locale, name: 'Português (Brasil)' },
  it: { text: itLocale.it, locale: itLocale.locale, name: 'Italiano' },
  nl: { text: nl.nl, locale: nl.locale, name: 'Nederlands' },
  pl: { text: pl.pl, locale: pl.locale, name: 'Polski' },
  ru: { text: ru.ru, locale: ru.locale, name: 'Русский' },
  tr: { text: tr.tr, locale: tr.locale, name: 'Türkçe' },
  id: { text: id.id, locale: id.locale, name: 'Bahasa Indonesia' },
  th: { text: th.th, locale: th.locale, name: 'ไทย' },
};

/**
 * The options the toolbar adds to every grid: the language and the direction. A story's own
 * options win, so a story about a fixed locale keeps it.
 */
export function globalOptions(ctx?: StoryCtx): Partial<GridOptions<any>> {
  const out: Partial<GridOptions<any>> = {};
  const lang = LOCALES[String(ctx?.globals?.gridLocale ?? 'en')];
  if (lang && lang.text) {
    out.localeText = lang.text;
    out.locale = lang.locale;
  }
  if (ctx?.globals?.gridDir === 'rtl') out.rtl = true;
  return out;
}

// ------------------------------------------------------------------ docs source

/** The options of the grids each story created last, by story id. */
const sources = new Map<string, Array<GridOptions<any>>>();

/**
 * The code that creates the story's grids with the options they got, for the docs "Show code"
 * panel: it follows the controls, unlike the story file, which branches on every control.
 */
export function gridSource(id: string | undefined): string | undefined {
  const list = id ? sources.get(id) : undefined;
  if (!list?.length) return undefined;
  return list
    .map(
      (o, i) =>
        `const ${list.length > 1 ? `grid${i + 1}` : 'grid'} = createGrid(container, ${toSource(o, '', 'options')});`,
    )
    .join('\n\n');
}

const IDENT = /^[A-Za-z_$][\w$]*$/;

/** `value` as readable TypeScript: big data summarised, functions as written. */
export function toSource(value: unknown, indent = '', key = '', depth = 0): string {
  const next = `${indent}  `;
  if (value === undefined) return 'undefined';
  if (value === null || typeof value === 'number' || typeof value === 'boolean')
    return String(value);
  if (typeof value === 'string') return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  if (typeof value === 'function') {
    const text = value.toString();
    return text.startsWith('function') || text.includes('=>') ? text : `function ${text}`;
  }
  if (value instanceof RegExp) return value.toString();
  if (value instanceof Date) return `new Date('${value.toISOString()}')`;
  if (key === 'rowData' && Array.isArray(value)) return `rows /* ${value.length} rows */`;
  if (key === 'localeText') return 'localeText /* from gridnova/locales/<code> */';
  if (typeof value !== 'object') return String(value);
  if (depth > 6) return '/* … */';
  if (Array.isArray(value)) {
    if (!value.length) return '[]';
    if (value.length > 24) return `[/* ${value.length} items */]`;
    const items = value.map((v) => toSource(v, next, '', depth + 1));
    const flat = `[${items.join(', ')}]`;
    if (flat.length < 70 && !flat.includes('\n')) return flat;
    return `[\n${items.map((i) => `${next}${i},`).join('\n')}\n${indent}]`;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null)
    return `/* ${(proto?.constructor?.name as string | undefined) ?? 'object'} */`;
  const entries = Object.entries(value).filter(([, v]) => v !== undefined);
  if (!entries.length) return '{}';
  if (entries.length > 30) return `{ /* ${entries.length} keys */ }`;
  const parts = entries.map(
    ([k, v]) => `${IDENT.test(k) ? k : `'${k}'`}: ${toSource(v, next, k, depth + 1)}`,
  );
  const flat = `{ ${parts.join(', ')} }`;
  if (flat.length < 70 && !flat.includes('\n')) return flat;
  return `{\n${parts.map((p) => `${next}${p},`).join('\n')}\n${indent}}`;
}

/**
 * Builds a story. The root goes into the canvas at once, so grids are created attached and can
 * measure themselves; a re-render (new args) tears down the previous one first.
 */
export function mount(ctx: StoryCtx | undefined, build: (s: Scope) => void): HTMLElement {
  const key = ctx?.canvasElement ?? FALLBACK_KEY;
  cleanupStory(key);
  const fns: Array<() => void> = [];
  const root = document.createElement('div');
  root.className = 'sb-story';
  const theme = globalTheme(ctx);
  if (/\bgn-theme-dark\b/.test(theme)) root.classList.add('sb-dark');
  const extra = globalOptions(ctx);
  // a right-to-left page, as an Arabic or Hebrew one would be
  if (extra.rtl) root.dir = 'rtl';
  const created: Array<GridOptions<any>> = [];
  if (ctx?.id) sources.set(ctx.id, created);
  const hint = ctx?.viewMode === 'docs' ? undefined : ctx?.parameters?.docs?.description?.story;
  if (hint) {
    const p = document.createElement('p');
    p.className = 'sb-hint';
    p.textContent = hint;
    root.appendChild(p);
  }
  if (ctx?.canvasElement) {
    ctx.canvasElement.innerHTML = '';
    ctx.canvasElement.appendChild(root);
  }
  let logBox: HTMLElement | null = null;

  const scope: Scope = {
    root,
    grid<T = RowData>(
      options: GridOptions<T>,
      box: { height?: number; parent?: HTMLElement } = {},
    ) {
      const host = document.createElement('div');
      host.className = 'sb-grid';
      host.style.height = `${box.height ?? 420}px`;
      (box.parent ?? root).appendChild(host);
      const themes = [theme, options.theme].filter(Boolean).join(' ');
      // stories write `option: flag || undefined` for "the default": leave those keys out, as
      // createGrid lays the options over its defaults and an undefined would replace one
      const full = Object.fromEntries(
        Object.entries({ ...extra, ...options, theme: themes || undefined }).filter(
          ([, v]) => v !== undefined,
        ),
      ) as unknown as GridOptions<T>;
      created.push(full);
      const grid = createGrid<T>(host, full);
      fns.push(() => grid.destroy());
      return grid;
    },
    workbook(options, box = {}) {
      const host = document.createElement('div');
      host.className = 'sb-grid';
      host.style.height = `${box.height ?? 420}px`;
      root.appendChild(host);
      const withGlobals = (o: GridOptions<any>): GridOptions<any> => {
        const themes = [theme, o.theme].filter(Boolean).join(' ');
        const full = Object.fromEntries(
          Object.entries({ ...extra, ...o, theme: themes || undefined }).filter(
            ([, v]) => v !== undefined,
          ),
        ) as unknown as GridOptions<any>;
        created.push(full);
        return full;
      };
      const book = createWorkbook(host, {
        localeText: extra.localeText,
        ...options,
        sheets: options.sheets.map((sheet) => ({ ...sheet, options: withGlobals(sheet.options) })),
        newSheet:
          options.newSheet &&
          ((name) => {
            const o = options.newSheet!(name);
            return o ? withGlobals(o) : null;
          }),
      });
      fns.push(() => book.destroy());
      return book;
    },
    chart<R = RowData>(
      options: ChartOptions<R>,
      box: { height?: number; parent?: HTMLElement } = {},
    ) {
      const host = document.createElement('div');
      host.className = 'sb-chart';
      host.style.height = `${box.height ?? 320}px`;
      (box.parent ?? root).appendChild(host);
      const themes = [theme, options.theme].filter(Boolean).join(' ');
      // the toolbar's language and theme, under the story's own (as for grids); the direction
      // comes from the story's root, which the chart's head follows
      const chart = createChart<R>(host, {
        locale: extra.locale,
        localeText: extra.localeText,
        ...options,
        theme: themes || undefined,
      });
      fns.push(() => chart.destroy());
      return chart;
    },
    calendar<E extends CalendarEvent = CalendarEvent>(
      options: EventCalendarOptions<E>,
      box: { height?: number; parent?: HTMLElement } = {},
    ) {
      const host = document.createElement('div');
      host.className = 'sb-calendar';
      host.style.height = `${box.height ?? 560}px`;
      (box.parent ?? root).appendChild(host);
      const themes = [theme, options.theme].filter(Boolean).join(' ');
      const calendar = createCalendar<E>(host, {
        locale: extra.locale,
        localeText: extra.localeText,
        ...options,
        theme: themes || undefined,
      });
      fns.push(() => calendar.destroy());
      return calendar;
    },
    kanban<R = RowData>(
      options: KanbanOptions<R>,
      box: { height?: number; parent?: HTMLElement } = {},
    ) {
      const host = document.createElement('div');
      host.className = 'sb-kanban';
      host.style.height = `${box.height ?? 460}px`;
      (box.parent ?? root).appendChild(host);
      const themes = [theme, options.theme].filter(Boolean).join(' ');
      const board = createKanban<R>(host, {
        locale: extra.locale,
        localeText: extra.localeText,
        ...options,
        theme: themes || undefined,
      });
      fns.push(() => board.destroy());
      return board;
    },
    note(text) {
      const p = document.createElement('p');
      p.className = 'sb-hint sb-mode';
      p.textContent = text;
      root.appendChild(p);
    },
    toolbar() {
      const bar = document.createElement('div');
      bar.className = 'sb-toolbar';
      root.appendChild(bar);
      return bar;
    },
    button(bar, label, onClick) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.addEventListener('click', onClick);
      bar.appendChild(b);
      return b;
    },
    columns() {
      const el = document.createElement('div');
      el.className = 'sb-columns';
      root.appendChild(el);
      return el;
    },
    log(text) {
      if (!logBox) {
        logBox = document.createElement('div');
        logBox.className = 'sb-log';
        logBox.setAttribute('role', 'log');
        root.appendChild(logBox);
      }
      const line = document.createElement('div');
      line.textContent = `${new Date().toLocaleTimeString()}  ${text}`;
      logBox.prepend(line);
      while (logBox.childElementCount > 50) logBox.lastElementChild!.remove();
    },
    onCleanup(fn) {
      fns.push(fn);
    },
    every(ms, fn) {
      const id = setInterval(fn, ms);
      fns.push(() => clearInterval(id));
    },
  };

  cleanups.set(key, () => {
    for (const fn of fns.reverse()) {
      try {
        fn();
      } catch (e) {
        console.error(e);
      }
    }
    root.remove();
  });
  build(scope);
  return root;
}

/** `parameters` with a description shown above the story and on its docs page. */
export function describe(text: string): { docs: { description: { story: string } } } {
  return { docs: { description: { story: text } } };
}

// ------------------------------------------------------------------ demo data

export type Row = Record<string, any>;

const pick = <T>(list: readonly T[], i: number): T => list[i % list.length]!;
export const REGIONS = ['North', 'South', 'East', 'West'];
export const PRODUCTS = ['Laptop', 'Phone', 'Tablet', 'Monitor', 'Keyboard', 'Mouse', 'Headset'];
export const OWNERS = ['An', 'Binh', 'Chi', 'Dung', 'Giang', 'Ha', 'Khoa', 'Linh', 'Minh', 'Nam'];
export const STATUSES = [
  { value: 'new', label: 'New' },
  { value: 'paid', label: 'Paid' },
  { value: 'shipped', label: 'Shipped' },
  { value: 'cancelled', label: 'Cancelled' },
];
export const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/** A repeatable random number generator. */
export function seeded(seed = 7): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** `n` orders, the same every time. */
export function makeOrders(n: number): Row[] {
  const rnd = seeded();
  const rows: Row[] = [];
  for (let i = 1; i <= n; i++) {
    const d = new Date(2026, Math.floor(rnd() * 12), 1 + Math.floor(rnd() * 28));
    rows.push({
      id: i,
      code: `SO-${String(i).padStart(6, '0')}`,
      customer: `${pick(OWNERS, Math.floor(rnd() * 97))} ${pick(['Co.', 'Ltd', 'JSC', 'Group'], i)}`,
      region: pick(REGIONS, Math.floor(rnd() * 4)),
      product: pick(PRODUCTS, Math.floor(rnd() * 7)),
      qty: 1 + Math.floor(rnd() * 20),
      price: Math.round(rnd() * 2000 * 100) / 100,
      date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
      month: MONTHS[d.getMonth()],
      status: pick(STATUSES, Math.floor(rnd() * 4)).value,
      vip: rnd() > 0.8,
      note: '',
    });
  }
  return rows;
}

/** Twelve monthly figures for a sparkline, the same every time for one id. */
export function monthlyTrend(id: number): number[] {
  let v = 20 + (id % 30);
  return MONTHS.map((_, m) => {
    v = Math.max(0, v + (((id * 31 + m * 17) % 21) - 9));
    return v;
  });
}

/** Lines of an order, for master–detail. */
export function orderLines(order: Row): Row[] {
  const count = 1 + (order.id % 4);
  return Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    sku: `${pick(PRODUCTS, order.id + i)
      .toUpperCase()
      .slice(0, 3)}-${100 + ((order.id * 7 + i * 13) % 900)}`,
    product: pick(PRODUCTS, order.id + i),
    qty: 1 + ((order.id + i * 3) % 6),
    price: ((order.id * 37 + i * 101) % 1500) + 49,
  }));
}

/** A small org chart with nested `children`. */
export function makeTree(): Row[] {
  return [
    {
      id: 1,
      name: 'Company',
      budget: null,
      children: [
        {
          id: 2,
          name: 'Engineering',
          budget: null,
          children: [
            { id: 3, name: 'Platform', budget: 420000 },
            { id: 4, name: 'Web', budget: 310000 },
            { id: 5, name: 'Mobile', budget: 280000 },
          ],
        },
        {
          id: 6,
          name: 'Sales',
          budget: null,
          children: [
            { id: 7, name: 'APAC', budget: 190000 },
            { id: 8, name: 'EMEA', budget: 220000 },
          ],
        },
        { id: 9, name: 'Finance', budget: 120000 },
      ],
    },
  ];
}

export const money: Intl.NumberFormatOptions = {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
};

/** The columns of the orders from makeOrders. */
export const orderColumns: ColumnDef<Row>[] = [
  { field: 'code', header: 'Order', width: 120 },
  { field: 'customer', header: 'Customer', width: 160 },
  { field: 'region', header: 'Region', width: 100, type: 'select', options: REGIONS },
  { field: 'product', header: 'Product', width: 120, type: 'select', options: PRODUCTS },
  { field: 'qty', header: 'Qty', width: 80, type: 'number', aggregate: 'sum' },
  { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
  { field: 'date', header: 'Date', width: 120, type: 'date' },
  { field: 'status', header: 'Status', width: 110, type: 'select', options: STATUSES },
  { field: 'vip', header: 'VIP', width: 70, type: 'boolean' },
];

/** `columns` without the ones whose field is in `drop`. */
export function withoutFields(columns: ColumnDef<Row>[], ...drop: string[]): ColumnDef<Row>[] {
  return columns.filter((c) => !('field' in c) || !drop.includes(String(c.field)));
}

/**
 * Story `parameters`: a description and, for the smoke test, other args to render the story
 * with (the modes its default args do not show).
 */
export function params(
  text: string,
  variants: Array<Record<string, unknown>> = [],
): { docs: { description: { story: string } }; variants: Array<Record<string, unknown>> } {
  return { ...describe(text), variants };
}

/** A select box in `bar` that calls `onChange` with the value picked. */
export function select(
  bar: HTMLElement,
  label: string,
  options: string[],
  onChange: (value: string) => void,
): HTMLSelectElement {
  const el = document.createElement('select');
  el.setAttribute('aria-label', label);
  for (const o of options) el.add(new Option(o, o));
  el.addEventListener('change', () => onChange(el.value));
  bar.appendChild(el);
  return el;
}

/** Resolves after `ms`, or rejects when `signal` aborts. */
export function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const id = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(id);
      reject(signal.reason);
    });
  });
}
