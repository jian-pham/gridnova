import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type ColumnDef, type Grid, type GridOptions } from '../src';
import { clampRating, ratingEditor, ratingRenderer } from '../src/ui/renderers/rating';

interface Row {
  id: number;
  name: string;
  stars: number | null;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(col: Partial<ColumnDef<Row>> = {}, extra: Partial<GridOptions<Row>> = {}) {
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    columns: [
      { field: 'name' },
      { field: 'stars', renderer: ratingRenderer(), editor: ratingEditor(), ...col },
    ],
    rowData: [
      { id: 1, name: 'Ann', stars: 2 },
      { id: 2, name: 'Bob', stars: null },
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

const key = (target: Element, k: string, init: KeyboardEventInit = {}) =>
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }),
  );
const rating = (r: number) =>
  host.querySelector<HTMLElement>(`.gn-row[data-r="${r}"] .gn-cell[data-c="1"] .gn-rating`)!;
const star = (r: number, v: number) =>
  rating(r).querySelector<HTMLElement>(`.gn-rating-star[data-v="${v}"]`)!;
const fills = (box: HTMLElement) =>
  [...box.querySelectorAll<HTMLElement>('.gn-rating-star')].map((s) =>
    s.style.getPropertyValue('--gn-star-fill'),
  );
const click = (target: Element, init: MouseEventInit = {}) =>
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, ...init }));
const editor = () => host.querySelector<HTMLElement>('.gn-editor-rating')!;

describe('rating renderer', () => {
  it('draws max stars filled to the value, as an image with a label', () => {
    make();
    const box = rating(0);
    expect(box.querySelectorAll('.gn-rating-star')).toHaveLength(5);
    expect(fills(box)).toEqual(['100%', '100%', '0%', '0%', '0%']);
    expect(box.getAttribute('role')).toBe('img');
    expect(box.getAttribute('aria-label')).toBe('2 of 5 stars');
    expect(fills(rating(1)).every((f) => f === '0%')).toBe(true);
  });

  it('takes max, half stars and a label from localeText', () => {
    make(
      { renderer: ratingRenderer({ max: 10, allowHalf: true }) },
      { localeText: { ratingValue: '{value}/{max}' } as never },
    );
    grid.setValue(1, 'stars', 3.5);
    const box = rating(0);
    expect(box.querySelectorAll('.gn-rating-star')).toHaveLength(10);
    expect(fills(box).slice(2, 5)).toEqual(['100%', '50%', '0%']);
    expect(box.getAttribute('aria-label')).toBe('3.5/10');
  });

  it('clamps and rounds values', () => {
    expect(clampRating(7, 5)).toBe(5);
    expect(clampRating(-1, 5)).toBe(0);
    expect(clampRating(2.4, 5)).toBe(2);
    expect(clampRating(2.4, 5, true)).toBe(2.5);
    expect(clampRating('x', 5)).toBe(0);
  });

  it('sets the value with a click, and clears it with a click on the current value', () => {
    make();
    click(star(0, 4));
    expect(grid.getValue(1, 'stars')).toBe(4);
    expect(grid.canUndo).toBe(true);
    click(star(0, 4));
    expect(grid.getValue(1, 'stars')).toBeNull();
    grid.undo();
    expect(grid.getValue(1, 'stars')).toBe(4);
  });

  it('previews the star under the pointer and restores on leave', () => {
    make();
    star(0, 4).dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    expect(rating(0).classList.contains('gn-rating-preview')).toBe(true);
    expect(fills(rating(0))[3]).toBe('100%');
    rating(0).dispatchEvent(new MouseEvent('mouseleave'));
    expect(fills(rating(0))[3]).toBe('0%');
  });

  it('gives half a star on the start half, mirrored right to left', () => {
    for (const rtl of [false, true]) {
      make({ renderer: ratingRenderer({ allowHalf: true }) }, { rtl });
      const s = star(0, 3);
      s.getBoundingClientRect = () =>
        ({ left: 100, right: 120, width: 20, top: 0, bottom: 20, height: 20 }) as DOMRect;
      // the left half: the start in LTR, the end in RTL
      click(s, { clientX: 104 });
      expect(grid.getValue(1, 'stars')).toBe(rtl ? 3 : 2.5);
      grid.destroy();
      host.remove();
    }
  });

  it('does nothing in a read-only cell or with readOnly', () => {
    make({ editable: false });
    expect(rating(0).classList.contains('gn-rating-interactive')).toBe(false);
    click(star(0, 5));
    expect(grid.getValue(1, 'stars')).toBe(2);
    grid.destroy();
    host.remove();
    make({ renderer: ratingRenderer({ readOnly: true }) });
    click(star(0, 5));
    expect(grid.getValue(1, 'stars')).toBe(2);
  });

  it('sets the value from a digit typed on the focused cell', () => {
    make();
    grid.setFocusedCell(0, 'stars');
    key(grid.elements.scroller, '4');
    expect(grid.getValue(1, 'stars')).toBe(4);
    expect(grid.isEditing).toBe(false);
    key(grid.elements.scroller, '9'); // above max: nothing, and no editor either
    expect(grid.getValue(1, 'stars')).toBe(4);
    expect(grid.isEditing).toBe(false);
    key(grid.elements.scroller, '0');
    expect(grid.getValue(1, 'stars')).toBeNull();
    // other columns still start the editor with the key
    grid.setFocusedCell(0, 'name');
    key(grid.elements.scroller, '3');
    expect(grid.isEditing).toBe(true);
  });

  it('colors the stars with the color option', () => {
    make({ renderer: ratingRenderer({ color: 'red' }) });
    expect(rating(0).style.getPropertyValue('--gn-rating-color')).toBe('red');
  });
});

describe('rating editor', () => {
  it('is a focused slider that the arrows, Home, End and digits move', () => {
    make();
    grid.startEditing(0, 1);
    const ed = editor();
    expect(ed.classList.contains('gn-editor')).toBe(true);
    expect(document.activeElement).toBe(ed);
    expect(ed.getAttribute('role')).toBe('slider');
    expect(ed.getAttribute('aria-valuemin')).toBe('0');
    expect(ed.getAttribute('aria-valuemax')).toBe('5');
    expect(ed.getAttribute('aria-valuenow')).toBe('2');
    expect(ed.getAttribute('aria-valuetext')).toBe('2 of 5 stars');
    key(ed, 'ArrowRight');
    expect(ed.getAttribute('aria-valuenow')).toBe('3');
    key(ed, 'ArrowLeft');
    key(ed, 'ArrowLeft');
    expect(ed.getAttribute('aria-valuenow')).toBe('1');
    key(ed, 'End');
    expect(ed.getAttribute('aria-valuenow')).toBe('5');
    key(ed, 'ArrowRight'); // stays at max
    expect(ed.getAttribute('aria-valuenow')).toBe('5');
    key(ed, 'Home');
    expect(ed.getAttribute('aria-valuenow')).toBe('0');
    key(ed, '4');
    expect(ed.getAttribute('aria-valuenow')).toBe('4');
    // the arrows do not move the grid's focus
    expect(grid.isEditing).toBe(true);
    key(ed, 'Enter');
    expect(grid.isEditing).toBe(false);
    expect(grid.getValue(1, 'stars')).toBe(4);
    expect(grid.getFocusedCell()).toMatchObject({ rowIndex: 1, colId: 'stars' });
  });

  it('mirrors the arrows right to left and steps by half stars', () => {
    make({ editor: ratingEditor({ allowHalf: true }) }, { rtl: true });
    grid.startEditing(0, 1);
    key(editor(), 'ArrowLeft');
    expect(editor().getAttribute('aria-valuenow')).toBe('2.5');
    key(editor(), 'ArrowRight');
    key(editor(), 'ArrowRight');
    expect(editor().getAttribute('aria-valuenow')).toBe('1.5');
  });

  it('picks with a click and cancels with Escape', () => {
    make();
    grid.setFocusedCell(0, 'name');
    grid.startEditing(0, 1);
    click(editor().querySelector('.gn-rating-star[data-v="5"]')!);
    expect(editor().getAttribute('aria-valuenow')).toBe('5');
    key(editor(), 'Escape');
    expect(grid.getValue(1, 'stars')).toBe(2);
    // a blank cell left blank stays blank
    grid.startEditing(1, 1);
    expect(editor().getAttribute('aria-valuenow')).toBe('0');
    key(editor(), 'Enter');
    expect(grid.getValue(2, 'stars')).toBeNull();
  });

  it('works as a factory on its own', () => {
    let committed = false;
    const ed = ratingEditor({ max: 3 })({
      value: 1,
      initialKey: '3',
      column: { header: 'Stars', colId: 'stars', def: {} },
      commit: () => (committed = true),
    } as never);
    expect(ed.el.getAttribute('aria-valuenow')).toBe('3');
    expect(ed.getValue()).toBe(3);
    expect(committed).toBe(false);
  });
});
