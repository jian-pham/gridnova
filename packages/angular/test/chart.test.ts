import {
  ChangeDetectorRef,
  Component,
  createComponent,
  inject,
  provideZonelessChangeDetection,
  ViewChild,
  type ApplicationRef,
} from '@angular/core';
import { createApplication } from '@angular/platform-browser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GnChartComponent, type GnChartMarkClick, type RangeChartType } from '../chart/src';

interface Sale {
  month: string;
  sales: number;
}

@Component({
  selector: 'test-chart-host',
  standalone: true,
  imports: [GnChartComponent],
  template: `<gn-chart
    #chart
    [data]="rows"
    [(type)]="type"
    [types]="types"
    [theme]="theme"
    title="Sales"
    (markClick)="clicks.push($event)"
  />`,
})
class HostComponent {
  @ViewChild('chart', { static: true }) chart!: GnChartComponent<Sale>;
  rows: Sale[] = [
    { month: 'Jan', sales: 120 },
    { month: 'Feb', sales: 150 },
  ];
  type: RangeChartType = 'bar';
  types: RangeChartType[] = ['bar', 'line', 'area'];
  theme?: string;
  clicks: GnChartMarkClick[] = [];
  // zoneless: changes made from outside are seen once the view is marked
  cdr = inject(ChangeDetectorRef);
}

let app: ApplicationRef | null = null;
let hostEl: HTMLElement;
afterEach(() => {
  app?.destroy();
  app = null;
  hostEl?.remove();
});

async function render() {
  app = await createApplication({ providers: [provideZonelessChangeDetection()] });
  hostEl = document.createElement('test-chart-host');
  document.body.appendChild(hostEl);
  const ref = createComponent(HostComponent, {
    environmentInjector: app.injector,
    hostElement: hostEl,
  });
  app.attachView(ref.hostView);
  await settle();
  return ref;
}

/** Lets afterNextRender and change detection run. */
async function settle() {
  await app!.whenStable();
  app!.tick();
  await app!.whenStable();
}

const svg = () => hostEl.querySelector('svg.gn-chart-svg')!;

describe('<gn-chart>', () => {
  it('draws the chart and exposes its handle', async () => {
    const ref = await render();
    expect(hostEl.querySelector('gn-chart .gn-chart-standalone')).not.toBeNull();
    expect(svg()).not.toBeNull();
    // the title is the chart's, not a browser tooltip on the host
    expect(hostEl.querySelector('.gn-chart-title')!.textContent).toBe('Sales');
    expect(hostEl.querySelector('gn-chart')!.hasAttribute('title')).toBe(false);
    expect(ref.instance.chart.chart!.getData().categories).toEqual(['Jan', 'Feb']);
  });

  it('follows data, type and option inputs', async () => {
    const ref = await render();
    const host = ref.instance;
    host.rows = [...host.rows, { month: 'Mar', sales: 90 }];
    host.cdr.markForCheck();
    await settle();
    expect(host.chart.chart!.getData().categories).toEqual(['Jan', 'Feb', 'Mar']);

    host.type = 'line';
    host.theme = 'gn-theme-dark';
    host.cdr.markForCheck();
    await settle();
    expect(host.chart.chart!.type).toBe('line');
    expect(svg().classList.contains('gn-chart-line')).toBe(true);
    expect(hostEl.querySelector('.gn-chart')!.classList.contains('gn-theme-dark')).toBe(true);
  });

  it('emits markClick for a press on a mark', async () => {
    const ref = await render();
    svg()
      .querySelectorAll('[data-i]')[1]
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(ref.instance.clicks).toHaveLength(1);
    expect(ref.instance.clicks[0].point).toMatchObject({ category: 'Feb', value: 150 });
    expect(ref.instance.clicks[0].event.type).toBe('click');
  });

  it('a type picked in the head goes back through [(type)]', async () => {
    const ref = await render();
    const setType = vi.spyOn(ref.instance.chart.chart!, 'setType');
    hostEl.querySelector<HTMLButtonElement>('.gn-chart-type[data-type="area"]')!.click();
    await settle();
    expect(ref.instance.type).toBe('area');
    expect(ref.instance.chart.chart!.type).toBe('area');
    // the chart shows it already: the binding coming back does not set it again
    expect(setType).not.toHaveBeenCalled();
  });

  it('takes the chart out when destroyed', async () => {
    const ref = await render();
    const chart = ref.instance.chart;
    expect(hostEl.querySelector('.gn-chart')).not.toBeNull();
    app!.destroy();
    app = null;
    expect(hostEl.querySelector('.gn-chart')).toBeNull();
    expect(chart.chart).toBeNull();
  });
});
