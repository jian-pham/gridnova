import {
  ChangeDetectorRef,
  Component,
  createComponent,
  inject,
  Input,
  provideZonelessChangeDetection,
  ViewChild,
  type ApplicationRef,
} from '@angular/core';
import { createApplication } from '@angular/platform-browser';
import { afterEach, describe, expect, it } from 'vitest';
import { GnGridComponent, ngCell, type NgColumnDef, type NgGridOptions } from '../src';

interface Row {
  id: number;
  name: string;
}

@Component({
  selector: 'test-arrow-icon',
  standalone: true,
  template:
    '<svg class="my-arrow" [attr.width]="size" [attr.height]="size" viewBox="0 0 10 10"><path d="M5 0 10 10H0z" /></svg>',
})
class ArrowIconComponent {
  @Input() size = 12;
}

@Component({
  selector: 'test-font-icon',
  standalone: true,
  template: '<i class="fa fa-filter"></i>',
})
class FontIconComponent {}

@Component({
  selector: 'test-host',
  standalone: true,
  imports: [GnGridComponent],
  template: `<gn-grid #grid [columns]="columns" [rowData]="rows" [options]="options" />`,
})
class HostComponent {
  @ViewChild('grid', { static: true }) grid!: GnGridComponent<Row>;
  columns: NgColumnDef<Row>[] = [{ field: 'name' }];
  rows: Row[] = [{ id: 1, name: 'Ann' }];
  options: NgGridOptions<Row> = {
    getRowId: (r) => r.id,
    icons: { sort: ArrowIconComponent, filter: FontIconComponent },
  };
  cdr = inject(ChangeDetectorRef);
}

let app: ApplicationRef | null = null;
let hostEl: HTMLElement;
afterEach(() => {
  app?.destroy();
  app = null;
  hostEl?.remove();
});

async function settle() {
  await app!.whenStable();
  await Promise.resolve();
  app!.tick();
  await app!.whenStable();
}

describe('<gn-grid> icons', () => {
  it('takes Angular components and ngCell(component, inputs) as icons', async () => {
    app = await createApplication({ providers: [provideZonelessChangeDetection()] });
    hostEl = document.createElement('test-host');
    document.body.appendChild(hostEl);
    const ref = createComponent(HostComponent, {
      environmentInjector: app.injector,
      hostElement: hostEl,
    });
    app.attachView(ref.hostView);
    await settle();
    const api = ref.instance.grid.api!;
    const icons = api.getOptions().icons!;
    expect(icons.sort).toMatch(/^<svg[^>]*class="my-arrow"/);
    expect(icons.sort).toContain('width="12"');
    expect(icons.sort).not.toContain('<!--');
    expect(String(icons.filter)).toContain('fa-filter');
    const root = api.elements.root;
    expect(decodeURIComponent(root.style.getPropertyValue('--gn-icon-arrow'))).toContain(
      'my-arrow',
    );

    // a new options object with inputs on the icon
    ref.instance.options = {
      ...ref.instance.options,
      icons: { sort: ngCell(ArrowIconComponent, { size: 30 }) },
    };
    ref.instance.cdr.markForCheck();
    await settle();
    expect(api.getOptions().icons!.sort).toContain('width="30"');
    expect(decodeURIComponent(root.style.getPropertyValue('--gn-icon-arrow'))).toContain(
      'width="30"',
    );

    // the core forms pass through unchanged
    const fn = () => document.createElement('b');
    ref.instance.options = { ...ref.instance.options, icons: { toggle: fn, sort: '<i>s</i>' } };
    ref.instance.cdr.markForCheck();
    await settle();
    expect(api.getOptions().icons).toEqual({ toggle: fn, sort: '<i>s</i>' });
  });
});
