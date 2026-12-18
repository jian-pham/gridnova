import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  createComponent,
  inject,
  InjectionToken,
  Input,
  provideZonelessChangeDetection,
  ViewChild,
  type ApplicationRef,
} from '@angular/core';
import { createApplication } from '@angular/platform-browser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GnGridComponent,
  GRID_EVENTS,
  ngCell,
  outputName,
  type GridEvents,
  type NgColumnDef,
  type NgGridOptions,
} from '../src';

interface Row {
  id: number;
  name: string;
}

const THEME = new InjectionToken<string>('theme');

@Component({
  selector: 'test-badge',
  standalone: true,
  template: '<span class="badge badge-{{ theme }}">{{ value }}</span>',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class BadgeComponent {
  @Input() value = '';
  theme = inject(THEME);
}

@Component({
  selector: 'test-tag',
  standalone: true,
  template: '<b class="tag" [attr.data-tone]="tone">{{ value }}</b>',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class TagComponent {
  @Input() value = '';
  // an alias: `ngCell` and the reset use the name the template binds
  @Input('tagTone') tone = 'plain';
}

@Component({
  selector: 'test-host',
  standalone: true,
  imports: [GnGridComponent],
  providers: [{ provide: THEME, useValue: 'dark' }],
  template: `<gn-grid
    #grid
    [columns]="columns"
    [rowData]="rows"
    [options]="options"
    (cellValueChanged)="changed.push($event)"
  />`,
})
class HostComponent {
  @ViewChild('grid', { static: true }) grid!: GnGridComponent<Row>;
  columns: NgColumnDef<Row>[] = [{ field: 'name' }];
  rows: Row[] = [
    { id: 1, name: 'Ann' },
    { id: 2, name: 'Bob' },
  ];
  options: NgGridOptions<Row> = { getRowId: (r) => r.id };
  changed: GridEvents<Row>['cellValueChanged'][] = [];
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

async function render(setup?: (host: HostComponent) => void) {
  app = await createApplication({ providers: [provideZonelessChangeDetection()] });
  hostEl = document.createElement('test-host');
  document.body.appendChild(hostEl);
  const ref = createComponent(HostComponent, {
    environmentInjector: app.injector,
    hostElement: hostEl,
  });
  setup?.(ref.instance);
  app.attachView(ref.hostView);
  await settle();
  return ref;
}

/** Lets afterNextRender, the cell-mount microtask and change detection run. */
async function settle() {
  await app!.whenStable();
  await Promise.resolve();
  app!.tick();
  await app!.whenStable();
}

const names = () => [...hostEl.querySelectorAll('.gn-cell[data-c="0"]')].map((c) => c.textContent);

describe('<gn-grid>', () => {
  it('renders rows, exposes the API and follows input changes', async () => {
    const ref = await render();
    const grid = ref.instance.grid;
    expect(grid.api).not.toBeNull();
    expect(names()).toEqual(['Ann', 'Bob']);

    ref.instance.rows = [{ id: 3, name: 'Cid' }];
    ref.instance.cdr.markForCheck();
    await settle();
    expect(names()).toEqual(['Cid']);

    const setOptions = vi.spyOn(grid.api!, 'setOptions');
    ref.instance.options = { ...ref.instance.options, theme: 'gn-theme-dark' };
    ref.instance.cdr.markForCheck();
    await settle();
    expect(setOptions).toHaveBeenCalledWith({ theme: 'gn-theme-dark' });
    expect(hostEl.querySelector('.gn-root')!.classList.contains('gn-theme-dark')).toBe(true);
  });

  it('emits grid events through outputs', async () => {
    const ref = await render();
    ref.instance.grid.api!.setValue(1, 'name', 'Ann B');
    expect(ref.instance.changed.map((e) => e.newValue)).toEqual(['Ann B']);
  });

  it('has an output for every grid event, renamed where a DOM event has the name', async () => {
    const ref = await render();
    const grid = ref.instance.grid as unknown as Record<string, unknown>;
    for (const name of GRID_EVENTS) expect(grid[outputName(name)]).toBeDefined();
    expect(outputName('copy')).toBe('gridCopy');
    expect(outputName('cellClick')).toBe('cellClick');
  });

  it('mounts Angular components in cells with the DI of <gn-grid>, and destroys them', async () => {
    const ref = await render((host) => {
      host.columns = [
        { field: 'name', renderer: (p) => ngCell(BadgeComponent, { value: p.value }) },
      ];
    });
    const badges = [...hostEl.querySelectorAll('.gn-cell .badge')];
    expect(badges.map((b) => b.textContent)).toEqual(['Ann', 'Bob']);
    expect(badges[0].classList.contains('badge-dark')).toBe(true);

    ref.instance.grid.api!.setRowData([{ id: 3, name: 'Cid' }]);
    await settle();
    expect([...hostEl.querySelectorAll('.gn-cell .badge')].map((b) => b.textContent)).toEqual([
      'Cid',
    ]);

    app!.destroy();
    app = null;
    expect(hostEl.querySelector('.badge')).toBeNull();
  });

  it('resets the inputs a new ngCell leaves out, keeping the component', async () => {
    const ref = await render((host) => {
      host.columns = [
        {
          field: 'name',
          renderer: (p) =>
            p.value === 'Ann'
              ? ngCell(TagComponent, { value: p.value, tagTone: 'hot' })
              : ngCell(TagComponent, { value: p.value }),
        },
      ];
    });
    const tag = () => hostEl.querySelector('.gn-cell[data-c="0"] .tag')!;
    const first = tag();
    expect(first.getAttribute('data-tone')).toBe('hot');
    ref.instance.grid.api!.applyTransaction({ update: [{ id: 1, name: 'Ann B' }] });
    await settle();
    // the same element: the inputs left out are back at the component's own values
    expect(tag()).toBe(first);
    expect(first.textContent).toBe('Ann B');
    expect(first.getAttribute('data-tone')).toBe('plain');
    ref.instance.grid.api!.applyTransaction({ update: [{ id: 1, name: 'Ann' }] });
    await settle();
    expect(tag()).toBe(first);
    expect(first.getAttribute('data-tone')).toBe('hot');
  });
});
