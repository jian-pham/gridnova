import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  name: string;
  parentId?: number | null;
  children?: Row[];
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [{ field: 'name', rowDrag: true }],
    rowData: [
      { id: 1, name: 'Ann' },
      { id: 2, name: 'Bob' },
      { id: 3, name: 'Cid' },
      { id: 4, name: 'Dan' },
    ],
    getRowId: (r) => r.id,
    ...options,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const names = () => grid.getDisplayedRows().map((r) => r.name);
const RH = 34;

function mouse(target: EventTarget, type: string, clientY = 0) {
  target.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientY }));
}

describe('moving rows', () => {
  it('moves rows and undoes the move', () => {
    grid = make();
    const onMoved = vi.fn();
    grid.on('rowsMoved', onMoved);
    expect(grid.moveRows([1], 3, 'after')).toBe(true);
    expect(names()).toEqual(['Bob', 'Cid', 'Ann', 'Dan']);
    expect(onMoved).toHaveBeenCalledTimes(1);
    expect(onMoved.mock.calls[0][0].position).toBe('after');
    grid.moveRows([2, 4], 1, 'before');
    expect(names()).toEqual(['Cid', 'Bob', 'Dan', 'Ann']);
    grid.undo();
    expect(names()).toEqual(['Bob', 'Cid', 'Ann', 'Dan']);
    grid.undo();
    expect(names()).toEqual(['Ann', 'Bob', 'Cid', 'Dan']);
    grid.redo();
    expect(names()).toEqual(['Bob', 'Cid', 'Ann', 'Dan']);
  });

  it('can be canceled, and refuses sorted rows and drops on a moved row', () => {
    grid = make();
    grid.on('beforeRowMove', (e) => e.cancel());
    expect(grid.moveRows([1], 3)).toBe(false);
    grid.destroy();
    grid = make({ initialState: { sort: [{ colId: 'name', dir: 'desc' }] } });
    expect(grid.moveRows([1], 3)).toBe(false);
    grid.destroy();
    grid = make();
    expect(grid.moveRows([1, 2], 2)).toBe(false);
    expect(grid.moveRows([1], 2, 'inside')).toBe(false); // not tree data
    expect(host.querySelectorAll('.gn-row-drag').length).toBe(4);
  });

  it('moves tree rows into another row, nested data', () => {
    const rows: Row[] = [
      { id: 1, name: 'A', children: [{ id: 2, name: 'A1' }] },
      { id: 3, name: 'B', children: [] },
    ];
    grid = make({ rowData: rows, treeData: { defaultExpanded: true } });
    grid.moveRows([2], 3, 'inside');
    expect(names()).toEqual(['A', 'B', 'A1']);
    expect(rows[0].children).toEqual([]);
    expect(rows[1].children!.map((r) => r.name)).toEqual(['A1']);
    // a row cannot go inside itself or its own children
    expect(grid.moveRows([3], 2, 'inside')).toBe(false);
    grid.undo();
    expect(names()).toEqual(['A', 'A1', 'B']);
  });

  it('changes the parent field of flat tree data', () => {
    grid = make({
      rowData: [
        { id: 1, name: 'A', parentId: null },
        { id: 2, name: 'A1', parentId: 1 },
        { id: 3, name: 'B', parentId: null },
      ],
      treeData: { parentIdField: 'parentId', defaultExpanded: true },
    });
    grid.moveRows([2], 3, 'inside');
    const changes = grid.getChanges();
    expect(changes.changed.map((r) => [r.name, r.parentId])).toEqual([['A1', 3]]);
    grid.moveRows([2], 1, 'before');
    expect(names()).toEqual(['A1', 'A', 'B']);
    expect(grid.getChanges().changed.map((r) => r.parentId)).toEqual([null]);
  });
});

describe('dragging rows', () => {
  const handle = (i: number) =>
    host.querySelector<HTMLElement>(`.gn-row[data-r="${i}"] .gn-row-drag`)!;

  it('drops a row where the line shows', () => {
    grid = make();
    mouse(handle(0), 'mousedown');
    expect(host.querySelector('.gn-row-dragging')).not.toBeNull();
    mouse(document, 'mousemove', 2 * RH + RH * 0.8); // lower half of Cid
    const line = host.querySelector<HTMLElement>('.gn-row-drop')!;
    expect(line.hidden).toBe(false);
    expect(line.style.top).toBe(`${3 * RH - 1}px`);
    mouse(document, 'mouseup');
    expect(names()).toEqual(['Bob', 'Cid', 'Ann', 'Dan']);
    expect(host.querySelector('.gn-row-drop')).toBeNull();
    // the handle press did not start a range selection
    expect(grid.getDisplayedRows().length).toBe(4);
  });

  it('drops inside a tree row and cancels with Escape', () => {
    grid = make({
      rowData: [
        { id: 1, name: 'A', children: [] },
        { id: 2, name: 'B', children: [] },
      ],
      treeData: true,
    });
    mouse(handle(1), 'mousedown');
    mouse(document, 'mousemove', RH * 0.5); // middle of A
    expect(host.querySelector('.gn-row-drop-inside')).not.toBeNull();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    mouse(document, 'mouseup');
    expect(names()).toEqual(['A', 'B']);

    mouse(handle(1), 'mousedown');
    mouse(document, 'mousemove', RH * 0.5);
    mouse(document, 'mouseup');
    expect(names()).toEqual(['A', 'B']);
    expect(grid.getNode(2)!.parent!.id).toBe('1');
  });

  it('keeps the drop shown while the pointer trembles on a zone border', () => {
    grid = make({
      rowData: [
        { id: 1, name: 'A', children: [] },
        { id: 2, name: 'B', children: [] },
      ],
      treeData: true,
    });
    const marker = () => {
      const m = host.querySelector<HTMLElement>('.gn-row-drop')!;
      return m.hidden ? 'hidden' : m.classList.contains('gn-row-drop-inside') ? 'box' : 'line';
    };
    const border = RH * 0.25; // above it: before A; below it: into A
    mouse(handle(1), 'mousedown');
    mouse(document, 'mousemove', border - 2);
    expect(marker()).toBe('line');
    for (const dy of [1, -1, 2, -2, 3]) {
      mouse(document, 'mousemove', border + dy);
      expect(marker()).toBe('line');
    }
    // well past the border the box takes over, and holds the same way back
    mouse(document, 'mousemove', RH * 0.5);
    expect(marker()).toBe('box');
    for (const dy of [1, -1, -3]) {
      mouse(document, 'mousemove', border + dy);
      expect(marker()).toBe('box');
    }
    mouse(document, 'mousemove', border - 5);
    expect(marker()).toBe('line');
    // the drop made is the one shown
    mouse(document, 'mouseup');
    expect(names()).toEqual(['B', 'A']);
  });

  it('puts the line on whole device pixels at a display scale of 125%', () => {
    grid = make();
    const ratio = vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(1.25);
    // the body starts part way into a pixel, as it often does on a page
    const base = 99.375;
    const body = host.querySelector<HTMLElement>('.gn-body')!;
    vi.spyOn(body, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, base, 400, 4 * RH));
    mouse(handle(0), 'mousedown');
    for (const r of [1, 2, 3]) {
      mouse(document, 'mousemove', base + r * RH + RH * 0.8);
      const line = host.querySelector<HTMLElement>('.gn-row-drop')!;
      // 3 device pixels thick, starting on a device pixel, centred on the row border
      expect(line.style.getPropertyValue('--gn-row-drop-size')).toBe('2.4px');
      const top = (base + parseFloat(line.style.top)) * 1.25;
      expect(Math.abs(top - Math.round(top))).toBeLessThan(1e-6);
      expect(Math.abs(parseFloat(line.style.top) + 1.2 - (r + 1) * RH)).toBeLessThanOrEqual(0.4);
    }
    mouse(document, 'mouseup');
    ratio.mockRestore();
  });
});
