import { createApp, h, nextTick, ref, type App } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GridNovaChart,
  type ChartExtraOptions,
  type ChartHandle,
  type ChartPoint,
} from '../src/chart';

interface Sale {
  month: string;
  sales: number;
}

const rows: Sale[] = [
  { month: 'Jan', sales: 120 },
  { month: 'Feb', sales: 150 },
];

let host: HTMLElement;
let app: App | undefined;
afterEach(() => {
  app?.unmount();
  app = undefined;
  host?.remove();
});

function mount(onMarkClick?: (point: ChartPoint, event: Event) => void) {
  host = document.createElement('div');
  document.body.appendChild(host);
  const data = ref<Sale[]>(rows);
  const type = ref<'bar' | 'line'>('bar');
  const options = ref<ChartExtraOptions>({ category: 'month', title: 'Sales' });
  const comp = ref<{ api: ChartHandle | null }>();
  app = createApp({
    render: () =>
      h(GridNovaChart, {
        ref: comp,
        class: 'sales',
        data: data.value,
        type: type.value,
        options: options.value,
        onMarkClick,
      }),
  });
  app.mount(host);
  return { data, type, options, chart: () => comp.value!.api! };
}

const svg = () => host.querySelector('svg.gn-chart-svg')!;

describe('GridNovaChart', () => {
  it('draws a standalone chart into its div, with the handle exposed as api', () => {
    const { chart } = mount();
    expect(host.querySelector('div.sales > .gn-chart-standalone')).not.toBeNull();
    expect(svg()).not.toBeNull();
    expect(chart().getData().categories).toEqual(['Jan', 'Feb']);
    expect(chart().type).toBe('bar');
  });

  it('follows the data, type and options props', async () => {
    const { data, type, options, chart } = mount();
    data.value = [...rows, { month: 'Mar', sales: 90 }];
    await nextTick();
    expect(chart().getData().categories).toEqual(['Jan', 'Feb', 'Mar']);
    expect(svg().querySelectorAll('[data-i]')).toHaveLength(3);

    type.value = 'line';
    await nextTick();
    expect(chart().type).toBe('line');
    expect(svg().classList.contains('gn-chart-line')).toBe(true);

    options.value.title = 'Revenue';
    await nextTick();
    expect(host.querySelector('.gn-chart-title')?.textContent).toBe('Revenue');
  });

  it('emits mark-click on a press on a mark', () => {
    const onMarkClick = vi.fn();
    mount(onMarkClick);
    svg()
      .querySelectorAll('[data-i]')[1]
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onMarkClick).toHaveBeenCalledTimes(1);
    expect(onMarkClick.mock.calls[0][0]).toMatchObject({
      index: 1,
      category: 'Feb',
      field: 'sales',
      value: 150,
    });
  });

  it("v-model:type follows a type picked with the head's buttons", async () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    const type = ref<'bar' | 'line'>('bar');
    app = createApp({
      render: () =>
        h(GridNovaChart, {
          data: rows,
          type: type.value,
          'onUpdate:type': (t: 'bar' | 'line') => (type.value = t),
          options: { category: 'month', types: ['bar', 'line'] },
        }),
    });
    app.mount(host);
    host.querySelector<HTMLButtonElement>('.gn-chart-type[data-type="line"]')!.click();
    await nextTick();
    expect(type.value).toBe('line');
    expect(svg().classList.contains('gn-chart-line')).toBe(true);
  });

  it('destroys the chart on unmount', () => {
    mount();
    expect(host.querySelector('.gn-chart')).not.toBeNull();
    app!.unmount();
    app = undefined;
    expect(host.querySelector('.gn-chart')).toBeNull();
  });
});
