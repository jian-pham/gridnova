import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type ColumnDef, type Grid, type GridOptions } from '../src';
import { progressRenderer, sliderEditor, snapValue } from '../src/ui/renderers/slider';

interface Row {
  id: number;
  name: string;
  level: number | null;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(col: Partial<ColumnDef<Row>> = {}, extra: Partial<GridOptions<Row>> = {}) {
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    columns: [
      { field: 'name' },
      { field: 'level', editor: sliderEditor({ step: 5 }), renderer: progressRenderer(), ...col },
    ],
    rowData: [
      { id: 1, name: 'Ann', level: 40 },
      { id: 2, name: 'Bob', level: null },
    ],
    getRowId: (r) => r.id,
    editable: true,
    ...extra,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const key = (target: Element, k: string) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
const thumb = () => host.querySelector<HTMLElement>('.gn-editor-slider .gn-slider-thumb')!;
const now = () => thumb().getAttribute('aria-valuenow');
const cell = (r: number) =>
  host.querySelector<HTMLElement>(`.gn-row[data-r="${r}"] .gn-cell[data-c="1"]`)!;

/** A pointer event; jsdom has no PointerEvent constructor everywhere. */
function pointer(target: Element, type: string, clientX: number) {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, button: 0 });
  Object.defineProperty(e, 'pointerId', { value: 1 });
  target.dispatchEvent(e);
}

describe('snapValue', () => {
  it('clamps and snaps to the steps from min', () => {
    expect(snapValue(42, 0, 100, 5)).toBe(40);
    expect(snapValue(43, 0, 100, 5)).toBe(45);
    expect(snapValue(120, 0, 100, 5)).toBe(100);
    expect(snapValue(-3, 0, 100, 5)).toBe(0);
    expect(snapValue(0.30000000000000004, 0, 1, 0.1)).toBe(0.3);
    expect(snapValue(7, 1, 10, 3)).toBe(7);
    expect(snapValue(10, 1, 10, 4)).toBe(9); // the last step that fits
    expect(snapValue(NaN, 2, 10, 1)).toBe(2);
  });
});

describe('slider editor', () => {
  it('is a focused slider with its ARIA values and the value shown', () => {
    make();
    grid.startEditing(0, 1);
    const t = thumb();
    expect(document.activeElement).toBe(t);
    expect(t.getAttribute('role')).toBe('slider');
    expect(t.getAttribute('aria-valuemin')).toBe('0');
    expect(t.getAttribute('aria-valuemax')).toBe('100');
    expect(now()).toBe('40');
    expect(t.getAttribute('aria-valuetext')).toBe('40');
    expect(host.querySelector('.gn-slider-value')!.textContent).toBe('40');
    expect(t.style.insetInlineStart).toBe('40%');
    expect(host.querySelector<HTMLElement>('.gn-slider-fill')!.style.inlineSize).toBe('40%');
  });

  it('moves with the arrows, PageUp/PageDown, Home and End, and saves with Enter', () => {
    make();
    grid.startEditing(0, 1);
    key(thumb(), 'ArrowRight');
    expect(now()).toBe('45');
    key(thumb(), 'ArrowDown');
    key(thumb(), 'ArrowDown');
    expect(now()).toBe('35');
    key(thumb(), 'PageUp');
    expect(now()).toBe('45');
    key(thumb(), 'PageDown');
    key(thumb(), 'PageDown');
    expect(now()).toBe('25');
    key(thumb(), 'End');
    expect(now()).toBe('100');
    key(thumb(), 'ArrowUp');
    expect(now()).toBe('100');
    key(thumb(), 'Home');
    expect(now()).toBe('0');
    key(thumb(), 'ArrowRight');
    // the keys stay in the editor: the grid's focus has not moved
    expect(grid.getFocusedCell()).toMatchObject({ rowIndex: 0, colId: 'level' });
    key(thumb(), 'Enter');
    expect(grid.isEditing).toBe(false);
    expect(grid.getValue(1, 'level')).toBe(5);
    expect(grid.getFocusedCell()).toMatchObject({ rowIndex: 1 });
  });

  it('mirrors the arrows and the pointer right to left', () => {
    make({}, { rtl: true });
    grid.startEditing(0, 1);
    key(thumb(), 'ArrowLeft');
    expect(now()).toBe('45');
    const track = host.querySelector<HTMLElement>('.gn-slider-track')!;
    track.getBoundingClientRect = () =>
      ({ left: 0, right: 200, width: 200, top: 0, bottom: 4, height: 4 }) as DOMRect;
    pointer(track, 'pointerdown', 150); // a quarter from the right edge
    expect(now()).toBe('25');
  });

  it('follows a pointer drag along the track, snapped to the step', () => {
    make({ editor: sliderEditor({ min: 10, max: 20, step: 2 }) });
    grid.startEditing(0, 1);
    const track = host.querySelector<HTMLElement>('.gn-slider-track')!;
    track.getBoundingClientRect = () =>
      ({ left: 100, right: 200, width: 100, top: 0, bottom: 4, height: 4 }) as DOMRect;
    expect(now()).toBe('20'); // 40 clamped to max
    pointer(track, 'pointerdown', 100);
    expect(now()).toBe('10');
    expect(host.querySelector('.gn-slider-dragging')).not.toBeNull();
    pointer(track, 'pointermove', 131); // 13.1 → 14
    expect(now()).toBe('14');
    pointer(track, 'pointerup', 131);
    pointer(track, 'pointermove', 190); // no longer dragging
    expect(now()).toBe('14');
    expect(host.querySelector('.gn-slider-dragging')).toBeNull();
    key(thumb(), 'Enter');
    expect(grid.getValue(1, 'level')).toBe(14);
  });

  it('keeps a blank cell blank when untouched, and hides the value with showValue: false', () => {
    make({ editor: sliderEditor({ showValue: false }) });
    grid.startEditing(1, 1);
    expect(host.querySelector('.gn-slider-value')).toBeNull();
    expect(now()).toBe('0');
    key(thumb(), 'Enter');
    expect(grid.getValue(2, 'level')).toBeNull();
  });

  it('cancels with Escape', () => {
    make();
    grid.startEditing(0, 1);
    key(thumb(), 'End');
    key(thumb(), 'Escape');
    expect(grid.getValue(1, 'level')).toBe(40);
  });
});

describe('progress renderer', () => {
  it('draws a bar with the number as a progressbar', () => {
    make();
    const bar = cell(0).querySelector<HTMLElement>('.gn-progress')!;
    expect(bar.getAttribute('role')).toBe('progressbar');
    expect(bar.getAttribute('aria-valuenow')).toBe('40');
    expect(bar.getAttribute('aria-valuemax')).toBe('100');
    expect(bar.querySelector<HTMLElement>('.gn-progress-fill')!.style.inlineSize).toBe('40%');
    expect(bar.querySelector('.gn-progress-text')!.textContent).toBe('40');
    expect(cell(1).querySelector('.gn-progress')).toBeNull(); // blank: nothing
  });

  it('takes a range, a color and hides the number, clamping the bar', () => {
    make({ renderer: progressRenderer({ min: 0, max: 20, color: 'green', showValue: false }) });
    const bar = cell(0).querySelector<HTMLElement>('.gn-progress')!;
    expect(bar.querySelector<HTMLElement>('.gn-progress-fill')!.style.inlineSize).toBe('100%');
    expect(bar.classList.contains('gn-progress-full')).toBe(true);
    expect(bar.getAttribute('aria-valuenow')).toBe('20');
    expect(bar.style.getPropertyValue('--gn-progress-color')).toBe('green');
    expect(bar.querySelector('.gn-progress-text')).toBeNull();
  });

  it('exports the plain value', () => {
    make();
    expect(grid.getCsv()).toContain('40');
    expect(grid.getCsv()).not.toContain('gn-progress');
  });
});
