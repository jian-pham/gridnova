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
  target.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, buttons: 1, clientY }));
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

  const TREE: Partial<GridOptions<Row>> = {
    rowData: [
      {
        id: 1,
        name: 'A',
        children: [
          { id: 2, name: 'A1' },
          { id: 3, name: 'A2' },
        ],
      },
      { id: 4, name: 'B', children: [] },
    ],
    treeData: { defaultExpanded: true },
  };
  const action = () => document.querySelector('.gn-row-drag-action')?.textContent;
  const parentRow = () => {
    const p = host.querySelector<HTMLElement>('.gn-row-drop-parent')!;
    return p.hidden ? null : parseFloat(p.style.top) / RH;
  };

  it('says where the rows go, and tints their new parent', () => {
    grid = make(TREE);
    mouse(handle(3), 'mousedown'); // B
    expect(document.querySelector('.gn-row-drag-ghost')).toBeNull(); // not before it moves
    mouse(document, 'mousemove', RH * 2.1); // top of A2
    expect(document.querySelector('.gn-row-drag-name')!.textContent).toBe('B');
    expect(action()).toBe('In A, before A2');
    expect(parentRow()).toBe(0);
    expect(host.querySelector('.gn-row-drop-level')).not.toBeNull();
    mouse(document, 'mousemove', RH * 2.5);
    expect(action()).toBe('Into A2');
    expect(parentRow()).toBeNull(); // the box is the parent already
    mouse(document, 'mousemove', RH * 0.1);
    expect(action()).toBe('Before A');
    expect(parentRow()).toBeNull();
    mouse(document, 'mouseup');
    expect(names()).toEqual(['B', 'A', 'A1', 'A2']);
    expect(document.querySelector('.gn-row-drag-ghost')).toBeNull();
    expect(host.querySelector('.gn-row-drop-parent')).toBeNull();
  });

  it('shows that a row cannot go below itself', () => {
    grid = make(TREE);
    mouse(handle(0), 'mousedown'); // A
    mouse(document, 'mousemove', RH * 1.5); // A1
    const box = host.querySelector<HTMLElement>('.gn-row-drop-blocked')!;
    expect(box.hidden).toBe(false);
    expect(parseFloat(box.style.top)).toBe(RH);
    expect(action()).toBe('Cannot go inside itself');
    mouse(document, 'mousemove', RH * 0.5); // back over itself: nothing to say
    expect(box.hidden).toBe(true);
    expect(action()).toBe('');
    mouse(document, 'mousemove', RH * 1.5);
    mouse(document, 'mouseup');
    expect(names()).toEqual(['A', 'A1', 'A2', 'B']);
    expect(host.querySelector('.gn-shake')).not.toBeNull();
  });

  it('does not refuse a first child over the lower edge of its parent', () => {
    grid = make(TREE);
    mouse(handle(1), 'mousedown'); // A1
    mouse(document, 'mousemove', RH * 0.9);
    expect(host.querySelector('.gn-row-drop-blocked')).toBeNull();
    expect(action()).toBe('');
    mouse(document, 'mouseup');
  });

  it('opens a closed parent when the pointer rests on it', () => {
    vi.useFakeTimers();
    try {
      grid = make({ ...TREE, treeData: true });
      expect(names()).toEqual(['A', 'B']);
      mouse(handle(1), 'mousedown'); // B
      mouse(document, 'mousemove', RH * 0.5);
      vi.advanceTimersByTime(300);
      mouse(document, 'mousemove', RH * 0.1); // left the middle: the wait starts again
      vi.advanceTimersByTime(300);
      mouse(document, 'mousemove', RH * 0.5);
      vi.advanceTimersByTime(300);
      mouse(document, 'mousemove', RH * 0.55); // moving within it does not
      expect(names()).toEqual(['A', 'B']);
      vi.advanceTimersByTime(250);
      expect(names()).toEqual(['A', 'A1', 'A2', 'B']);
      mouse(document, 'mousemove', RH * 2.1);
      expect(action()).toBe('In A, before A2');
      mouse(document, 'mouseup');
      expect(names()).toEqual(['A', 'A1', 'B', 'A2']);
      // a drag that ended opens nothing
      grid.toggleNode('1', false);
      grid.moveRows([4], 1, 'after');
      mouse(handle(1), 'mousedown');
      mouse(document, 'mousemove', RH * 0.5);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      vi.advanceTimersByTime(1000);
      expect(grid.getNode(1)!.expanded).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('ends a drag whose release the page did not see, leaving no marker', () => {
    grid = make(TREE);
    mouse(handle(3), 'mousedown');
    mouse(document, 'mousemove', RH * 1.5);
    document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 0 }));
    expect(host.querySelector('.gn-row-drop')).toBeNull();
    mouse(document, 'mouseup');
    expect(names()).toEqual(['A', 'A1', 'A2', 'B']);
    // or a new drag starts first
    mouse(handle(3), 'mousedown');
    mouse(document, 'mousemove', RH * 1.5);
    mouse(handle(3), 'mousedown');
    expect(host.querySelectorAll('.gn-row-drop')).toHaveLength(1);
    // the label is outside the grid: destroying the grid mid-drag takes it away
    mouse(document, 'mousemove', RH * 1.5);
    grid.destroy();
    expect(document.querySelector('.gn-row-drag-ghost')).toBeNull();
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
      // 2 device pixels thick, starting on a device pixel, centred on the row border
      expect(line.style.getPropertyValue('--gn-row-drop-size')).toBe('1.6px');
      const top = (base + parseFloat(line.style.top)) * 1.25;
      expect(Math.abs(top - Math.round(top))).toBeLessThan(1e-6);
      expect(Math.abs(parseFloat(line.style.top) + 0.8 - (r + 1) * RH)).toBeLessThanOrEqual(0.4);
    }
    mouse(document, 'mouseup');
    ratio.mockRestore();
  });
});
