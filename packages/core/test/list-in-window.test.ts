import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type ColumnDef, type Grid } from '../src';
import { treeSelectEditor } from '../src/editing/treeSelect';

interface Row {
  id: number;
  place: string;
}

const LINE = 32;
const tall = window.innerHeight;
let host: HTMLElement;
let grid: Grid<Row>;

/** jsdom lays nothing out: the cell stands at `top`, and a list is as tall as its lines, 240 at most. */
function open(column: Partial<ColumnDef<Row>>, screen: number, top: number) {
  Object.defineProperty(window, 'innerHeight', { value: screen, configurable: true });
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.classList.contains('gn-list') ? Math.min(240, this.children.length * LINE) : 0;
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return this.matches('.gn-editor, .gn-editor *')
      ? new DOMRect(10, top, 100, 36)
      : new DOMRect(0, 0, 0, 0);
  });
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    columns: [{ field: 'place', header: 'Place', ...column }],
    rowData: [{ id: 1, place: '1' }],
    getRowId: (r) => r.id,
    editable: true,
  });
  grid.startEditing(0, 0);
}
const place = () => {
  const { top, maxHeight } = host.querySelector<HTMLElement>('.gn-list')!.style;
  return { top, maxHeight };
};
const many: Partial<ColumnDef<Row>> = {
  type: 'select',
  options: Array.from({ length: 12 }, (_, i) => String(i)),
};

afterEach(() => {
  grid.destroy();
  host.remove();
  vi.restoreAllMocks();
  Object.defineProperty(window, 'innerHeight', { value: tall, configurable: true });
});

describe('the list of a select', () => {
  it('opens under its cell when it fits there', () => {
    open(many, 800, 400);
    expect(place()).toEqual({ top: '438px', maxHeight: '' });
  });

  it('opens over its cell when it would run past the window, even with 200 px free', () => {
    // 202 px are free under the cell, and the list takes 240
    open(many, 720, 482);
    expect(place()).toEqual({ top: '240px', maxHeight: '' });
  });

  it('is cut to the roomier side when it fits on neither', () => {
    open(many, 300, 100);
    expect(place()).toEqual({ top: '138px', maxHeight: '158px' });
  });
});

describe('the list of a tree select', () => {
  it('is placed anew when a branch opens', () => {
    const children = Array.from({ length: 8 }, (_, i) => ({ value: `c${i}`, label: `C${i}` }));
    open(
      { editor: treeSelectEditor<Row>({ tree: [{ value: 'a', label: 'A', children }] }) },
      720,
      560,
    );
    expect(place()).toEqual({ top: '598px', maxHeight: '' });
    host
      .querySelector('.gn-editor input')!
      .dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
      );
    host
      .querySelector('.gn-editor input')!
      .dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }),
      );
    expect(host.querySelectorAll('.gn-tree-item')).toHaveLength(9);
    expect(place()).toEqual({ top: '318px', maxHeight: '' });
  });
});
