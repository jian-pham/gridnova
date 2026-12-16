// With zone.js, as in apps that have not gone zoneless.
import 'zone.js';
import {
  ApplicationRef,
  Component,
  createComponent,
  NgZone,
  provideZoneChangeDetection,
  ViewChild,
} from '@angular/core';
import { createApplication } from '@angular/platform-browser';
import { expect, it, vi } from 'vitest';
import { GnGridComponent } from '../src';

@Component({
  selector: 'test-zone-host',
  standalone: true,
  imports: [GnGridComponent],
  template: `<gn-grid
    #grid
    [columns]="[{ field: 'name' }]"
    [rowData]="[{ name: 'Ann' }]"
    (cellValueChanged)="inZone = zoneCheck()"
  />`,
})
class HostComponent {
  @ViewChild('grid', { static: true }) grid!: GnGridComponent;
  inZone: boolean | null = null;
  zoneCheck = () => NgZone.isInAngularZone();
}

it('runs the grid outside the zone and emits outputs inside it', async () => {
  const app: ApplicationRef = await createApplication({
    providers: [provideZoneChangeDetection()],
  });
  const zone = app.injector.get(NgZone);
  const el = document.createElement('test-zone-host');
  document.body.appendChild(el);
  const ref = zone.run(() =>
    createComponent(HostComponent, { environmentInjector: app.injector, hostElement: el }),
  );
  zone.run(() => app.attachView(ref.hostView));
  await app.whenStable();
  const grid = ref.instance.grid.api!;
  expect(grid).not.toBeNull();

  // the grid's document listeners were added outside the zone: they do not enter it,
  // so they do not start change detection
  const entered = vi.fn();
  const sub = zone.onUnstable.subscribe(entered);
  document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
  await app.whenStable();
  expect(entered).not.toHaveBeenCalled();
  sub.unsubscribe();

  zone.runOutsideAngular(() => grid.setValue(grid.getNodeAt(0)!.id, 'name', 'Ann B'));
  expect(ref.instance.inZone).toBe(true);
  app.destroy();
  el.remove();
});
