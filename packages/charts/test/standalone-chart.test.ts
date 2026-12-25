import { afterEach, describe, expect, it, vi } from 'vitest';
import { createChart, type ChartHandle } from '../src';
import { vi as viText } from '../../core/test/fixtures/vi';

interface Sale {
  month: string;
  sales: number;
  cost: number;
  units?: number | null;
}

const rows: Sale[] = [
  { month: 'Jan', sales: 120, cost: 80 },
  { month: 'Feb', sales: 150, cost: 95 },
  { month: 'Mar', sales: 90, cost: 70 },
];

let host: HTMLElement;
let chart: ChartHandle<Sale> | undefined;

function make(options: Partial<Parameters<typeof createChart<Sale>>[1]> = {}) {
  host = document.createElement('div');
  document.body.appendChild(host);
  chart = createChart<Sale>(host, { data: rows, ...options });
  return chart;
}

afterEach(() => {
  chart?.destroy();
  chart = undefined;
  host?.remove();
});

const svg = () => host.querySelector('svg.gn-chart-svg')!;
const bars = () => [...svg().querySelectorAll('[data-i]')];
const legend = () => [...host.querySelectorAll<SVGGElement>('.gn-chart-legend-item')];
const move = (target: Element, x = 40, y = 40) =>
  target.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: x, clientY: y }));

describe('createChart', () => {
  it('draws rows without a grid: the text field names the categories, numbers are series', () => {
    make();
    const el = host.querySelector<HTMLElement>('.gn-chart')!;
    expect(el.classList.contains('gn-chart-standalone')).toBe(true);
    expect(el.classList.contains('gn-chart-inline')).toBe(true);
    expect(el.getAttribute('role')).toBe('figure');
    // no title, no type buttons, no tools: no head
    expect(host.querySelector<HTMLElement>('.gn-chart-head')!.hidden).toBe(true);
    expect(chart!.getData()).toEqual({
      categories: ['Jan', 'Feb', 'Mar'],
      series: [
        { colId: 'sales', name: 'sales', values: [120, 150, 90] },
        { colId: 'cost', name: 'cost', values: [80, 95, 70] },
      ],
    });
    expect(svg().classList.contains('gn-chart-bar')).toBe(true);
    expect(bars()).toHaveLength(6);
    // an element with no height of its own gets one
    expect(host.style.height).toBe('320px');
    expect(host.querySelector('.gn-root')).toBeNull();
  });

  it('series by option: names, a function for the value, kinds, axes and colors', () => {
    make({
      type: 'combo',
      category: (r) => r.month.toUpperCase(),
      series: [
        { field: 'sales', name: 'Sales', color: '#123456' },
        { field: 'margin', name: 'Margin', value: (r) => r.sales - r.cost, axis: 'secondary' },
      ],
      height: 200,
    });
    expect(chart!.getData().categories).toEqual(['JAN', 'FEB', 'MAR']);
    expect(chart!.getData().series[1].values).toEqual([40, 55, 20]);
    expect(chart!.getFormat().colors).toEqual({ sales: '#123456' });
    expect(host.style.height).toBe('200px');
    // the second axis is named in the legend
    expect(legend().map((g) => g.textContent)).toEqual(['Sales', 'Margin (→)']);
    expect(svg().querySelector('.gn-chart-tick-y2')).not.toBeNull();
  });

  it('a press on a legend entry hides its series and shows it again; the last one stays', () => {
    make();
    const [sales, cost] = legend();
    expect(sales.getAttribute('role')).toBe('button');
    expect(sales.getAttribute('aria-pressed')).toBe('true');
    sales.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(chart!.getFormat().hidden).toEqual(['sales']);
    expect(bars()).toHaveLength(3);
    // still listed, faded, so it can come back
    const off = legend()[0];
    expect(off.classList.contains('gn-chart-legend-off')).toBe(true);
    expect(off.getAttribute('aria-pressed')).toBe('false');
    // the last series shown cannot go
    legend()[1].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(chart!.getFormat().hidden).toEqual(['sales']);
    // the keyboard: Enter on an entry
    off.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(chart!.getFormat().hidden).toBeUndefined();
    expect(bars()).toHaveLength(6);
    expect(cost.isConnected).toBe(false); // drawn again
  });

  it('legendToggle: false keeps the legend still', () => {
    make({ legendToggle: false });
    expect(legend()[0].getAttribute('role')).toBeNull();
    legend()[0].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(chart!.getFormat().hidden).toBeUndefined();
  });

  it('hover tips: the mark lends its title meanwhile; a function writes them from the point', () => {
    const tooltip = vi.fn((p) => `${p.category} — ${p.series}: ${p.value}`);
    make({ tooltip });
    const tip = host.querySelector<HTMLElement>('.gn-chart-tooltip')!;
    expect(tip.hidden).toBe(true);
    const bar = bars()[4]; // Feb, cost
    const own = bar.querySelector('title')!.textContent;
    move(bar);
    expect(tip.hidden).toBe(false);
    expect(tip.textContent).toBe('Feb — cost: 95');
    expect(tooltip.mock.calls[0][0]).toMatchObject({
      index: 1,
      category: 'Feb',
      field: 'cost',
      row: rows[1],
      text: own,
    });
    // the browser's own tip would show too: the title is out while the pointer is on
    expect(bar.querySelector('title')).toBeNull();
    // the export still has it
    expect(chart!.toSvg()).toContain(own!);
    expect(bar.querySelector('title')!.textContent).toBe(own);
    move(bars()[0]);
    host
      .querySelector('.gn-chart-plot')!
      .dispatchEvent(new MouseEvent('pointerleave', { bubbles: false }));
    expect(tip.hidden).toBe(true);
    expect(bars().every((b) => b.querySelector(':scope > title'))).toBe(true);
  });

  it('tooltip: false leaves the browser its titles', () => {
    make({ tooltip: false });
    move(bars()[0]);
    expect(host.querySelector<HTMLElement>('.gn-chart-tooltip')!.hidden).toBe(true);
    expect(bars()[0].querySelector('title')).not.toBeNull();
  });

  it('onMarkClick: a press on a mark, or Enter on the one the arrow keys are on', () => {
    const onMarkClick = vi.fn();
    make({ onMarkClick });
    bars()[2].dispatchEvent(new MouseEvent('click', { bubbles: true })); // Mar, sales
    expect(onMarkClick.mock.calls[0][0]).toMatchObject({
      index: 2,
      category: 'Mar',
      field: 'sales',
      series: 'sales',
      value: 90,
      row: rows[2],
    });
    const plot = host.querySelector<HTMLElement>('.gn-chart-plot')!;
    plot.focus();
    plot.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    plot.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(onMarkClick).toHaveBeenCalledTimes(2);
    expect(onMarkClick.mock.calls[1][0]).toMatchObject({ category: 'Feb', field: 'sales' });
  });

  it('a right-to-left page mirrors the plot, texts read on, and Left goes to the next category', () => {
    const page = document.createElement('div');
    page.dir = 'rtl';
    document.body.appendChild(page);
    const onMarkClick = vi.fn();
    host = document.createElement('div');
    page.appendChild(host);
    chart = createChart<Sale>(host, {
      data: rows,
      series: [
        { field: 'sales', name: 'Sales' },
        { field: 'cost', name: 'Cost', axis: 'secondary', type: 'line' },
      ],
      type: 'combo',
      onMarkClick,
    });
    const mirror = svg().querySelector(':scope > g.gn-chart-mirror')!;
    expect(mirror.getAttribute('transform')).toMatch(/^matrix\(-1 0 0 1 \d+(\.\d+)? 0\)$/);
    expect(svg().children).toHaveLength(1);
    // each text flips back where it stands; one without its own anchor (start) now ends there
    const tick = svg().querySelector<SVGTextElement>('.gn-chart-tick-x')!;
    const x = Number(tick.getAttribute('x'));
    expect(tick.getAttribute('transform')).toBe(`matrix(-1 0 0 1 ${2 * x} 0)`);
    const name = [...svg().querySelectorAll<SVGTextElement>('.gn-chart-legend-text')];
    expect(name.map((t) => t.textContent)).toEqual(['Sales', 'Cost (←)']);
    expect(name[0].style.textAnchor).toBe('end');
    // Left on screen is the next category now
    const plot = host.querySelector<HTMLElement>('.gn-chart-plot')!;
    plot.focus();
    const press = (key: string) =>
      plot.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    press('ArrowLeft'); // from Jan, where the focus starts
    press('Enter');
    expect(onMarkClick.mock.calls[0][0]).toMatchObject({ category: 'Feb', field: 'sales' });
    press('ArrowRight');
    press('Enter');
    expect(onMarkClick.mock.calls[1][0]).toMatchObject({ category: 'Jan' });
    // a left-to-right page draws it as is
    chart.destroy();
    page.dir = 'ltr';
    chart = createChart<Sale>(host, { data: rows });
    expect(svg().querySelector('.gn-chart-mirror')).toBeNull();
    page.remove();
  });

  it('a pie: one series, slices are its categories', () => {
    const onMarkClick = vi.fn();
    make({ type: 'pie', series: [{ field: 'sales', name: 'Sales' }], onMarkClick });
    expect(svg().classList.contains('gn-chart-pie')).toBe(true);
    bars()[1].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onMarkClick.mock.calls[0][0]).toMatchObject({ category: 'Feb', value: 150 });
  });

  it('setData, setType and setOptions redraw; destroy takes it out', () => {
    make();
    chart!.setData([...rows, { month: 'Apr', sales: 60, cost: 40 }]);
    expect(chart!.getData().categories).toEqual(['Jan', 'Feb', 'Mar', 'Apr']);
    expect(bars()).toHaveLength(8);
    chart!.setType('line');
    expect(chart!.type).toBe('line');
    expect(svg().classList.contains('gn-chart-line')).toBe(true);
    chart!.setOptions({ title: 'Sales by month', types: ['bar', 'line', 'area'] });
    const head = host.querySelector<HTMLElement>('.gn-chart-head')!;
    expect(head.hidden).toBe(false);
    expect(host.querySelector('.gn-chart-title')!.textContent).toBe('Sales by month');
    expect([...host.querySelectorAll('.gn-chart-type')].map((b) => b.textContent)).toEqual([
      'Bar',
      'Line',
      'Area',
    ]);
    host.querySelector<HTMLButtonElement>('.gn-chart-type[data-type="area"]')!.click();
    expect(chart!.type).toBe('area');
    chart!.setOptions({ series: [{ field: 'cost', name: 'Cost' }], theme: 'gn-theme-dark' });
    expect(chart!.getData().series.map((s) => s.name)).toEqual(['Cost']);
    expect(chart!.element.classList.contains('gn-theme-dark')).toBe(true);
    chart!.setOptions({ theme: 'gn-theme-striped' });
    expect(chart!.element.classList.contains('gn-theme-dark')).toBe(false);
    chart!.destroy();
    expect(host.querySelector('.gn-chart')).toBeNull();
  });

  it('marks grow in on the first draw and after new data, not on every redraw', () => {
    make();
    const el = chart!.element;
    expect(el.classList.contains('gn-chart-enter')).toBe(true);
    chart!.resize();
    expect(el.classList.contains('gn-chart-enter')).toBe(false);
    chart!.setData(rows);
    expect(el.classList.contains('gn-chart-enter')).toBe(true);
    chart!.destroy();
    make({ animate: false });
    expect(chart!.element.classList.contains('gn-chart-enter')).toBe(false);
  });

  it('texts from localeText; the format panel and downloads with tools', () => {
    make({ localeText: viText, title: 'Doanh số', types: ['bar', 'pie'], tools: true });
    const types = [...host.querySelectorAll('.gn-chart-type')].map((b) => b.textContent);
    expect(types).toEqual([viText.chartBar, viText.chartPie]);
    host.querySelector<HTMLButtonElement>('.gn-chart-format-btn')!.click();
    expect(host.querySelector('.gn-chart-side')).not.toBeNull();
    expect(host.querySelector('.gn-chart-download-btn')).not.toBeNull();
  });

  it('tooltip, legendToggle and animate change on a drawn chart', () => {
    make({ tooltip: false, legendToggle: false });
    const tip = host.querySelector<HTMLElement>('.gn-chart-tooltip')!;
    move(bars()[0]);
    expect(tip.hidden).toBe(true);
    chart!.setOptions({ tooltip: true, legendToggle: true });
    move(bars()[0]);
    expect(tip.hidden).toBe(false);
    legend()[0].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(chart!.getFormat().hidden).toEqual(['sales']);
    chart!.setOptions({ animate: false });
    chart!.setData(rows);
    expect(chart!.element.classList.contains('gn-chart-enter')).toBe(false);
  });

  it('taking theme, type or height away goes back to the default', () => {
    make({ theme: 'gn-theme-dark', type: 'line', height: 200 });
    chart!.setOptions({ theme: undefined, type: undefined, height: undefined });
    expect(chart!.element.classList.contains('gn-theme-dark')).toBe(false);
    expect(chart!.type).toBe('bar');
    // jsdom lays nothing out: no height of its own, so the default
    expect(host.style.height).toBe('320px');
    chart!.destroy();
    expect(host.style.height).toBe('');
  });

  it('onTypeChange: the user picked another type in the head', () => {
    const onTypeChange = vi.fn();
    make({ types: ['bar', 'line'], onTypeChange });
    host.querySelector<HTMLButtonElement>('.gn-chart-type[data-type="bar"]')!.click();
    expect(onTypeChange).not.toHaveBeenCalled();
    host.querySelector<HTMLButtonElement>('.gn-chart-type[data-type="line"]')!.click();
    expect(onTypeChange).toHaveBeenCalledWith('line');
    // from code: not the user's pick
    chart!.setType('bar');
    expect(onTypeChange).toHaveBeenCalledTimes(1);
  });

  it('rows without text are numbered; empty data draws a dash', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    const c = createChart<{ v: number }>(host, { data: [{ v: 1 }, { v: 2 }] });
    expect(c.getData().categories).toEqual(['1', '2']);
    c.setData([]);
    expect(host.querySelector('.gn-chart-empty')!.textContent).toBe('—');
    c.destroy();
  });

  it('download saves a PNG or an SVG file', async () => {
    make({ title: 'Q1 / sales' });
    const saved: string[] = [];
    const blobs: Blob[] = [];
    // jsdom has no object URLs
    const url = URL as unknown as Record<string, unknown>;
    const had = { create: url.createObjectURL, revoke: url.revokeObjectURL };
    url.createObjectURL = (b: Blob) => (blobs.push(b), 'blob:x');
    url.revokeObjectURL = () => {};
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push(this.download);
    });
    await chart!.download('svg');
    expect(saved).toEqual(['Q1 - sales.svg']);
    expect(blobs[0].type).toBe('image/svg+xml');
    click.mockRestore();
    url.createObjectURL = had.create;
    url.revokeObjectURL = had.revoke;
  });
});
