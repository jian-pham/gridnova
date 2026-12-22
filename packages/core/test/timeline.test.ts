// The timeline module (gridnova/modules/timeline): Gantt bars on a time axis that fills the
// column, the date scale in its header, and dragging bars to change their dates.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type ColumnDef, type Grid, type TimelineOptions } from '../src';
import {
  dayNumber,
  fromDayNumber,
  rangeOf,
  scalesFor,
  ticks,
  writeLike,
} from '../src/features/timeline/time';
import { predecessorIds } from '../src/features/timeline/links';

interface Task {
  id: number;
  name: string;
  start?: unknown;
  end?: unknown;
  done?: number;
  deps?: unknown;
  children?: Task[];
}

let host: HTMLElement;
let grid: Grid<Task>;

afterEach(() => {
  grid?.destroy();
  host?.remove();
  vi.restoreAllMocks();
});

const MARCH: Partial<TimelineOptions<Task>> = { from: '2026-03-01', to: '2026-03-31' };

/** A grid with a 300 pixel timeline over March 2026 (30 days: 10 pixels a day) by default. */
function make(
  rows: Task[],
  timeline: Partial<TimelineOptions<Task>> = MARCH,
  extra: Partial<ColumnDef<Task>> = {},
  options: Record<string, unknown> = {},
) {
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Task>(host, {
    columns: [
      { field: 'name', tree: !!options.treeData },
      { field: 'start', hidden: true, editable: true },
      { field: 'end', hidden: true, editable: true },
      { field: 'deps', hidden: true, editable: !options.depsReadOnly },
      {
        colId: 'plan',
        header: 'Plan',
        renderer: 'timeline',
        width: 300,
        editable: true,
        timeline: { start: 'start', end: 'end', today: false, ...timeline },
        ...extra,
      },
    ],
    rowData: rows,
    getRowId: (r) => r.id,
    locale: 'en-US',
    ...Object.fromEntries(Object.entries(options).filter(([k]) => k !== 'depsReadOnly')),
  });
  return grid;
}

const bars = () => [...host.querySelectorAll<HTMLElement>('.gn-body .gn-timeline-bar')];
const px = (v: string) => parseFloat(v);

function pointer(target: EventTarget, type: string, clientX: number) {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, button: 0 });
  Object.defineProperty(e, 'pointerId', { value: 1 });
  target.dispatchEvent(e);
}

/** Drags from x 100 to `to` on an element, as a pointer does. */
function drag(target: Element, to: number) {
  pointer(target, 'pointerdown', 100);
  pointer(document, 'pointermove', to);
  pointer(document, 'pointerup', to);
}

describe('time axis', () => {
  it('counts local days, summer time or not', () => {
    const a = dayNumber(new Date(2026, 2, 28));
    const b = dayNumber(new Date(2026, 2, 30));
    expect(b - a).toBe(2);
    expect(fromDayNumber(a + 1)).toEqual(new Date(2026, 2, 29));
  });

  it('writes a date back in the form it was read', () => {
    const n = dayNumber(new Date(2026, 2, 5));
    expect(writeLike('2026-03-01', n)).toBe('2026-03-05');
    expect(writeLike(new Date(2026, 2, 1), n)).toEqual(new Date(2026, 2, 5));
    expect(writeLike(new Date(2026, 2, 1).getTime(), n)).toBe(new Date(2026, 2, 5).getTime());
    expect(writeLike('2026-03-01T09:30', n + 9.5 / 24)).toBe('2026-03-05T09:30');
  });

  it('picks the scales by the room a day gets', () => {
    expect(scalesFor(undefined, 20)).toEqual(['day', 'month']);
    expect(scalesFor(undefined, 5)).toEqual(['week', 'month']);
    expect(scalesFor(undefined, 2)).toEqual(['month', 'year']);
    expect(scalesFor('month', 50)).toEqual(['month', 'year']);
  });

  it('starts weeks on Monday and months on the 1st', () => {
    const range = { from: dayNumber(new Date(2026, 2, 1)), to: dayNumber(new Date(2026, 3, 1)) };
    const weeks = ticks('week', range, 'en-US');
    expect(fromDayNumber(weeks[0].start)).toEqual(new Date(2026, 1, 23)); // Monday before
    expect(fromDayNumber(weeks[1].start)).toEqual(new Date(2026, 2, 2));
    const months = ticks('month', range, 'en-US');
    expect(months.map((t) => t.text)).toEqual(['Mar 2026']);
  });
});

describe('timeline bars', () => {
  it('draws a bar from the start to the end of its last day', () => {
    make([{ id: 1, name: 'Dig', start: '2026-03-02', end: '2026-03-04' }]);
    const [bar] = bars();
    expect(px(bar.style.left)).toBe(10);
    expect(px(bar.style.width)).toBe(30);
    expect(bar.getAttribute('role')).toBe('img');
    expect(bar.getAttribute('aria-label')).toBe('Mar 2, 2026 – Mar 4, 2026');
  });

  it('shows the label, the colour and the part done', () => {
    make([{ id: 1, name: 'Dig', start: '2026-03-02', end: '2026-03-11', done: 40 }], {
      ...MARCH,
      label: 'name',
      progress: 'done',
      color: (r) => (r.name === 'Dig' ? 'tomato' : undefined),
    });
    const [bar] = bars();
    expect(bar.querySelector('.gn-timeline-text')!.textContent).toBe('Dig');
    expect(bar.querySelector<HTMLElement>('.gn-timeline-done')!.style.width).toBe('40%');
    expect(bar.style.getPropertyValue('--gn-timeline-color')).toBe('tomato');
    expect(bar.getAttribute('aria-label')).toBe('Dig: Mar 2, 2026 – Mar 11, 2026');
  });

  it('draws a row without an end as a milestone, and nothing for a row without dates', () => {
    make([
      { id: 1, name: 'Go live', start: '2026-03-20' },
      { id: 2, name: 'Someday' },
    ]);
    expect(bars()).toHaveLength(1);
    expect(bars()[0].classList.contains('gn-timeline-milestone')).toBe(true);
    expect(px(bars()[0].style.left)).toBe(190);
  });

  it('reads Date objects and timestamps', () => {
    make([
      { id: 1, name: 'A', start: new Date(2026, 2, 3), end: new Date(2026, 2, 3) },
      {
        id: 2,
        name: 'B',
        start: new Date(2026, 2, 5).getTime(),
        end: new Date(2026, 2, 6).getTime(),
      },
    ]);
    expect(bars().map((b) => [px(b.style.left), px(b.style.width)])).toEqual([
      [20, 10],
      [40, 20],
    ]);
  });

  it('draws a tree parent without dates as a summary of its children', () => {
    make(
      [
        {
          id: 1,
          name: 'Phase',
          children: [
            { id: 2, name: 'A', start: '2026-03-02', end: '2026-03-03' },
            { id: 3, name: 'B', start: '2026-03-05', end: '2026-03-09' },
          ],
        },
      ],
      MARCH,
      {},
      { treeData: { defaultExpanded: true } },
    );
    const [parent] = bars();
    expect(parent.classList.contains('gn-timeline-summary')).toBe(true);
    expect([px(parent.style.left), px(parent.style.width)]).toEqual([10, 80]);
    expect(parent.classList.contains('gn-timeline-draggable')).toBe(false);
  });

  it('fits the rows when the range is not given', () => {
    make(
      [
        { id: 1, name: 'A', start: '2026-03-10', end: '2026-03-12' },
        { id: 2, name: 'B', start: '2026-03-15', end: '2026-03-17' },
      ],
      {},
    );
    // a day before the first start to a day after the last end: 3-09 to 3-19, 10 days, 30 px a day
    expect(bars().map((b) => px(b.style.left))).toEqual([30, 180]);
  });

  it('draws a line at today', () => {
    const today = new Date();
    const from = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 10);
    const to = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 20);
    make([], { from, to, today: true });
    const lines = host.querySelectorAll('.gn-timeline-today');
    // no rows, no cells: the line is drawn in each row's cell
    expect(lines.length).toBe(0);
    grid.setRowData([{ id: 1, name: 'A', start: from, end: from }]);
    const line = host.querySelector<HTMLElement>('.gn-timeline-today')!;
    expect(px(line.style.left)).toBe(100);
  });
});

describe('timeline header', () => {
  it('shows months over days, and keeps the name for screen readers', () => {
    make([{ id: 1, name: 'A', start: '2026-03-02', end: '2026-03-04' }], MARCH, { width: 600 });
    const header = host.querySelector<HTMLElement>('.gn-header-cell[data-col-id="plan"]')!;
    const upper = header.querySelector<HTMLElement>('.gn-timeline-upper')!;
    const lower = header.querySelector<HTMLElement>('.gn-timeline-lower')!;
    expect(upper.dataset.unit).toBe('month');
    expect(upper.textContent).toBe('Mar 2026');
    expect(lower.dataset.unit).toBe('day');
    const days = [...lower.querySelectorAll<HTMLElement>('.gn-timeline-tick')];
    expect(days).toHaveLength(30);
    expect(days[1].textContent).toBe('2');
    expect([px(days[1].style.left), px(days[1].style.width)]).toEqual([20, 20]);
    expect(header.querySelector('.gn-timeline-name')!.textContent).toBe('Plan');
    expect(upper.getAttribute('aria-hidden')).toBe('true');
  });

  it('gives way to a headerRenderer of the column', () => {
    make([], MARCH, { headerRenderer: () => 'Mine' });
    const header = host.querySelector<HTMLElement>('.gn-header-cell[data-col-id="plan"]')!;
    expect(header.querySelector('.gn-timeline-scale')).toBeNull();
    expect(header.textContent).toContain('Mine');
  });
});

describe('dragging bars', () => {
  const rows = (): Task[] => [
    { id: 1, name: 'Dig', start: '2026-03-02', end: '2026-03-04' },
    { id: 2, name: 'Pour', start: '2026-03-10', end: '2026-03-12' },
  ];
  const row = (id: number) => grid.getNode(id)!.data;

  it('moves a bar by whole days, as one undo step', () => {
    make(rows());
    drag(bars()[0], 124); // 2.4 days → 2
    expect([row(1).start, row(1).end]).toEqual(['2026-03-04', '2026-03-06']);
    expect(px(bars()[0].style.left)).toBe(30);
    grid.undo();
    expect([row(1).start, row(1).end]).toEqual(['2026-03-02', '2026-03-04']);
  });

  it('moves one end from its handle, never past the other', () => {
    make(rows());
    drag(bars()[0].querySelector('[data-edge="end"]')!, 130);
    expect([row(1).start, row(1).end]).toEqual(['2026-03-02', '2026-03-07']);
    drag(bars()[0].querySelector('[data-edge="start"]')!, 300); // far past the end
    expect([row(1).start, row(1).end]).toEqual(['2026-03-07', '2026-03-07']);
  });

  it('keeps the form of the dates it writes', () => {
    make([{ id: 1, name: 'A', start: new Date(2026, 2, 2), end: new Date(2026, 2, 3).getTime() }]);
    drag(bars()[0], 110);
    expect(row(1).start).toEqual(new Date(2026, 2, 3));
    expect(row(1).end).toBe(new Date(2026, 2, 4).getTime());
  });

  it('leaves the dates as they were on Escape, or without a move', () => {
    make(rows());
    pointer(bars()[0], 'pointerdown', 100);
    pointer(document, 'pointermove', 150);
    expect(px(bars()[0].style.left)).toBe(60);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    pointer(document, 'pointerup', 150);
    expect(row(1).start).toBe('2026-03-02');
    expect(px(bars()[0].style.left)).toBe(10);
    drag(bars()[0], 103);
    expect(row(1).start).toBe('2026-03-02');
  });

  it('does not start a range selection under the bar', () => {
    make(rows());
    drag(bars()[0], 120);
    expect(grid.getSelectedRange()).toBeNull();
  });

  it('cannot be dragged on a read-only column, with draggable false, or without a column to write', () => {
    make(rows(), MARCH, { editable: false });
    expect(bars()[0].classList.contains('gn-timeline-draggable')).toBe(false);
    drag(bars()[0], 140);
    expect(row(1).start).toBe('2026-03-02');
    grid.destroy();
    host.remove();

    make(rows(), { ...MARCH, draggable: false });
    expect(bars()[0].classList.contains('gn-timeline-draggable')).toBe(false);
    grid.destroy();
    host.remove();

    make(rows(), { ...MARCH, start: 'begin' });
    expect(host.querySelectorAll('.gn-timeline-draggable')).toHaveLength(0);
  });

  it('draws the other bars and the scale again when the range moves', () => {
    make(rows(), {});
    // a day before 3-02 to a day after 3-12 (which counts whole): 3-01 to 3-14, 13 days
    const header = () => host.querySelector<HTMLElement>('.gn-header-cell[data-col-id="plan"]')!;
    expect(px(bars()[1].style.left)).toBe(207.7); // 9 days of 300 / 13 pixels
    drag(bars()[1].querySelector('[data-edge="end"]')!, 100 + (11 * 300) / 13); // end 3-23
    // 3-01 to 3-25: 24 days, 12.5 px a day
    expect(px(bars()[0].style.left)).toBe(12.5);
    expect(px(bars()[1].style.left)).toBe(112.5);
    const core = (grid as unknown as { core: Parameters<typeof rangeOf>[0] }).core;
    const range = rangeOf(core, core.columns.get('plan')!);
    expect(range.to - range.from).toBe(24);
    expect(header().querySelector('.gn-timeline-lower')!.getAttribute('data-unit')).toBe('week');
  });
});

describe('dependency arrows', () => {
  const DEPS: Partial<TimelineOptions<Task>> = { ...MARCH, dependsOn: 'deps', label: 'name' };
  const links = () => [...host.querySelectorAll<SVGPathElement>('.gn-timeline-link')];
  const pathOf = (from: number, to: number) =>
    host
      .querySelector<SVGPathElement>(`.gn-timeline-link[data-from="${from}"][data-to="${to}"]`)
      ?.getAttribute('d');

  it('reads the ids a row waits for from an array or text', () => {
    expect(predecessorIds([1, '2'])).toEqual(['1', '2']);
    expect(predecessorIds('3, 7;9 11')).toEqual(['3', '7', '9', '11']);
    expect(predecessorIds('')).toEqual([]);
    expect(predecessorIds(null)).toEqual([]);
  });

  it('draws an arrow from the end of a task to the start of the one that waits for it', () => {
    make(
      [
        { id: 1, name: 'Dig', start: '2026-03-02', end: '2026-03-04' },
        { id: 2, name: 'Pour', start: '2026-03-10', end: '2026-03-12', deps: [1] },
      ],
      DEPS,
    );
    const layer = host.querySelector<SVGSVGElement>('.gn-body .gn-timeline-links')!;
    expect(layer.getAttribute('aria-hidden')).toBe('true');
    expect(layer.getAttribute('width')).toBe('300');
    // out of the end of 3-04 (x 40), down to the middle of row 2 (34 + 17), into 3-10 (x 90)
    expect(pathOf(1, 2)).toBe('M40 17H48V51H90');
    expect(links()[0].classList.contains('gn-timeline-link-late')).toBe(false);
    expect(host.querySelectorAll('.gn-timeline-head')).toHaveLength(1);
  });

  it('turns back between the rows, in red, when a task starts before the other ends', () => {
    make(
      [
        { id: 1, name: 'Dig', start: '2026-03-02', end: '2026-03-04' },
        { id: 2, name: 'Pour', start: '2026-03-03', end: '2026-03-05', deps: '1' },
      ],
      DEPS,
    );
    expect(pathOf(1, 2)).toBe('M40 17H48V34H12V51H20');
    expect(links()[0].classList.contains('gn-timeline-link-late')).toBe(true);
    const pour = host.querySelector<HTMLElement>('.gn-row[data-row-id="2"] .gn-timeline-bar')!;
    expect(pour.classList.contains('gn-timeline-late')).toBe(true);
    expect(pour.getAttribute('aria-label')).toBe(
      'Pour: Mar 3, 2026 – Mar 5, 2026; after Dig; starts too early',
    );
  });

  it('draws one arrow per task waited for, upwards too, and skips unknown ids', () => {
    make(
      [
        { id: 1, name: 'A', start: '2026-03-12', end: '2026-03-12', deps: '2; 3, 99' },
        { id: 2, name: 'B', start: '2026-03-02', end: '2026-03-03' },
        { id: 3, name: 'C', start: '2026-03-05' }, // a milestone: the arrow leaves its point
      ],
      DEPS,
    );
    expect(links()).toHaveLength(2);
    expect(pathOf(2, 1)).toBe('M30 51H38V17H110');
    expect(pathOf(3, 1)).toBe('M46 85H54V17H110');
  });

  it('follows a drag, and leaves out tasks that are not shown', () => {
    make(
      [
        { id: 1, name: 'Dig', start: '2026-03-02', end: '2026-03-04' },
        { id: 2, name: 'Pour', start: '2026-03-10', end: '2026-03-12', deps: [1] },
      ],
      DEPS,
    );
    drag(bars()[0], 130); // Dig 3 days later: ends 3-07, x 70
    expect(pathOf(1, 2)).toBe('M70 17H78V51H90');
    grid.setQuickFilter('Pour');
    expect(links()).toHaveLength(0);
    grid.setQuickFilter('');
    expect(links()).toHaveLength(1);
  });

  it('draws nothing without dependsOn', () => {
    make([{ id: 1, name: 'A', start: '2026-03-02', end: '2026-03-04', deps: [2] }]);
    expect(host.querySelector('.gn-timeline-links')).toBeNull();
  });
});

describe('drawing and removing links', () => {
  const DEPS: Partial<TimelineOptions<Task>> = { ...MARCH, dependsOn: 'deps', label: 'name' };
  const tasks = (deps: unknown = []): Task[] => [
    { id: 1, name: 'Dig', start: '2026-03-02', end: '2026-03-04', deps: [] },
    { id: 2, name: 'Pour', start: '2026-03-10', end: '2026-03-12', deps },
  ];
  const barOf = (id: number) =>
    host.querySelector<HTMLElement>(`.gn-row[data-row-id="${id}"] .gn-timeline-bar`)!;
  const dotOf = (id: number) =>
    host.querySelector<HTMLElement>(`.gn-row[data-row-id="${id}"] .gn-timeline-connector`)!;
  const deps = (id: number) => grid.getNode(id)!.data.deps;

  /** Draws a link from a task's dot to another task's bar. */
  function link(from: number, to: number) {
    pointer(dotOf(from), 'pointerdown', 50);
    pointer(barOf(to), 'pointermove', 120);
    pointer(barOf(to), 'pointerup', 120);
  }

  it('puts a dot past each bar to draw links from, when links can be written', () => {
    make(tasks(), DEPS);
    const dot = dotOf(1);
    expect(dot.title).toBe('Drag to the task that waits for this one');
    expect(px(dot.style.left)).toBe(42); // the end of 3-04 (x 40), and 2 pixels
    grid.destroy();
    host.remove();
    make(tasks(), DEPS, {}, { depsReadOnly: true });
    expect(host.querySelector('.gn-timeline-connector')).toBeNull();
    grid.destroy();
    host.remove();
    make(tasks(), { ...MARCH }); // no dependsOn
    expect(host.querySelector('.gn-timeline-connector')).toBeNull();
  });

  it('links a task to the one it is dropped on, as one undo step', () => {
    make(tasks(), DEPS);
    pointer(dotOf(1), 'pointerdown', 50);
    expect(host.querySelector('.gn-timeline-linking line')).not.toBeNull();
    pointer(barOf(2), 'pointermove', 120);
    expect(barOf(2).classList.contains('gn-timeline-link-target')).toBe(true);
    pointer(barOf(2), 'pointerup', 120);
    expect(deps(2)).toEqual([1]);
    expect(host.querySelector('.gn-timeline-linking')).toBeNull();
    expect(host.querySelector('.gn-timeline-link-target')).toBeNull();
    expect(host.querySelector('.gn-timeline-link[data-from="1"][data-to="2"]')).not.toBeNull();
    grid.undo();
    expect(deps(2)).toEqual([]);
  });

  it('keeps the form of the ids: text stays text', () => {
    make(
      [
        { id: 1, name: 'Dig', start: '2026-03-02', end: '2026-03-04' },
        { id: 2, name: 'Pour', start: '2026-03-10', end: '2026-03-12', deps: '3' },
        { id: 3, name: 'Plan', start: '2026-03-01', end: '2026-03-01' },
      ],
      DEPS,
    );
    link(1, 2);
    expect(deps(2)).toBe('3, 1');
  });

  it('refuses a link to itself, one that is there, and one that closes a loop', () => {
    make(tasks([1]), DEPS);
    link(1, 1);
    expect(deps(1)).toEqual([]);
    link(1, 2); // already there
    expect(deps(2)).toEqual([1]);
    link(2, 1); // Dig would wait for Pour, which waits for Dig
    expect(deps(1)).toEqual([]);
  });

  it('links with two clicks, without dragging, and Escape gives up', () => {
    make(tasks(), DEPS);
    pointer(dotOf(1), 'pointerdown', 50);
    pointer(dotOf(1), 'pointerup', 51);
    expect(host.querySelector('.gn-timeline-linking')).not.toBeNull();
    pointer(barOf(2), 'pointerdown', 120);
    expect(deps(2)).toEqual([1]);
    expect(host.querySelector('.gn-timeline-linking')).toBeNull();

    grid.undo();
    pointer(dotOf(1), 'pointerdown', 50);
    pointer(dotOf(1), 'pointerup', 50);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(host.querySelector('.gn-timeline-linking')).toBeNull();
    pointer(barOf(2), 'pointerdown', 120);
    expect(deps(2)).toEqual([]);
  });

  it('removes a link from the menu of its arrow', () => {
    make(tasks([1]), DEPS);
    const hit = host.querySelector<SVGPathElement>('.gn-timeline-link-hit')!;
    expect(hit.getAttribute('d')).toBe(host.querySelector('.gn-timeline-link')!.getAttribute('d'));
    hit.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 5, clientY: 5 }));
    const item = host.querySelector<HTMLElement>('.gn-menu-item[data-id="removeLink"]')!;
    expect(item.textContent).toContain('Remove link Dig → Pour');
    item.click();
    expect(deps(2)).toEqual([]);
    expect(host.querySelector('.gn-timeline-link')).toBeNull();
  });

  it('cannot remove a link whose row cannot be written', () => {
    make(tasks([1]), DEPS, {}, { depsReadOnly: true });
    expect(host.querySelector('.gn-timeline-link')).not.toBeNull();
    expect(host.querySelector('.gn-timeline-link-hit')).toBeNull();
  });
});

describe('auto-scheduling', () => {
  const AUTO: Partial<TimelineOptions<Task>> = {
    ...MARCH,
    dependsOn: 'deps',
    label: 'name',
    autoSchedule: true,
  };
  const dates = (id: number) => {
    const r = grid.getNode(id)!.data;
    return [r.start, r.end];
  };
  const chain = (): Task[] => [
    { id: 1, name: 'Dig', start: '2026-03-02', end: '2026-03-04', deps: [] },
    { id: 2, name: 'Pour', start: '2026-03-06', end: '2026-03-08', deps: [1] },
    { id: 3, name: 'Cure', start: '2026-03-09', end: '2026-03-12', deps: [2] },
  ];
  const barOf = (id: number) =>
    host.querySelector<HTMLElement>(`.gn-row[data-row-id="${id}"] .gn-timeline-bar`)!;

  it('moves the tasks that wait along the chain, with the drag, as one undo step', () => {
    make(chain(), AUTO);
    drag(barOf(1), 140); // Dig 4 days later: 3-06 to 3-08
    expect(dates(1)).toEqual(['2026-03-06', '2026-03-08']);
    expect(dates(2)).toEqual(['2026-03-09', '2026-03-11']); // starts the day after Dig ends
    expect(dates(3)).toEqual(['2026-03-12', '2026-03-15']);
    grid.undo();
    expect([dates(1), dates(2), dates(3)]).toEqual([
      ['2026-03-02', '2026-03-04'],
      ['2026-03-06', '2026-03-08'],
      ['2026-03-09', '2026-03-12'],
    ]);
    grid.redo();
    expect(dates(3)).toEqual(['2026-03-12', '2026-03-15']);
  });

  it('moves only as far as needed, and never earlier', () => {
    make(chain(), AUTO);
    drag(barOf(1), 120); // Dig 3-04 to 3-06: Pour (from 3-06) must start 3-07
    expect(dates(2)).toEqual(['2026-03-07', '2026-03-09']);
    expect(dates(3)).toEqual(['2026-03-10', '2026-03-13']);
    drag(barOf(1), 80); // Dig back 2 days: the others stay
    expect(dates(1)).toEqual(['2026-03-02', '2026-03-04']);
    expect(dates(2)).toEqual(['2026-03-07', '2026-03-09']);
  });

  it('does not hold back a task moved by hand', () => {
    make(chain(), AUTO);
    drag(barOf(2), 60); // Pour 4 days earlier, before Dig ends: it stays, late
    expect(dates(2)).toEqual(['2026-03-02', '2026-03-04']);
    expect(barOf(2).classList.contains('gn-timeline-late')).toBe(true);
  });

  it('follows typed dates and new links', () => {
    make(chain(), AUTO);
    grid.setValue(1, 'end', '2026-03-07');
    expect(dates(2)).toEqual(['2026-03-08', '2026-03-10']);
    grid.undo();
    expect(dates(2)).toEqual(['2026-03-06', '2026-03-08']);
    // Cure now also waits for a task that ends on 3-14
    grid.setValue(3, 'deps', [2, 1]);
    grid.setValue(1, 'end', '2026-03-14');
    expect(dates(3)).toEqual(['2026-03-18', '2026-03-21']); // after Pour, pushed to 3-15..3-17
  });

  it('moves a task after the tasks a new link makes it wait for', () => {
    const rows = chain();
    rows[1] = { id: 2, name: 'Pour', start: '2026-03-03', end: '2026-03-04', deps: [] };
    make(rows, AUTO);
    grid.setValue(2, 'deps', [1]);
    expect(dates(2)).toEqual(['2026-03-05', '2026-03-06']);
    grid.undo();
    expect(grid.getNode(2)!.data.deps).toEqual([]);
    expect(dates(2)).toEqual(['2026-03-03', '2026-03-04']);
  });

  it('leaves tasks on a loop in the data where they are', () => {
    const rows = chain();
    rows[1].deps = [1, 3]; // Pour waits for Cure, which waits for Pour
    make(rows, AUTO);
    drag(barOf(1), 140);
    expect(dates(2)).toEqual(['2026-03-06', '2026-03-08']);
    expect(dates(3)).toEqual(['2026-03-09', '2026-03-12']);
  });

  it('keeps Date objects, and the time of day', () => {
    make(
      [
        { id: 1, name: 'A', start: new Date(2026, 2, 2), end: new Date(2026, 2, 4), deps: [] },
        {
          id: 2,
          name: 'B',
          start: new Date(2026, 2, 5, 9, 30),
          end: new Date(2026, 2, 6, 17, 0),
          deps: [1],
        },
      ],
      AUTO,
    );
    grid.setValue(1, 'end', new Date(2026, 2, 7));
    // A ends with the 7th: B may start at 3-08 00:00, 2 days and 14.5 hours later
    expect(dates(2)).toEqual([new Date(2026, 2, 8, 0, 0), new Date(2026, 2, 9, 7, 30)]);
  });

  it('does nothing without autoSchedule, and stops on a loop in the data', () => {
    make(chain(), { ...AUTO, autoSchedule: false });
    drag(barOf(1), 140);
    expect(dates(2)).toEqual(['2026-03-06', '2026-03-08']);
    grid.destroy();
    host.remove();

    const loop = chain();
    loop[0].deps = [3];
    make(loop, AUTO);
    drag(barOf(1), 140);
    expect(dates(1)).toEqual(['2026-03-06', '2026-03-08']);
    // Pour and Cure wait for Dig through the loop: they follow once, Dig is not moved again
    expect(dates(2)).toEqual(['2026-03-09', '2026-03-11']);
    expect(dates(3)).toEqual(['2026-03-12', '2026-03-15']);
  });
});

describe('auto-scheduling as soon as possible', () => {
  const ASAP: Partial<TimelineOptions<Task>> = {
    ...MARCH,
    dependsOn: 'deps',
    label: 'name',
    autoSchedule: 'asap',
  };
  const dates = (id: number) => {
    const r = grid.getNode(id)!.data;
    return [r.start, r.end];
  };
  const chain = (): Task[] => [
    { id: 1, name: 'Dig', start: '2026-03-02', end: '2026-03-04', deps: [] },
    { id: 2, name: 'Pour', start: '2026-03-06', end: '2026-03-08', deps: [1] },
    { id: 3, name: 'Cure', start: '2026-03-09', end: '2026-03-12', deps: [2] },
  ];
  const barOf = (id: number) =>
    host.querySelector<HTMLElement>(`.gn-row[data-row-id="${id}"] .gn-timeline-bar`)!;

  it('pulls the tasks that wait earlier when a task moves earlier, closing gaps', () => {
    make(chain(), ASAP);
    drag(barOf(1), 90); // Dig moves 1 day earlier, to 3-01..3-03
    expect(dates(1)).toEqual(['2026-03-01', '2026-03-03']);
    expect(dates(2)).toEqual(['2026-03-04', '2026-03-06']); // the day after Dig ends
    expect(dates(3)).toEqual(['2026-03-07', '2026-03-10']);
    grid.undo();
    expect(dates(3)).toEqual(['2026-03-09', '2026-03-12']);
  });

  it('still pushes later, and leaves a task that waits for nothing', () => {
    make(chain(), ASAP);
    drag(barOf(1), 120); // Dig 2 days later, to 3-04..3-06
    expect(dates(2)).toEqual(['2026-03-07', '2026-03-09']);
    expect(dates(3)).toEqual(['2026-03-10', '2026-03-13']);
    grid.updateRow(2, { deps: [] });
    expect(dates(2)).toEqual(['2026-03-07', '2026-03-09']);
    expect(dates(3)).toEqual(['2026-03-10', '2026-03-13']);
  });

  it('pulls a task earlier when the link it waited on is removed', () => {
    make(
      [
        { id: 1, name: 'Dig', start: '2026-03-02', end: '2026-03-02', deps: [] },
        { id: 4, name: 'Order', start: '2026-03-02', end: '2026-03-06', deps: [] },
        { id: 2, name: 'Pour', start: '2026-03-07', end: '2026-03-08', deps: [1, 4] },
      ],
      ASAP,
    );
    grid.updateRow(2, { deps: [1] });
    expect(dates(2)).toEqual(['2026-03-03', '2026-03-04']);
  });

  it('keeps a task moved by hand where it was put', () => {
    make(chain(), ASAP);
    drag(barOf(2), 130); // Pour 3 days later, leaving a gap after Dig
    expect(dates(2)).toEqual(['2026-03-09', '2026-03-11']);
    expect(dates(3)).toEqual(['2026-03-12', '2026-03-15']); // follows, with no gap
  });
});

describe('critical path', () => {
  const CRIT: Partial<TimelineOptions<Task>> = {
    ...MARCH,
    dependsOn: 'deps',
    label: 'name',
    criticalPath: true,
  };
  const plan = (): Task[] => [
    { id: 1, name: 'A', start: '2026-03-02', end: '2026-03-04', deps: [] },
    { id: 2, name: 'B', start: '2026-03-05', end: '2026-03-07', deps: [1] },
    { id: 3, name: 'C', start: '2026-03-02', end: '2026-03-03', deps: [] },
    { id: 4, name: 'D', start: '2026-03-08', end: '2026-03-10', deps: [2, 3] },
    { id: 5, name: 'E', start: '2026-03-02', end: '2026-03-03', deps: [] },
  ];
  const barOf = (id: number) =>
    host.querySelector<HTMLElement>(`.gn-row[data-row-id="${id}"] .gn-timeline-bar`)!;
  const critical = () =>
    [...host.querySelectorAll<HTMLElement>('.gn-body .gn-timeline-critical')].map(
      (b) => b.closest<HTMLElement>('.gn-row')!.dataset.rowId,
    );
  const arrowCritical = (from: number, to: number) =>
    host
      .querySelector(`.gn-timeline-link[data-from="${from}"][data-to="${to}"]`)!
      .parentElement!.classList.contains('gn-timeline-arrow-critical');

  it('marks the tasks without slack and the links between them', () => {
    make(plan(), CRIT);
    expect(critical()).toEqual(['1', '2', '4']);
    expect(arrowCritical(1, 2)).toBe(true);
    expect(arrowCritical(2, 4)).toBe(true);
    expect(arrowCritical(3, 4)).toBe(false);
    expect(barOf(2).getAttribute('aria-label')).toBe(
      'B: Mar 5, 2026 – Mar 7, 2026; after A; critical',
    );
    expect(barOf(3).getAttribute('aria-label')).not.toContain('critical');
  });

  it('leaves out a task with a gap after it, and follows the dates', () => {
    const rows = plan();
    rows[1] = { ...rows[1], start: '2026-03-06', end: '2026-03-07' }; // a day after A ends
    make(rows, CRIT);
    expect(critical()).toEqual(['2', '4']);
    expect(arrowCritical(1, 2)).toBe(false);
    drag(barOf(3), 140); // C 4 days later: ends 3-07, D starts 3-08
    expect(critical()).toEqual(['2', '3', '4']);
    expect(arrowCritical(3, 4)).toBe(true);
  });

  it('is off by default', () => {
    make(plan(), { ...CRIT, criticalPath: false });
    expect(critical()).toEqual([]);
    expect(host.querySelector('.gn-timeline-arrow-critical')).toBeNull();
  });
});

describe('link types and lags', () => {
  const OPTS: Partial<TimelineOptions<Task>> = { ...MARCH, dependsOn: 'deps', label: 'name' };
  const A: Task = { id: 1, name: 'A', start: '2026-03-02', end: '2026-03-04', deps: [] };
  const pathOf = (from: number, to: number) =>
    host
      .querySelector(`.gn-timeline-link[data-from="${from}"][data-to="${to}"]`)
      ?.getAttribute('d');
  const headOf = () => host.querySelector('.gn-timeline-head')!.getAttribute('d');
  const barOf = (id: number) =>
    host.querySelector<HTMLElement>(`.gn-row[data-row-id="${id}"] .gn-timeline-bar`)!;

  it('reads types and lags from text and from objects', async () => {
    const { parseLinks, linkText } = await import('../src/features/timeline/fields');
    const read = (v: unknown) => parseLinks(v).map(({ id, type, lag }) => [id, type, lag]);
    expect(read('3, 7SS;9FF+2 11SF - 1.5 d')).toEqual([
      ['3', 'FS', 0],
      ['7', 'SS', 0],
      ['9', 'FF', 2],
      ['11', 'SF', -1.5],
    ]);
    expect(read('T-12')).toEqual([['T-12', 'FS', 0]]); // a dash is not a lag without a type
    expect(read([1, '2SS', { id: 4, type: 'ff', lag: 2 }])).toEqual([
      ['1', 'FS', 0],
      ['2', 'SS', 0],
      ['4', 'FF', 2],
    ]);
    expect(linkText({ id: '4', type: 'FF', lag: -1 })).toBe('4FF-1');
  });

  it('draws start to start from the start, and finish to finish into the end', () => {
    make(
      [{ ...A }, { id: 2, name: 'B', start: '2026-03-04', end: '2026-03-06', deps: '1SS+2' }],
      OPTS,
    );
    expect(pathOf(1, 2)).toBe('M10 17H2V51H30');
    expect(host.querySelector('.gn-timeline-link')!.getAttribute('data-type')).toBe('SS');
    expect(barOf(2).classList.contains('gn-timeline-late')).toBe(false);
    grid.destroy();
    host.remove();

    make(
      [{ ...A }, { id: 2, name: 'B', start: '2026-03-03', end: '2026-03-04', deps: '1FF' }],
      OPTS,
    );
    expect(pathOf(1, 2)).toBe('M40 17H48V51H40');
    expect(headOf()).toBe('M40 51l5 -4v8z'); // pointing left, into the end
    grid.destroy();
    host.remove();

    make(
      [{ ...A }, { id: 2, name: 'B', start: '2026-03-01', end: '2026-03-01', deps: '1SF' }],
      OPTS,
    );
    expect(pathOf(1, 2)).toBe('M10 17H2V34H18V51H10');
  });

  it('counts the lag when a task is late, and names the link', () => {
    make(
      [{ ...A }, { id: 2, name: 'B', start: '2026-03-06', end: '2026-03-07', deps: '1FS+2' }],
      OPTS,
    );
    expect(barOf(2).classList.contains('gn-timeline-late')).toBe(true);
    expect(barOf(2).getAttribute('aria-label')).toBe(
      'B: Mar 6, 2026 – Mar 7, 2026; after A (FS+2); starts too early',
    );
  });

  it('schedules and finds the critical path by type', () => {
    make(
      [{ ...A }, { id: 2, name: 'B', start: '2026-03-03', end: '2026-03-04', deps: ['1SS+1'] }],
      { ...OPTS, autoSchedule: true, criticalPath: true },
    );
    drag(barOf(1), 130); // A starts 3-05: B may start a day later, 3-06
    expect([grid.getNode(2)!.data.start, grid.getNode(2)!.data.end]).toEqual([
      '2026-03-06',
      '2026-03-07',
    ]);
    grid.destroy();
    host.remove();

    // finish to finish, both ending on the 4th: both critical, the link too
    make([{ ...A }, { id: 2, name: 'B', start: '2026-03-03', end: '2026-03-04', deps: '1FF' }], {
      ...OPTS,
      criticalPath: true,
    });
    expect(host.querySelectorAll('.gn-body .gn-timeline-critical')).toHaveLength(2);
    expect(host.querySelector('.gn-timeline-arrow-critical')).not.toBeNull();
  });

  it('keeps the other links as they were when one is removed', () => {
    make(
      [
        { ...A },
        { id: 3, name: 'C', start: '2026-03-02', end: '2026-03-02', deps: [] },
        { id: 2, name: 'B', start: '2026-03-10', end: '2026-03-12', deps: ['3SS+1', 1] },
      ],
      OPTS,
    );
    const hit = host.querySelector<SVGPathElement>(
      '.gn-timeline-link-hit[data-from="1"][data-to="2"]',
    )!;
    hit.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    host.querySelector<HTMLElement>('.gn-menu-item[data-id="removeLink"]')!.click();
    expect(grid.getNode(2)!.data.deps).toEqual(['3SS+1']);
  });
});

describe('working days and holidays', () => {
  const WEEK: Partial<TimelineOptions<Task>> = {
    ...MARCH,
    dependsOn: 'deps',
    label: 'name',
    workingDays: [1, 2, 3, 4, 5],
  };
  const dates = (id: number) => {
    const r = grid.getNode(id)!.data;
    return [r.start, r.end];
  };
  const barOf = (id: number) =>
    host.querySelector<HTMLElement>(`.gn-row[data-row-id="${id}"] .gn-timeline-bar`)!;

  it('maps dates onto working time and back', async () => {
    const { calendarOf } = await import('../src/features/timeline/calendar');
    const { dayOf } = await import('../src/features/timeline/time');
    const cal = calendarOf<Task>({
      start: 's',
      workingDays: [1, 2, 3, 4, 5],
      holidays: ['2026-03-04'],
    });
    const day = (s: string) => dayOf(s)!;
    expect(cal.working(day('2026-03-03'))).toBe(true);
    expect(cal.working(day('2026-03-04'))).toBe(false); // the holiday
    expect(cal.working(day('2026-03-07'))).toBe(false); // Saturday
    // Monday the 2nd to Monday the 9th: four working days (the 4th is off)
    expect(cal.toWork(day('2026-03-09')) - cal.toWork(day('2026-03-02'))).toBe(4);
    // a weekend day maps to the Monday after it
    expect(cal.toWork(day('2026-03-08'))).toBe(cal.toWork(day('2026-03-09')));
    for (const d of ['2026-03-02', '2026-03-05', '2026-03-09', '1969-07-21', '2031-01-03'])
      expect(cal.fromWork(cal.toWork(day(d)))).toBe(day(d));
    expect(cal.fromWork(cal.toWork(day('2026-03-02')) + 2)).toBe(day('2026-03-05'));
    expect(cal.fromWork(cal.toWork(day('2026-03-03')) + 0.5)).toBe(day('2026-03-03') + 0.5);
  });

  it('shades the days off behind the bars, and in a scale of days', () => {
    make([{ id: 1, name: 'A', start: '2026-03-02', end: '2026-03-04' }], {
      ...WEEK,
      holidays: ['2026-03-04'],
      scale: 'day',
    });
    const box = host.querySelector<HTMLElement>('.gn-body .gn-timeline')!;
    const off = box.style.getPropertyValue('--gn-timeline-off-days');
    expect(off).toContain('var(--gn-timeline-off) 0px 10px'); // Sunday the 1st
    expect(off).toContain('var(--gn-timeline-off) 30px 40px'); // the holiday
    expect(off).toContain('var(--gn-timeline-off) 60px 80px'); // the weekend
    const offTicks = [...host.querySelectorAll('.gn-timeline-lower .gn-timeline-tick')]
      .filter((t) => t.classList.contains('gn-timeline-off'))
      .map((t) => t.textContent);
    expect(offTicks.slice(0, 4)).toEqual(['1', '4', '7', '8']);
    grid.destroy();
    host.remove();

    make([{ id: 1, name: 'A', start: '2026-03-02', end: '2026-03-04' }], MARCH);
    expect(
      host
        .querySelector<HTMLElement>('.gn-body .gn-timeline')!
        .style.getPropertyValue('--gn-timeline-off-days'),
    ).toBe('');
  });

  it('schedules over weekends and holidays, keeping the working days of each task', () => {
    make(
      [
        { id: 1, name: 'Dig', start: '2026-03-02', end: '2026-03-04', deps: [] },
        { id: 2, name: 'Pour', start: '2026-03-05', end: '2026-03-06', deps: [1] },
        { id: 3, name: 'Cure', start: '2026-03-09', end: '2026-03-11', deps: [2] },
      ],
      { ...WEEK, holidays: ['2026-03-10'], autoSchedule: true },
    );
    drag(barOf(1), 110); // Dig a day later: Tue 3-03 to Thu 3-05
    expect(dates(1)).toEqual(['2026-03-03', '2026-03-05']);
    // Pour: Friday, and Monday after the weekend (two working days)
    expect(dates(2)).toEqual(['2026-03-06', '2026-03-09']);
    // Cure: two working days (the holiday inside it never counted), not starting on the
    // holiday: Wednesday and Thursday
    expect(dates(3)).toEqual(['2026-03-11', '2026-03-12']);
  });

  it('counts lags and slack in working days', () => {
    const rows = (): Task[] => [
      { id: 1, name: 'A', start: '2026-03-06', end: '2026-03-06', deps: [] },
      { id: 2, name: 'B', start: '2026-03-09', end: '2026-03-09', deps: '1FS+1' },
    ];
    make(rows(), { ...WEEK, criticalPath: true });
    // a working day after Friday is Monday: B must start Tuesday
    expect(barOf(2).classList.contains('gn-timeline-late')).toBe(true);
    grid.destroy();
    host.remove();

    make(rows(), { ...MARCH, dependsOn: 'deps', label: 'name' });
    expect(barOf(2).classList.contains('gn-timeline-late')).toBe(false); // Saturday counts
    grid.destroy();
    host.remove();

    // Friday then Monday: no working day between them, so both are critical
    const plain = rows().map((r) => ({ ...r, deps: r.id === 2 ? [1] : [] }));
    make(plain, { ...WEEK, criticalPath: true });
    expect(host.querySelectorAll('.gn-body .gn-timeline-critical')).toHaveLength(2);
    grid.destroy();
    host.remove();
    make(plain, { ...MARCH, dependsOn: 'deps', criticalPath: true });
    expect(host.querySelectorAll('.gn-body .gn-timeline-critical')).toHaveLength(1);
  });
});

describe('moving bars from the keyboard', () => {
  const press = (k: string, init: KeyboardEventInit = {}) => {
    const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
    grid.elements.scroller.dispatchEvent(e);
    return e;
  };
  const dates = (id: number) => {
    const r = grid.getNode(id)!.data;
    return [r.start, r.end];
  };

  it('moves the focused bar with Alt+arrows, and its end with Alt+Shift+arrows', () => {
    vi.useFakeTimers();
    try {
      make([{ id: 1, name: 'Dig', start: '2026-03-02', end: '2026-03-04' }], {
        ...MARCH,
        label: 'name',
      });
      grid.setFocusedCell(0, 'plan');
      expect(press('ArrowRight', { altKey: true }).defaultPrevented).toBe(true);
      expect(dates(1)).toEqual(['2026-03-03', '2026-03-05']);
      vi.advanceTimersByTime(1000);
      expect(host.querySelector('.gn-live')!.textContent).toBe('Dig: Mar 3, 2026 – Mar 5, 2026');
      press('ArrowLeft', { altKey: true, shiftKey: true });
      press('ArrowLeft', { altKey: true, shiftKey: true });
      expect(dates(1)).toEqual(['2026-03-03', '2026-03-03']);
      // a bar keeps a day: the key is taken (Alt+← is Back), nothing moves
      expect(press('ArrowLeft', { altKey: true, shiftKey: true }).defaultPrevented).toBe(true);
      expect(dates(1)).toEqual(['2026-03-03', '2026-03-03']);
      press('ArrowRight', { altKey: true, shiftKey: true });
      expect(dates(1)).toEqual(['2026-03-03', '2026-03-04']);
      grid.undo();
      expect(dates(1)).toEqual(['2026-03-03', '2026-03-03']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaves the keys alone where a drag could not change the bar', () => {
    make([{ id: 1, name: 'Dig', start: '2026-03-02', end: '2026-03-04' }], {
      ...MARCH,
      draggable: false,
    });
    grid.setFocusedCell(0, 'plan');
    press('ArrowRight', { altKey: true });
    expect(dates(1)).toEqual(['2026-03-02', '2026-03-04']);
    grid.setFocusedCell(0, 'name');
    press('ArrowRight', { altKey: true });
    expect(dates(1)).toEqual(['2026-03-02', '2026-03-04']);
  });

  it('moves the tasks that wait, as a drag would', () => {
    make(
      [
        { id: 1, name: 'Dig', start: '2026-03-02', end: '2026-03-04', deps: [] },
        { id: 2, name: 'Pour', start: '2026-03-05', end: '2026-03-06', deps: [1] },
      ],
      { ...MARCH, dependsOn: 'deps', autoSchedule: true },
    );
    grid.setFocusedCell(0, 'plan');
    press('ArrowRight', { altKey: true });
    expect(dates(2)).toEqual(['2026-03-06', '2026-03-07']);
  });
});

describe('link edges', () => {
  const OPTS: Partial<TimelineOptions<Task>> = { ...MARCH, dependsOn: 'deps', label: 'name' };
  const rows = (): Task[] => [
    { id: 1, name: 'Dig', start: '2026-03-02', end: '2026-03-04', deps: [] },
    { id: 2, name: 'Pour', start: '2026-03-05', end: '2026-03-06', deps: [1] },
    { id: 3, name: 'Cure', start: '2026-03-07', end: '2026-03-08', deps: [2] },
  ];

  it('draws the arrows that touch frozen rows in the frozen band too', () => {
    make(rows(), OPTS, {}, { freeze: { rows: 1 } });
    const band = host.querySelector('.gn-frozen-rows .gn-timeline-links-frozen')!;
    expect(band).not.toBeNull();
    const ids = (layer: Element) =>
      [...layer.querySelectorAll('.gn-timeline-link')].map(
        (p) => `${p.getAttribute('data-from')}>${p.getAttribute('data-to')}`,
      );
    expect(ids(band)).toEqual(['1>2']);
    // the body draws them all, under the band
    const body = host.querySelector('.gn-body .gn-timeline-links:not(.gn-timeline-links-frozen)')!;
    expect(ids(body)).toEqual(['1>2', '2>3']);
    // and the band goes when the rows are unfrozen
    grid.freezePanes(null);
    expect(host.querySelector('.gn-timeline-links-frozen')?.isConnected ?? false).toBe(false);
  });

  it('keeps the connector dot inside the column at its right edge', () => {
    make(
      [
        { id: 1, name: 'Dig', start: '2026-03-02', end: '2026-03-04', deps: [] },
        { id: 2, name: 'End', start: '2026-03-28', end: '2026-03-30', deps: [] },
      ],
      OPTS,
    );
    const dots = [...host.querySelectorAll<HTMLElement>('.gn-body .gn-timeline-connector')];
    expect(dots.map((d) => d.style.left)).toEqual(['42px', '289px']);
  });
});

describe('pressing near an arrow', () => {
  it('leaves the connector dots out of where the arrows can be pressed', () => {
    make(
      [
        { id: 1, name: 'Dig', start: '2026-03-02', end: '2026-03-04', deps: [] },
        { id: 2, name: 'Pour', start: '2026-03-06', end: '2026-03-07', deps: [1] },
      ],
      { ...MARCH, dependsOn: 'deps', label: 'name' },
    );
    const hit = host.querySelector('.gn-timeline-link-hit')!;
    const id = /^url\(#(.+)\)$/.exec(hit.getAttribute('clip-path')!)![1];
    const clip = host.querySelector(`clipPath#${id} path`)!;
    expect(clip.getAttribute('clip-rule')).toBe('evenodd');
    // a hole over each dot: Dig's at 42px, Pour's at 72px, 10 pixels wide with 2 around
    expect(clip.getAttribute('d')).toMatch(/M40 \S+h14v14h-14z.*M70 \S+h14v14h-14z/);
  });

  it('focuses the cell when its bar is clicked without a drag', () => {
    make([{ id: 1, name: 'Dig', start: '2026-03-02', end: '2026-03-04' }], MARCH);
    const bar = host.querySelector<HTMLElement>('.gn-body .gn-timeline-bar')!;
    drag(bar, 100); // pressed and let go where it was pressed
    expect(grid.getFocusedCell()).toMatchObject({ rowIndex: 0, colId: 'plan' });
  });
});

describe('bar text colour', () => {
  it('reads white or near black on a row colour, by its luminance', async () => {
    const { textOn } = await import('../src/features/timeline/bar');
    expect(textOn('#2563eb')).toBe('#fff');
    expect(textOn('#ca8a04')).toBe('#111');
    expect(textOn('#fde047')).toBe('#111');
    expect(textOn('rgb(30, 41, 59)')).toBe('#fff');
    expect(textOn('#fff')).toBe('#111');
    expect(textOn('tomato')).toBe(null);
    make([{ id: 1, name: 'Dig', start: '2026-03-02', end: '2026-03-04' }], {
      ...MARCH,
      color: '#fde047',
    });
    const bar = host.querySelector<HTMLElement>('.gn-body .gn-timeline-bar')!;
    expect(bar.style.getPropertyValue('--gn-timeline-text')).toBe('#111');
  });
});
