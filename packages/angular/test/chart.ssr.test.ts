// @vitest-environment node
import '@angular/compiler';
import { Component, provideZonelessChangeDetection } from '@angular/core';
import { bootstrapApplication, type BootstrapContext } from '@angular/platform-browser';
import { provideServerRendering, renderApplication } from '@angular/platform-server';
import { describe, expect, it } from 'vitest';
import { GnChartComponent } from '../chart/src';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [GnChartComponent],
  template: '<gn-chart [data]="rows" type="line" title="Sales" />',
})
class AppComponent {
  rows = [{ month: 'Jan', sales: 1 }];
}

describe('server rendering of <gn-chart>', () => {
  it('renders on Node: an empty host, the chart starts in the browser', async () => {
    expect(typeof window).toBe('undefined');
    const html = await renderApplication(
      (context: BootstrapContext) =>
        bootstrapApplication(
          AppComponent,
          { providers: [provideServerRendering(), provideZonelessChangeDetection()] },
          context,
        ),
      { document: '<html><head></head><body><app-root></app-root></body></html>', url: '/' },
    );
    const chart = html.match(/<gn-chart[^>]*>[\s\S]*?<\/gn-chart>/)?.[0] ?? '';
    expect(chart).toMatch(/<div[^>]*><\/div>/);
    expect(chart).not.toContain('gn-chart-svg');
    expect(chart).not.toContain('style=');
    expect(chart).not.toContain('title=');
  });
});
