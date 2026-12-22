import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type Grid } from '../src';

interface Row {
  id: number;
  name: string;
}

const hosts: HTMLElement[] = [];
const grids: Grid<Row>[] = [];
const RH = 34;

function make(rows: Row[], extra = {}): Grid<Row> {
  const host = document.createElement('div');
  document.body.appendChild(host);
  hosts.push(host);
  const g = createGrid<Row>(host, {
    columns: [{ field: 'name', rowDrag: true }],
    rowData: rows,
    getRowId: (r) => r.id,
    ...extra,
  });
  grids.push(g);
  return g;
}

/** Puts a grid's root at a place on the screen (jsdom has no layout). */
function placeAt(g: Grid<Row>, left: number) {
  const root = g.elements.root;
  root.getBoundingClientRect = () =>
    ({ left, right: left + 200, top: 0, bottom: 400, width: 200, height: 400 }) as DOMRect;
}

afterEach(() => {
  grids.splice(0).forEach((g) => g.destroy());
  hosts.splice(0).forEach((h) => h.remove());
});

const mouse = (target: EventTarget, type: string, x = 0, y = 0) =>
  target.dispatchEvent(
    new MouseEvent(type, { bubbles: true, button: 0, buttons: 1, clientX: x, clientY: y }),
  );
const names = (g: Grid<Row>) => g.getDisplayedRows().map((r) => r.name);
const handle = (g: Grid<Row>, i: number) =>
  g.elements.root.querySelector<HTMLElement>(`.gn-row[data-r="${i}"] .gn-row-drag`)!;

describe('dragging rows to another grid', () => {
  it('moves a row to where the line shows in the other grid', () => {
    const a = make([
      { id: 1, name: 'Ann' },
      { id: 2, name: 'Bob' },
    ]);
    const b = make([
      { id: 10, name: 'Xia' },
      { id: 11, name: 'Yan' },
    ]);
    placeAt(a, 0);
    placeAt(b, 300);
    a.addRowDropTarget(b);
    mouse(handle(a, 0), 'mousedown');
    mouse(document, 'mousemove', 350, RH * 0.8); // lower half of Xia
    expect(b.elements.root.classList.contains('gn-row-drop-over')).toBe(true);
    const line = b.elements.root.querySelector<HTMLElement>('.gn-row-drop')!;
    expect(line.style.top).toBe(`${RH - 1}px`);
    mouse(document, 'mouseup', 350, RH * 0.8);
    expect(names(b)).toEqual(['Xia', 'Ann', 'Yan']);
    expect(b.getChanges().added.map((r) => r.name)).toEqual(['Ann']);
    // the row left this grid as a deleted row (saved with the next save)
    expect(a.getChanges().deleted.map((r) => r.name)).toEqual(['Ann']);
    expect(b.elements.root.querySelector('.gn-row-drop')).toBeNull();
  });

  it('copies with copy, shows handles on a sorted grid, and drops on elements', () => {
    const a = make([{ id: 1, name: 'Ann' }], {
      initialState: { sort: [{ colId: 'name', dir: 'asc' }] },
    });
    // sorted: no handles until there is somewhere to drop
    expect(handle(a, 0)).toBeNull();
    const b = make([]);
    placeAt(a, 0);
    placeAt(b, 300);
    a.addRowDropTarget(b, { copy: true });
    expect(handle(a, 0)).not.toBeNull();
    mouse(handle(a, 0), 'mousedown');
    mouse(document, 'mousemove', 320, 50);
    mouse(document, 'mouseup', 320, 50);
    expect(names(b)).toEqual(['Ann']);
    expect(a.getChanges().deleted).toEqual([]);

    const bin = document.createElement('div');
    document.body.appendChild(bin);
    hosts.push(bin);
    bin.getBoundingClientRect = () => ({ left: 600, right: 700, top: 0, bottom: 100 }) as DOMRect;
    const onDrop = vi.fn();
    const remove = a.addRowDropTarget(bin, { onDrop });
    mouse(handle(a, 0), 'mousedown');
    mouse(document, 'mousemove', 650, 50);
    expect(bin.classList.contains('gn-row-drop-over')).toBe(true);
    mouse(document, 'mouseup', 650, 50);
    expect(onDrop.mock.calls[0][0].rows).toEqual([{ id: 1, name: 'Ann' }]);
    expect(bin.classList.contains('gn-row-drop-over')).toBe(false);
    remove();
  });
});
