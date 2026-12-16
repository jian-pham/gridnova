/**
 * Shared helpers for the stories: a scope that creates grids and tears them down when the story
 * goes away, small toolbar and log widgets, and demo data. Stories stay self-contained otherwise.
 */
import { createGrid, type Grid, type GridOptions, type RowData } from 'gridnova';

/** The parts of Storybook's story context the helpers read. Tests pass a plain object. */
export interface StoryCtx {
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
  /** A row of buttons and inputs above the grid. */
  toolbar(): HTMLElement;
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
      const grid = createGrid<T>(host, { ...options, theme: themes || undefined });
      fns.push(() => grid.destroy());
      return grid;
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
