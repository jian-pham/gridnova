import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  defineChart,
  GridNovaChartElement,
  type GridNovaMarkClickDetail,
  type GridNovaTypeChangeDetail,
} from '../src/chart';

interface Sale {
  month: string;
  sales: number;
}

const rows: Sale[] = [
  { month: 'Jan', sales: 120 },
  { month: 'Feb', sales: 150 },
];

defineChart();

let el: GridNovaChartElement<Sale>;
afterEach(() => el?.remove());

const flush = () => new Promise<void>((r) => queueMicrotask(r));
const svg = () => el.querySelector('svg.gn-chart-svg')!;

function make(attrs: Record<string, string> = {}): GridNovaChartElement<Sale> {
  el = document.createElement('gridnova-chart') as unknown as GridNovaChartElement<Sale>;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.data = rows;
  document.body.appendChild(el);
  return el;
}

describe('<gridnova-chart>', () => {
  it('draws the chart in the light DOM and exposes its handle', () => {
    make();
    expect(el.querySelector('.gn-chart-standalone')).not.toBeNull();
    expect(svg()).not.toBeNull();
    expect(el.chart!.getData().categories).toEqual(['Jan', 'Feb']);
    expect(getComputedStyle(el).display).toBe('block');
    // no height of its own: the chart's default
    expect(el.style.height).toBe('320px');
  });

  it('draws again for new data, options and attributes', () => {
    make({ type: 'line', 'chart-title': 'Sales', height: '200' });
    expect(el.chart!.type).toBe('line');
    expect(el.querySelector('.gn-chart-title')!.textContent).toBe('Sales');
    expect(el.style.height).toBe('200px');

    el.data = [...rows, { month: 'Mar', sales: 90 }];
    expect(el.chart!.getData().categories).toEqual(['Jan', 'Feb', 'Mar']);

    el.setAttribute('type', 'area');
    expect(el.chart!.type).toBe('area');
    expect(svg().classList.contains('gn-chart-area')).toBe(true);

    const set = vi.spyOn(el.chart!, 'setOptions');
    el.options = { theme: 'gn-theme-dark' };
    expect(set).toHaveBeenLastCalledWith({ theme: 'gn-theme-dark' });
    expect(el.querySelector('.gn-chart')!.classList.contains('gn-theme-dark')).toBe(true);
    el.options = { theme: 'gn-theme-dark', type: 'bar' }; // the attribute still wins
    expect(el.chart!.type).toBe('area');
  });

  it('dispatches gn-mark-click for a press on a mark, and calls options.onMarkClick', () => {
    make();
    const onMarkClick = vi.fn();
    el.options = { onMarkClick };
    const seen: GridNovaMarkClickDetail[] = [];
    document.body.addEventListener('gn-mark-click', (e) =>
      seen.push((e as CustomEvent<GridNovaMarkClickDetail>).detail),
    );
    svg()
      .querySelectorAll('[data-i]')[1]
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(seen).toHaveLength(1);
    expect(seen[0].point).toMatchObject({ category: 'Feb', value: 150 });
    expect(seen[0].event.type).toBe('click');
    expect(onMarkClick).toHaveBeenCalledOnce();
  });

  it('a type picked in the head: gn-type-change, and the type property and attribute follow', () => {
    make();
    const onTypeChange = vi.fn();
    el.options = { types: ['bar', 'line'], onTypeChange };
    const seen: string[] = [];
    el.addEventListener('gn-type-change', (e) =>
      seen.push((e as CustomEvent<GridNovaTypeChangeDetail>).detail.type),
    );
    const set = vi.spyOn(el.chart!, 'setOptions');
    el.querySelector<HTMLButtonElement>('.gn-chart-type[data-type="line"]')!.click();
    expect(seen).toEqual(['line']);
    expect(onTypeChange).toHaveBeenCalledExactlyOnceWith('line');
    expect(el.type).toBe('line');
    expect(el.getAttribute('type')).toBe('line');
    expect(set).not.toHaveBeenCalled();
    // and from the page
    el.type = 'bar';
    expect(el.chart!.type).toBe('bar');
    expect(seen).toEqual(['line']);
  });

  it('keeps the chart when moved, destroys it when removed, draws again when put back', async () => {
    make();
    const chart = el.chart;
    const other = document.createElement('div');
    document.body.appendChild(other);
    other.appendChild(el); // a move
    await flush();
    expect(el.chart).toBe(chart);

    el.remove();
    await flush();
    expect(el.chart).toBeNull();
    expect(el.querySelector('.gn-chart')).toBeNull();

    document.body.appendChild(el);
    expect(el.chart).not.toBeNull();
    expect(el.querySelectorAll('.gn-chart')).toHaveLength(1);
    expect(el.chart!.getData().categories).toEqual(['Jan', 'Feb']);
    other.remove();
  });

  it('takes properties set before the element is defined', () => {
    const tag = 'late-chart';
    el = document.createElement(tag) as unknown as GridNovaChartElement<Sale>;
    (el as unknown as { data: Sale[] }).data = rows;
    document.body.appendChild(el);
    defineChart(tag);
    expect(el.chart!.getData().categories).toEqual(['Jan', 'Feb']);
    expect(defineChart(tag)).toBe(customElements.get(tag));
  });
});
