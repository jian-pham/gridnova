import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GridNovaChart, type ChartHandle, type ChartPoint } from '../src/chart';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Sale {
  month: string;
  sales: number;
}

const rows: Sale[] = [
  { month: 'Jan', sales: 120 },
  { month: 'Feb', sales: 150 },
];

let host: HTMLElement;
let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  host?.remove();
});

async function mount(props: Partial<Parameters<typeof GridNovaChart<Sale>>[0]> = {}) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  const ref: { current: ChartHandle<Sale> | null } = { current: null };
  const render = (next: Partial<Parameters<typeof GridNovaChart<Sale>>[0]> = {}) =>
    act(async () => {
      root!.render(<GridNovaChart<Sale> ref={ref} data={rows} {...props} {...next} />);
    });
  await render();
  return { ref, render };
}

const svg = () => host.querySelector('svg.gn-chart-svg')!;

describe('GridNovaChart', () => {
  it('draws a standalone chart into its div, with the handle on ref', async () => {
    const { ref } = await mount({ className: 'sales', category: 'month' });
    expect(host.querySelector('div.sales > .gn-chart-standalone')).not.toBeNull();
    expect(svg()).not.toBeNull();
    expect(ref.current!.getData().categories).toEqual(['Jan', 'Feb']);
    expect(ref.current!.type).toBe('bar');
  });

  it('a new data prop draws the new rows; a new type prop switches the kind', async () => {
    const { ref, render } = await mount();
    await render({ data: [...rows, { month: 'Mar', sales: 90 }] });
    expect(ref.current!.getData().categories).toEqual(['Jan', 'Feb', 'Mar']);
    expect(svg().querySelectorAll('[data-i]')).toHaveLength(3);

    await render({ type: 'line' });
    expect(ref.current!.type).toBe('line');
    expect(svg().classList.contains('gn-chart-line')).toBe(true);
  });

  it('pushes other changed props with setOptions, and only those', async () => {
    const { ref, render } = await mount({ title: 'Sales' });
    const setOptions = vi.spyOn(ref.current!, 'setOptions');
    await render({ title: 'Sales' });
    expect(setOptions).not.toHaveBeenCalled();
    await render({ title: 'Revenue' });
    expect(setOptions).toHaveBeenCalledWith({ title: 'Revenue' });
    expect(host.querySelector('.gn-chart-title')?.textContent).toBe('Revenue');
  });

  it('a press on a mark calls the latest onMarkClick prop', async () => {
    const first = vi.fn();
    const second = vi.fn();
    const { render } = await mount({ onMarkClick: first });
    await render({ onMarkClick: second });
    svg()
      .querySelectorAll('[data-i]')[1]
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    const point = second.mock.calls[0][0] as ChartPoint;
    expect(point).toMatchObject({ index: 1, category: 'Feb', field: 'sales', value: 150 });
  });

  it('onTypeChange: the latest prop hears the type picked in the head, redrawing nothing', async () => {
    const first = vi.fn();
    const second = vi.fn();
    const types = ['bar', 'line'] as const;
    const { ref, render } = await mount({ types: [...types], onTypeChange: first });
    const setOptions = vi.spyOn(ref.current!, 'setOptions');
    await render({ onTypeChange: second });
    expect(setOptions).not.toHaveBeenCalled();
    host.querySelector<HTMLButtonElement>('.gn-chart-type[data-type="line"]')!.click();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith('line');
  });

  it('destroys the chart on unmount', async () => {
    await mount();
    expect(host.querySelector('.gn-chart')).not.toBeNull();
    act(() => root!.unmount());
    root = undefined;
    expect(host.querySelector('.gn-chart')).toBeNull();
  });
});
