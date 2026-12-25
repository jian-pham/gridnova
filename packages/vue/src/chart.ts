// gridnova-vue/chart: the chart component. An entry of its own, so that an app without charts
// does not need gridnova-charts.
import {
  defineComponent,
  h,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
  type PropType,
} from 'vue';
import type { RowData } from 'gridnova';
import { createChart, type ChartHandle, type ChartOptions, type ChartPoint } from 'gridnova-charts';

export * from 'gridnova-charts';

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

export default GridNovaChart;
