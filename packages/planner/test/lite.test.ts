// The planner's modules on `gridnova/lite`, given to one grid, with nothing registered: the
// other tests register them for every grid (test/setup.ts).
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

let lite: typeof import('gridnova/lite');
let planner: typeof import('../src');
let host: HTMLElement;
let grid: { destroy(): void } | undefined;

beforeEach(async () => {
  vi.resetModules();
  lite = await import('gridnova/lite');
  planner = await import('../src');
  host = document.body.appendChild(document.createElement('div'));
});

afterEach(() => {
  grid?.destroy();
  grid = undefined;
  host.remove();
});

const timeline = { colId: 'plan', renderer: 'timeline', timeline: { start: 'name' } };
const scheduler = {
  colId: 'plan',
  renderer: 'scheduler',
  scheduler: { events: [{ resourceId: 1, title: 'Call', start: '2026-03-02T09:00' }] },
};

it('a grid without the modules names the package to import from', () => {
  expect(() => lite.createGrid(host, { columns: [timeline], rowData: [] })).toThrow(
    "import { timelineModule } from 'gridnova-planner/timeline'",
  );
  expect(() => lite.createGrid(host, { columns: [scheduler], rowData: [] })).toThrow(
    "import { schedulerModule } from 'gridnova-planner/scheduler'",
  );
});

it('a grid given the timeline module draws the bars and the scale', () => {
  grid = lite.createGrid(host, {
    columns: [{ field: 'name' }, timeline],
    rowData: [{ id: 1, name: '2026-03-02' }],
    modules: [planner.timelineModule],
  });
  expect(host.querySelectorAll('.gn-body .gn-timeline-milestone')).toHaveLength(1);
  expect(host.querySelector('.gn-header-cell .gn-timeline-scale')).not.toBeNull();
});

it('a grid given the scheduler module draws the events and the scale', () => {
  grid = lite.createGrid(host, {
    columns: [{ field: 'name' }, scheduler],
    rowData: [{ id: 1, name: 'Ann' }],
    getRowId: (r) => r.id,
    modules: [planner.schedulerModule],
  });
  expect(host.querySelectorAll('.gn-body .gn-sched-event')).toHaveLength(1);
  expect(host.querySelector('.gn-header-cell .gn-sched-scale')).not.toBeNull();
});
