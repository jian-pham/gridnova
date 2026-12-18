import {
  ChangeDetectorRef,
  Component,
  createComponent,
  inject,
  provideZonelessChangeDetection,
  reflectComponentType,
  ViewChild,
  type ApplicationRef,
} from '@angular/core';
import { createApplication } from '@angular/platform-browser';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { GnGridComponent, ngCell, type NgColumnDef, type NgGridOptions } from '../src';

// Compiled by ngc in the global setup (test/aot/compile.ts); the path is built at run time so
// the type check does not need the output, and the type comes from the source.
type Fixtures = typeof import('./aot/signal-cells');
let SignalTag: Fixtures['SignalTagComponent'];
beforeAll(async () => {
  const compiled = './aot/dist/signal-cells.js';
  ({ SignalTagComponent: SignalTag } = (await import(/* @vite-ignore */ compiled)) as Fixtures);
});

interface Row {
  id: number;
  name: string;
  hot?: boolean;
}

@Component({
  selector: 'test-signal-host',
  standalone: true,
  imports: [GnGridComponent],
  template: `<gn-grid #grid [columns]="columns" [rowData]="rows" [options]="options" />`,
})
class HostComponent {
  @ViewChild('grid', { static: true }) grid!: GnGridComponent<Row>;
  columns: NgColumnDef<Row>[] = [];
  rows: Row[] = [
    { id: 1, name: 'Ann', hot: true },
    { id: 2, name: 'Bob' },
  ];
  options: NgGridOptions<Row> = { getRowId: (r) => r.id };
  cdr = inject(ChangeDetectorRef);
}

let app: ApplicationRef | null = null;
let hostEl: HTMLElement;
afterEach(() => {
  app?.destroy();
  app = null;
  hostEl?.remove();
});

async function render(columns: NgColumnDef<Row>[]) {
  app = await createApplication({ providers: [provideZonelessChangeDetection()] });
  hostEl = document.createElement('test-signal-host');
  document.body.appendChild(hostEl);
  const ref = createComponent(HostComponent, {
    environmentInjector: app.injector,
    hostElement: hostEl,
  });
  ref.instance.columns = columns;
  app.attachView(ref.hostView);
  await settle();
  return ref;
}

async function settle() {
  await app!.whenStable();
  await Promise.resolve();
  app!.tick();
  await app!.whenStable();
}

describe('cells with signal inputs (AOT)', () => {
  it('is compiled ahead of time, with every input a signal input', () => {
    // ɵcmp is what ngc writes; a JIT class gets it only from the decorator at run time
    expect(Object.getOwnPropertyNames(SignalTag)).toContain('ɵcmp');
    const inputs = reflectComponentType(SignalTag)!.inputs;
    expect(inputs.map((i) => i.templateName).sort()).toEqual([
      'label',
      'size',
      'strong',
      'tagTone',
      'value',
    ]);
    expect(inputs.every((i) => i.isSignal)).toBe(true);
  });

  it('sets signal inputs, aliased and transformed ones included', async () => {
    await render([
      {
        field: 'name',
        renderer: (p) =>
          ngCell(SignalTag, { value: p.value, label: 'L', tagTone: 'hot', size: '3', strong: '' }),
      },
    ]);
    const tag = hostEl.querySelector('.gn-cell[data-c="0"] .signal-tag')!;
    expect(tag.textContent).toBe('ANN');
    expect(tag.getAttribute('data-tone')).toBe('hot');
    expect(tag.getAttribute('data-size')).toBe('3'); // numberAttribute ran
    expect(tag.getAttribute('data-strong')).toBe('true'); // booleanAttribute ran
    expect(tag.getAttribute('data-label')).toBe('L');
  });

  it('resets the signal inputs a new ngCell leaves out, keeping the component', async () => {
    const ref = await render([
      {
        field: 'name',
        renderer: (p) =>
          p.row.hot
            ? ngCell(SignalTag, {
                value: p.value,
                label: 'first',
                tagTone: 'hot',
                size: 5,
                strong: true,
              })
            : // row 1 leaves out every input but `value`; a cell that never had the
              // required one must get it (Angular throws on reading it)
              ngCell(
                SignalTag,
                p.row.id === 1 ? { value: p.value } : { value: p.value, label: 'L' },
              ),
      },
    ]);
    const tag = () => hostEl.querySelector('.gn-cell[data-c="0"] .signal-tag')!;
    const first = tag();
    expect(first.getAttribute('data-tone')).toBe('hot');
    expect(first.getAttribute('data-size')).toBe('5');
    expect(first.getAttribute('data-strong')).toBe('true');

    ref.instance.grid.api!.applyTransaction({ update: [{ id: 1, name: 'Ann B', hot: false }] });
    await settle();
    // the same element: the left-out inputs are back at the component's own initial values
    expect(tag()).toBe(first);
    expect(first.textContent).toBe('ANN B');
    expect(first.getAttribute('data-tone')).toBe('plain');
    expect(first.getAttribute('data-size')).toBe('1');
    expect(first.getAttribute('data-strong')).toBe('false');
    // a required input has no initial value: it keeps the last one it was given
    expect(first.getAttribute('data-label')).toBe('first');

    ref.instance.grid.api!.applyTransaction({ update: [{ id: 1, name: 'Ann', hot: true }] });
    await settle();
    expect(tag()).toBe(first);
    expect(first.getAttribute('data-tone')).toBe('hot');
    expect(first.getAttribute('data-size')).toBe('5');
  });
});
