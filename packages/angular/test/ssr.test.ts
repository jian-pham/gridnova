// @vitest-environment node
import '@angular/compiler';
import { Component, provideZonelessChangeDetection } from '@angular/core';
import { bootstrapApplication, type BootstrapContext } from '@angular/platform-browser';
import { provideServerRendering, renderApplication } from '@angular/platform-server';
import { describe, expect, it } from 'vitest';
import { GnGridComponent, type NgColumnDef } from '../src';

interface Row {
  id: number;
  name: string;
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [GnGridComponent],
  template: '<gn-grid [columns]="columns" [rowData]="rows" />',
})
class AppComponent {
  columns: NgColumnDef<Row>[] = [{ field: 'name' }, { field: 'id' }];
  rows: Row[] = [{ id: 1, name: 'Ann' }];
}

describe('server rendering', () => {
  it('renders on Node: an empty host, no style attribute and no <style> of its own', async () => {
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
    const grid = html.match(/<gn-grid[^>]*>[\s\S]*?<\/gn-grid>/)?.[0] ?? '';
    expect(grid).toMatch(/<div[^>]*class="gn-host"[^>]*><\/div>/);
    // the grid itself starts in the browser (afterNextRender)
    expect(grid).not.toContain('gn-root');
    expect(grid).not.toContain('style=');
    expect(html).not.toContain('<style');
  });
});
