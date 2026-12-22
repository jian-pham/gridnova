import {
  cloneVNode,
  createApp,
  defineComponent,
  getCurrentInstance,
  h,
  isVNode,
  render,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
  type Component,
  type PropType,
  type VNode,
} from 'vue';
import {
  createChart,
  createGrid,
  GRID_EVENTS,
  type CellParams,
  type ChartHandle,
  type ChartOptions,
  type ChartPoint,
  type CellRendererResult,
  type Column,
  type ColumnDef,
  type DetailParams,
  type Grid,
  type GridIconName,
  type GridOptions,
  type IconSpec,
  type RowData,
} from 'gridnova';

export * from 'gridnova';

/**
 * An icon for `options.icons`: anything the core takes (SVG / HTML string, element),
 * or a Vue icon: a vnode (`h(ArrowUp, { size: 14 })`) or a component (`ArrowUp`),
 * e.g. from lucide-vue-next, @tabler/icons-vue, heroicons or an SVG component.
 * Components are rendered once to markup, so they should not depend on state.
 */
export type VueIconSpec = IconSpec | VNode | Component;

/**
 * A column whose `renderer` / `headerRenderer` may also return Vue content: a vnode
 * (`h(StatusBadge, { value: p.value })`) or an array of them. It is rendered with your
 * app's context, so global components, plugins and app-level provides work inside.
 */
export type VueColumnDef<T = RowData> = Omit<
  ColumnDef<T>,
  'renderer' | 'headerRenderer' | 'children'
> & {
  renderer?: string | ((params: CellParams<T>) => CellRendererResult | VNode | VNode[]);
  headerRenderer?: (column: Column<T>) => CellRendererResult | VNode | VNode[];
  children?: VueColumnDef<T>[];
};

type ExtraOptions = Partial<
  Omit<GridOptions<RowData>, 'columns' | 'rowData' | 'icons' | 'detailRenderer'>
> & {
  icons?: Partial<Record<GridIconName, VueIconSpec>>;
  /** Master–detail panel content; may be a vnode, rendered with your app's context. */
  detailRenderer?: (params: DetailParams<RowData>) => CellRendererResult | VNode | VNode[];
};

/** Vue icon → markup the core can draw. Strings, DOM elements and DOM factories pass through. */
function toIconSpec(icon: VueIconSpec): IconSpec {
  if (typeof icon === 'string' || (typeof Element !== 'undefined' && icon instanceof Element)) {
    return icon as IconSpec;
  }
  const vnode = isVNode(icon) ? cloneVNode(icon) : h(icon as Component);
  const el = document.createElement('div');
  const app = createApp({ render: () => vnode });
  app.mount(el);
  const html = el.innerHTML;
  app.unmount();
  return html;
}

function gridOptions(options: ExtraOptions): Partial<GridOptions<RowData>> {
  if (!options.icons) return options as Partial<GridOptions<RowData>>;
  const icons: GridOptions['icons'] = {};
  for (const [name, icon] of Object.entries(options.icons)) {
    if (icon) icons[name as GridIconName] = toIconSpec(icon);
  }
  return { ...options, icons } as Partial<GridOptions<RowData>>;
}

/**
 * Vue 3 component for gridnova.
 *
 * ```vue
 * <GridNova ref="grid" :columns="columns" :row-data="rows"
 *           :options="{ editable: true, rowNumbers: true }"
 *           @cell-value-changed="onChange" @save-end="onSaved" />
 * ```
 * The grid API is `api` on the component ref: `grid.value.api.save(...)`.
 */
export const GridNova = defineComponent({
  name: 'GridNova',
  props: {
    columns: { type: Array as PropType<VueColumnDef<RowData>[]>, required: true },
    rowData: { type: Array as PropType<RowData[]>, default: () => [] },
    /** Any other grid option. `plugins` only applies when the grid is created. */
    options: { type: Object as PropType<ExtraOptions>, default: () => ({}) },
  },
  emits: [...GRID_EVENTS],
  setup(props, { emit, expose }) {
    const host = ref<HTMLDivElement>();
    const api = shallowRef<Grid<RowData> | null>(null);
    const offs: Array<() => void> = [];
    const self = getCurrentInstance();
    const appContext = self?.appContext ?? null;
    /**
     * Mounted content sees what is provided above <GridNova>: app-level and component-level.
     * (`provides` is internal to Vue, but stable and the usual way to carry injections.)
     */
    const parentProvides = (self as unknown as { provides?: object } | null)?.provides;
    const Holder = defineComponent({
      props: { nodes: { type: Array as PropType<VNode[]>, required: true } },
      setup(holderProps) {
        const inst = getCurrentInstance() as unknown as { provides: object } | null;
        if (inst && parentProvides) inst.provides = Object.create(parentProvides);
        // a vnode can be mounted once: clone it for each cell it lands in
        return () => holderProps.nodes.map((v) => cloneVNode(v));
      },
    });

    /** Vue content from a renderer → content that mounts itself into the cell. */
    const adaptContent = (out: unknown): CellRendererResult => {
      const vnodes = Array.isArray(out) && out.some(isVNode) ? out : isVNode(out) ? [out] : null;
      if (!vnodes) return out as CellRendererResult;
      return {
        mount: (el) => {
          const vnode = h(Holder, { nodes: vnodes as VNode[] });
          vnode.appContext = appContext;
          render(vnode, el);
          return () => render(null, el);
        },
        // rendering into the same element patches what is there: component state stays
        update: (el) => {
          const vnode = h(Holder, { nodes: vnodes as VNode[] });
          vnode.appContext = appContext;
          render(vnode, el);
          return true;
        },
      };
    };

    onMounted(() => {
      const grid = createGrid<RowData>(host.value!, {
        ...gridOptions(props.options),
        adaptContent,
        columns: props.columns as ColumnDef<RowData>[],
        rowData: props.rowData,
      });
      api.value = grid;
      for (const name of GRID_EVENTS) offs.push(grid.on(name, (payload) => emit(name, payload)));
    });

    watch(
      () => props.columns,
      (c) => api.value?.setColumns(c as ColumnDef<RowData>[]),
    );
    watch(
      () => props.rowData,
      (r) => api.value?.setRowData(r ?? []),
    );
    watch(
      () => props.options,
      (o) => {
        const { plugins: _ignored, ...rest } = o;
        api.value?.setOptions(gridOptions(rest));
      },
      { deep: true },
    );

    onBeforeUnmount(() => {
      offs.forEach((off) => off());
      api.value?.destroy();
      api.value = null;
    });

    expose({ api });
    // sized by gridnova.css (.gn-host): no style attribute in server-rendered markup (strict CSP)
    return () => h('div', { ref: host, class: 'gn-host' });
  },
});

/**
 * Every chart option but `data`, `type` (props), `onMarkClick` (the `mark-click` event) and
 * `onTypeChange` (`update:type`, for `v-model:type`).
 */
export type ChartExtraOptions = Partial<
  Omit<ChartOptions<RowData>, 'data' | 'type' | 'onMarkClick' | 'onTypeChange'>
>;

/**
 * Vue 3 component for a chart without a grid (`createChart`).
 *
 * ```vue
 * <GridNovaChart ref="chart" :data="rows" type="line"
 *                :options="{ category: 'month', title: 'Sales' }"
 *                @mark-click="(point) => console.log(point.category, point.value)" />
 * ```
 * The chart handle is `api` on the component ref: `chart.value.api.download('png')`. With
 * `types` buttons in the head, `v-model:type` follows the user's pick.
 */
export const GridNovaChart = defineComponent({
  name: 'GridNovaChart',
  props: {
    data: { type: Array as PropType<RowData[]>, default: () => [] },
    type: { type: String as PropType<ChartOptions['type']>, default: undefined },
    /** Any other chart option. */
    options: { type: Object as PropType<ChartExtraOptions>, default: () => ({}) },
  },
  emits: {
    markClick: (_point: ChartPoint, _event: Event) => true,
    'update:type': (_type: NonNullable<ChartOptions['type']>) => true,
  },
  setup(props, { emit, expose }) {
    const host = ref<HTMLDivElement>();
    const chart = shallowRef<ChartHandle<RowData> | null>(null);

    // in onMounted: server rendering never gets here, the host stays an empty div
    onMounted(() => {
      chart.value = createChart<RowData>(host.value!, {
        ...props.options,
        data: props.data,
        type: props.type,
        onMarkClick: (point, event) => emit('markClick', point, event),
        onTypeChange: (t) => emit('update:type', t),
      });
    });

    watch(
      () => props.data,
      (d) => chart.value?.setData(d ?? []),
    );
    watch(
      () => props.type,
      (t) => chart.value?.setType(t ?? 'bar'),
    );
    watch(
      () => props.options,
      (o) => chart.value?.setOptions(o),
      { deep: true },
    );

    onBeforeUnmount(() => {
      chart.value?.destroy();
      chart.value = null;
    });

    expose({ api: chart });
    return () => h('div', { ref: host });
  },
});

export default GridNova;
