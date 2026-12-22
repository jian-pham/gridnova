import {
  createElement,
  forwardRef,
  isValidElement,
  useState,
  useSyncExternalStore,
  useEffect,
  useImperativeHandle,
  useRef,
  type ComponentType,
  type CSSProperties,
  type ForwardedRef,
  type ReactNode,
  type ReactElement,
  type RefAttributes,
} from 'react';
import {
  createChart,
  createGrid,
  GRID_EVENTS,
  type ChartHandle,
  type ChartOptions,
  type Grid,
  type GridEvents,
  type GridIconName,
  type CellParams,
  type CellRendererResult,
  type Column,
  type ColumnDef,
  type DetailParams,
  type GridOptions,
  type IconSpec,
  type RowData,
} from 'gridnova';
import { createPortal } from 'react-dom';
import { renderToStaticMarkup } from 'react-dom/server';

export * from 'gridnova';

/** `onCellValueChanged`, `onSaveEnd`, … one prop per grid event. */
export type GridEventProps<T> = {
  [K in keyof GridEvents<T> as `on${Capitalize<K & string>}`]?: (event: GridEvents<T>[K]) => void;
};

/**
 * An icon for the `icons` prop: anything the core takes (SVG / HTML string, element),
 * or a React icon: an element (`<ArrowUp size={14} />`) or a component (`ArrowUp`),
 * e.g. from lucide-react, @tabler/icons-react, heroicons or an SVG imported with svgr.
 * Components are rendered once to markup, so they should not depend on state.
 */
export type ReactIconSpec = Exclude<IconSpec, () => Node> | ReactNode | ComponentType;

/**
 * A column whose `renderer` / `headerRenderer` may also return React content (JSX).
 * The content is rendered through a portal inside `<GridNova>`, so it sees your context
 * providers (theme, router, store, i18n).
 */
export type ReactColumnDef<T = RowData> = Omit<
  ColumnDef<T>,
  'renderer' | 'headerRenderer' | 'children'
> & {
  renderer?: string | ((params: CellParams<T>) => CellRendererResult | ReactNode);
  headerRenderer?: (column: Column<T>) => CellRendererResult | ReactNode;
  children?: ReactColumnDef<T>[];
};

export type GridNovaProps<T = RowData> = Omit<
  GridOptions<T>,
  'icons' | 'columns' | 'detailRenderer'
> &
  GridEventProps<T> & {
    columns: ReactColumnDef<T>[];
    /** Master–detail panel content; may be JSX, rendered through a portal like cells. */
    detailRenderer?: (params: DetailParams<T>) => CellRendererResult | ReactNode;
    icons?: Partial<Record<GridIconName, ReactIconSpec>>;
    className?: string;
    style?: CSSProperties;
  };

/** React icon → markup the core can draw. Strings and DOM elements pass through. */
function toIconSpec(icon: ReactIconSpec): IconSpec | undefined {
  if (icon === null || icon === undefined || typeof icon === 'boolean') return undefined;
  if (typeof icon === 'string' || (typeof Element !== 'undefined' && icon instanceof Element)) {
    return icon as IconSpec;
  }
  if (isValidElement(icon)) return renderToStaticMarkup(icon);
  // function components, and forwardRef / memo objects (what most icon packages export)
  if (typeof icon === 'function' || (typeof icon === 'object' && '$typeof' in icon)) {
    return renderToStaticMarkup(createElement(icon as ComponentType));
  }
  return String(icon);
}

/** React content mounted into grid cells, rendered as portals by `<PortalHost>`. */
class PortalStore {
  private items = new Map<number, { el: HTMLElement; node: ReactNode }>();
  /** The portal shown in each element, so a pushed value can update it in place. */
  private byEl = new WeakMap<HTMLElement, number>();
  private snapshot: Array<[number, { el: HTMLElement; node: ReactNode }]> = [];
  private listeners = new Set<() => void>();
  private seq = 0;
  private scheduled = false;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = () => this.snapshot;

  /** What `adaptContent` hands the grid for a piece of React content. */
  content(node: ReactNode): CellRendererResult {
    return {
      mount: (el) => {
        const id = ++this.seq;
        this.items.set(id, { el, node });
        this.byEl.set(el, id);
        this.changed();
        return () => {
          this.items.delete(id);
          this.changed();
        };
      },
      // the same portal renders the new content: React reconciles, state and focus stay
      update: (el) => {
        const id = this.byEl.get(el);
        const item = id === undefined ? undefined : this.items.get(id);
        if (!item) return false;
        item.node = node;
        this.changed();
        return true;
      },
    };
  }

  /** Cells come and go many times per scroll frame: publish once per microtask. */
  private changed(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      this.snapshot = [...this.items];
      this.listeners.forEach((fn) => fn());
    });
  }
}

/** True for what React renders but the grid core does not know: elements, fragments, arrays. */
function isReactContent(out: unknown): boolean {
  return isValidElement(out) || Array.isArray(out);
}

function PortalHost({ store }: { store: PortalStore }) {
  const items = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  return <>{items.map(([id, { el, node }]) => createPortal(node, el, String(id)))}</>;
}

/** Converted icons, kept per `icons` object so a stable prop is converted once. */
const iconCache = new WeakMap<object, GridOptions['icons']>();

function convertIcons(icons: GridNovaProps['icons']): GridOptions['icons'] {
  if (!icons) return undefined;
  let out = iconCache.get(icons);
  if (!out) {
    out = {};
    for (const [name, icon] of Object.entries(icons)) {
      const spec = toIconSpec(icon as ReactIconSpec);
      if (spec !== undefined) out[name as GridIconName] = spec;
    }
    iconCache.set(icons, out);
  }
  return out;
}

/** Same icons, even if the `icons` object (or its JSX) was created again this render. */
function sameIcons(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const ka = Object.keys(a as object);
  const kb = Object.keys(b as object);
  return (
    ka.length === kb.length &&
    ka.every((k) => (a as Record<string, unknown>)[k] === (b as Record<string, unknown>)[k])
  );
}

const isEventProp = (key: string) => /^on[A-Z]/.test(key) && key !== 'onSave';
const handlerName = (event: string) => `on${event[0].toUpperCase()}${event.slice(1)}`;
/** Options that can only be set when the grid is created. */
const CREATE_ONLY = new Set(['plugins']);

function GridNovaInner<T = RowData>(props: GridNovaProps<T>, ref: ForwardedRef<Grid<T> | null>) {
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<Grid<T> | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const applied = useRef<Record<string, unknown>>({});
  const [portals] = useState(() => new PortalStore());

  useImperativeHandle(ref, () => api.current as Grid<T>, []);

  // create once
  useEffect(() => {
    const options = pickOptions(latest.current);
    // renderers may return JSX: mount it as a portal into the cell
    options.adaptContent = (out) =>
      isReactContent(out) ? portals.content(out as ReactNode) : (out as CellRendererResult);
    const grid = createGrid<T>(host.current!, options);
    api.current = grid;
    applied.current = { ...options };
    // every event goes to the latest handler prop, so handlers can change freely
    const offs = GRID_EVENTS.map((name) =>
      grid.on(name as keyof GridEvents<T>, (payload: unknown) => {
        const fn = (latest.current as unknown as Record<string, unknown>)[handlerName(name)];
        if (typeof fn === 'function') fn(payload);
      }),
    );
    if (typeof ref === 'function') ref(grid);
    else if (ref) ref.current = grid;
    return () => {
      offs.forEach((off) => off());
      grid.destroy();
      api.current = null;
    };
  }, []);

  // push changed props into the grid
  useEffect(() => {
    const grid = api.current;
    if (!grid) return;
    const next = pickOptions(props) as unknown as Record<string, unknown>;
    const prev = applied.current;
    const changed: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(next)) {
      if (prev[k] === v || CREATE_ONLY.has(k)) continue;
      if (k === 'icons' && sameIcons(prev[k], v)) continue;
      if (k === 'adaptContent') continue;
      if (k === 'columns') grid.setColumns(v as GridOptions<T>['columns']);
      else if (k === 'rowData') grid.setRowData((v as T[]) ?? []);
      else changed[k] = v;
    }
    if (Object.keys(changed).length) grid.setOptions(changed);
    applied.current = next;
  });

  return (
    <>
      <div
        ref={host}
        // the size comes from gridnova.css (.gn-host), not a style attribute: server-rendered
        // markup then passes a strict Content Security Policy
        className={props.className ? `gn-host ${props.className}` : 'gn-host'}
        style={props.style}
      />
      <PortalHost store={portals} />
    </>
  );
}

function pickOptions<T>(props: GridNovaProps<T>): GridOptions<T> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(props)) {
    if (k === 'className' || k === 'style' || isEventProp(k)) continue;
    out[k] = k === 'icons' ? convertIcons(v as GridNovaProps['icons']) : v;
  }
  return out as unknown as GridOptions<T>;
}

/**
 * React component for gridnova. Options are props, events are `on…` props, and `ref`
 * gives the full grid API (`save`, `openRowForm`, `getChanges`, …).
 *
 * Keep `columns` and `rowData` stable (useMemo / state): a new array replaces them.
 */
export const GridNova = forwardRef(GridNovaInner) as <T = RowData>(
  props: GridNovaProps<T> & RefAttributes<Grid<T> | null>,
) => ReactElement;

/** Subscribes to a grid event for the life of the component. */
export function useGridEvent<T, K extends keyof GridEvents<T>>(
  grid: Grid<T> | null | undefined,
  name: K,
  handler: (event: GridEvents<T>[K]) => void,
): void {
  const fn = useRef(handler);
  fn.current = handler;
  useEffect(() => grid?.on(name, (e) => fn.current(e)), [grid, name]);
}

export type GridNovaChartProps<R = RowData> = ChartOptions<R> & {
  className?: string;
  style?: CSSProperties;
};

function GridNovaChartInner<R = RowData>(
  props: GridNovaChartProps<R>,
  ref: ForwardedRef<ChartHandle<R> | null>,
) {
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<ChartHandle<R> | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const applied = useRef<Record<string, unknown>>({});

  useImperativeHandle(ref, () => api.current as ChartHandle<R>, []);

  // create once, in an effect: on the server the host stays an empty div
  useEffect(() => {
    const options = pickChartOptions(latest.current);
    const chart = createChart<R>(host.current!, {
      ...options,
      // always the latest handler prop, so it can change without touching the chart
      onMarkClick: (point, event) => latest.current.onMarkClick?.(point, event),
      onTypeChange: (type) => latest.current.onTypeChange?.(type),
    });
    api.current = chart;
    applied.current = { ...options };
    if (typeof ref === 'function') ref(chart);
    else if (ref) ref.current = chart;
    return () => {
      chart.destroy();
      api.current = null;
    };
  }, []);

  // push changed props into the chart: only those whose identity changed
  useEffect(() => {
    const chart = api.current;
    if (!chart) return;
    const next = pickChartOptions(props) as unknown as Record<string, unknown>;
    const prev = applied.current;
    const changed: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(next)) {
      if (prev[k] === v) continue;
      if (k === 'data') chart.setData((v as R[]) ?? []);
      else if (k === 'type') chart.setType((v as ChartHandle<R>['type']) ?? 'bar');
      else changed[k] = v;
    }
    // a prop taken away goes back to the chart's default
    for (const k of Object.keys(prev)) {
      if (k in next) continue;
      if (k === 'type') chart.setType('bar');
      else if (k !== 'data') changed[k] = undefined;
    }
    if (Object.keys(changed).length) chart.setOptions(changed);
    applied.current = next;
  });

  return <div ref={host} className={props.className} style={props.style} />;
}

function pickChartOptions<R>(props: GridNovaChartProps<R>): ChartOptions<R> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(props)) {
    // the handlers are called through `latest`: a new function each render redraws nothing
    if (k === 'className' || k === 'style' || k === 'onMarkClick' || k === 'onTypeChange') continue;
    out[k] = v;
  }
  return out as unknown as ChartOptions<R>;
}

/**
 * A chart without a grid (`createChart`). Options are props, `onMarkClick` is called on a
 * press on a mark and `onTypeChange` when the user picks another type in the head, and `ref` gives the chart (`setFormat`, `toPng`, `download`, …). The chart
 * takes the div's width, and its height (or the `height` prop, default 320px).
 *
 * Keep `data`, `series` and `format` stable (useMemo / state): a new one draws the chart again.
 */
export const GridNovaChart = forwardRef(GridNovaChartInner) as <R = RowData>(
  props: GridNovaChartProps<R> & RefAttributes<ChartHandle<R> | null>,
) => ReactElement;
