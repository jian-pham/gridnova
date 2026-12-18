<script lang="ts" generics="T = RowData">
  import { getAllContexts, mount, onMount, unmount } from 'svelte';
  import {
    createGrid,
    GRID_EVENTS,
    type CellRendererResult,
    type Grid,
    type GridOptions,
    type RowData,
  } from 'gridnova';
  import { isCell, type GridNovaProps } from './types';
  import { convertIcons } from './icons';

  let {
    api = $bindable(null),
    class: className = undefined,
    style = undefined,
    ...rest
  }: GridNovaProps<T> = $props();

  /** Options that can only be set when the grid is created. */
  const CREATE_ONLY = new Set(['plugins']);
  const isEventProp = (key: string) => /^on[A-Z]/.test(key) && key !== 'onSave';
  const handlerName = (event: string) => `on${event[0].toUpperCase()}${event.slice(1)}`;

  function pickOptions(props: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(props)) if (!isEventProp(k)) out[k] = v;
    // Svelte components as icons: drawn once into markup the core can copy
    if (out.icons) out.icons = convertIcons(out.icons as GridNovaProps<T>['icons']);
    return out;
  }

  // read during init: contexts set by the parents, handed to components mounted in cells
  const contexts = getAllContexts();

  /** The component in each cell element and its (reactive) props, for updates in place. */
  const mounted = new WeakMap<HTMLElement, { component: unknown; props: Record<string, unknown> }>();

  const adaptContent = (out: unknown): CellRendererResult => {
    if (!isCell(out)) return out as CellRendererResult;
    return {
      mount: (el) => {
        const props = $state({ ...out.props });
        const instance = mount(out.component, { target: el, props, context: contexts });
        mounted.set(el, { component: out.component, props });
        return () => {
          mounted.delete(el);
          void unmount(instance);
        };
      },
      // the same component in the cell: new props, the component keeps its state
      update: (el) => {
        const m = mounted.get(el);
        if (!m || m.component !== out.component) return false;
        for (const k of Object.keys(m.props)) if (!(k in out.props)) delete m.props[k];
        Object.assign(m.props, out.props);
        return true;
      },
    };
  };

  let host: HTMLDivElement;
  let grid: Grid<T> | null = null;
  /** What the grid was last given, to send only what changed. */
  let applied: Record<string, unknown> = {};

  // onMount does not run during SSR: the grid is only created in the browser
  onMount(() => {
    const options = pickOptions(rest as Record<string, unknown>);
    const g = createGrid<T>(host, {
      ...(options as unknown as GridOptions<T>),
      adaptContent,
    });
    grid = g;
    applied = options;
    api = g;
    // every event goes to the current handler prop, so handlers can change freely
    const offs = GRID_EVENTS.map((name) =>
      g.on(name, (payload: unknown) => {
        const fn = (rest as Record<string, unknown>)[handlerName(name)];
        if (typeof fn === 'function') fn(payload);
      }),
    );
    return () => {
      offs.forEach((off) => off());
      g.destroy();
      grid = null;
    };
  });

  // push changed props into the grid
  $effect(() => {
    const next = pickOptions(rest as Record<string, unknown>);
    if (!grid) return;
    const changed: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(next)) {
      if (applied[k] === v || CREATE_ONLY.has(k)) continue;
      if (k === 'columns') grid.setColumns(v as GridOptions<T>['columns']);
      else if (k === 'rowData') grid.setRowData((v as T[]) ?? []);
      else changed[k] = v;
    }
    applied = next;
    if (Object.keys(changed).length) grid.setOptions(changed);
  });
</script>

<!-- sized by gridnova.css (.gn-host), not a style attribute: a strict CSP refuses those -->
<div bind:this={host} class={className ? `gn-host ${className}` : 'gn-host'} {style}></div>
