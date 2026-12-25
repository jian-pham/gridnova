import { flushSync, mount, unmount } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChartHandle, GridNovaChartProps } from '../src/chart';
import ChartPage from './ChartPage.svelte';

interface Sale {
  month: string;
  sales: number;
}

const rows: Sale[] = [
  { month: 'Jan', sales: 120 },
  { month: 'Feb', sales: 150 },
];

let host: HTMLElement;
let app: ReturnType<typeof mount> | null = null;
afterEach(() => {
  if (app) unmount(app);
  app = null;
  host?.remove();
});

/** Mounts the chart with reactive props, as a parent would pass them. */
function render(initial: Partial<GridNovaChartProps<Sale>>) {
  host = document.createElement('div');
  document.body.appendChild(host);
  const props = $state({
    chart: null as ChartHandle<Sale> | null,
    data: rows,
    ...initial,
  }) as GridNovaChartProps<Sale>;
  app = mount(ChartPage, { target: host, props });
  flushSync();
  return props;
}

const svg = () => host.querySelector('svg.gn-chart-svg')!;

describe('<GridNovaChart> for Svelte', () => {
  it('draws the chart and binds its handle', () => {
    const props = render({ class: 'sales' });
    expect(host.querySelector('div.sales > .gn-chart-standalone')).not.toBeNull();
    expect(svg()).not.toBeNull();
    expect(props.chart!.getData().categories).toEqual(['Jan', 'Feb']);
  });

  it('follows data, type and other prop changes', () => {
    const props = render({});
    props.data = [...rows, { month: 'Mar', sales: 90 }];
    flushSync();
    expect(props.chart!.getData().categories).toEqual(['Jan', 'Feb', 'Mar']);
    props.type = 'line';
    flushSync();
    expect(props.chart!.type).toBe('line');
    expect(svg().classList.contains('gn-chart-line')).toBe(true);
    props.title = 'Sales';
    flushSync();
    expect(host.querySelector('.gn-chart-title')!.textContent).toBe('Sales');
  });

  it('calls the current onMarkClick prop for a press on a mark', () => {
    const first = vi.fn();
    const second = vi.fn();
    const props = render({ onMarkClick: first });
    svg()
      .querySelectorAll('[data-i]')[1]
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(first).toHaveBeenCalledOnce();
    expect(first.mock.calls[0][0]).toMatchObject({ category: 'Feb', value: 150 });
    props.onMarkClick = second;
    flushSync();
    svg()
      .querySelectorAll('[data-i]')[0]
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(second).toHaveBeenCalledOnce();
    expect(first).toHaveBeenCalledOnce();
  });

  it('a type picked in the head updates bind:type and calls onTypeChange', () => {
    const onTypeChange = vi.fn();
    const props = render({ types: ['bar', 'line'], type: 'bar', onTypeChange });
    host.querySelector<HTMLButtonElement>('.gn-chart-type[data-type="line"]')!.click();
    flushSync();
    expect(onTypeChange).toHaveBeenCalledExactlyOnceWith('line');
    expect(props.type).toBe('line');
    expect(props.chart!.type).toBe('line');
    // and back from the parent
    props.type = 'bar';
    flushSync();
    expect(props.chart!.type).toBe('bar');
    expect(onTypeChange).toHaveBeenCalledOnce();
  });

  it('takes the chart out when unmounted', () => {
    const props = render({});
    expect(host.querySelector('.gn-chart')).not.toBeNull();
    unmount(app!);
    app = null;
    expect(host.querySelector('.gn-chart')).toBeNull();
    expect(props.chart).toBeNull();
  });
});
