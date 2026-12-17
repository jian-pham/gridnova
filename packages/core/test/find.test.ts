import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  name: string;
  city: string;
  qty: number;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [{ field: 'name' }, { field: 'city' }, { field: 'qty', type: 'number' }],
    rowData: [
      { id: 1, name: 'Ann', city: 'Hanoi', qty: 10 },
      { id: 2, name: 'Bob', city: 'Danang', qty: 110 },
      { id: 3, name: 'Cid', city: 'Hanoi', qty: 3 },
      { id: 4, name: 'Dan', city: 'Hue', qty: 1 },
    ],
    getRowId: (r) => r.id,
    editable: true,
    ...options,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
  vi.useRealTimers();
});

const bar = () => host.querySelector<HTMLElement>('.gn-find');
const q = <E extends HTMLElement>(sel: string) => bar()!.querySelector<E>(sel)!;
const key = (target: EventTarget, k: string, extra: KeyboardEventInit = {}) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...extra }));
const marked = (cls: string) =>
  [...host.querySelectorAll(`.gn-body .${cls}`)].map(
    (c) => `${(c.parentElement as HTMLElement).dataset.r}:${(c as HTMLElement).dataset.c}`,
  );

describe('find and replace', () => {
  it('finds with Ctrl+F, highlights matches and moves between them', () => {
    vi.useFakeTimers();
    grid = make();
    grid.focus();
    key(grid.elements.scroller, 'f', { ctrlKey: true });
    expect(bar()).not.toBeNull();
    const input = q<HTMLInputElement>('.gn-find-input');
    expect(document.activeElement).toBe(input);
    input.value = 'an';
    input.dispatchEvent(new Event('input'));
    vi.advanceTimersByTime(150);
    // Ann, Hanoi, Danang, Hanoi, Dan
    expect(q('.gn-find-count').textContent).toBe('1 of 5');
    expect(marked('gn-cell-match-current')).toEqual(['0:0']);
    expect(marked('gn-cell-match')).toEqual(['0:1', '1:1', '2:1', '3:0']);
    key(input, 'Enter');
    expect(grid.getFocusedCell()).toMatchObject({ rowIndex: 0, colId: 'city' });
    key(input, 'Enter', { shiftKey: true });
    key(input, 'Enter', { shiftKey: true });
    expect(grid.getFocusedCell()).toMatchObject({ rowIndex: 3, colId: 'name' });
    expect(q('.gn-find-count').textContent).toBe('5 of 5');

    const whole = bar()!.querySelectorAll<HTMLInputElement>('.gn-find-check input')[1];
    whole.click();
    expect(q('.gn-find-count').textContent).toBe('No results');
    key(input, 'Escape');
    expect(bar()).toBeNull();
    expect(marked('gn-cell-match')).toEqual([]);
    expect(document.activeElement).toBe(grid.elements.scroller);
  });

  it('matches numbers as shown, and case when asked', () => {
    grid = make();
    expect(grid.find('10')).toEqual([
      { rowId: '1', colId: 'qty' },
      { rowId: '2', colId: 'qty' },
    ]);
    expect(grid.find('hanoi')).toHaveLength(2);
    expect(grid.find('hanoi', { matchCase: true })).toHaveLength(0);
    expect(grid.find('Hue', { wholeCell: true })).toEqual([{ rowId: '4', colId: 'city' }]);
  });

  it('replaces one match or all of them, as one undo step', () => {
    grid = make();
    grid.openFind('Hanoi', { replace: true });
    expect(q<HTMLElement>('.gn-find-replace').hidden).toBe(false);
    expect(grid.replace('HN')).toBe(1);
    expect(grid.getRowData().map((r) => r.city)).toEqual(['HN', 'Danang', 'Hanoi', 'Hue']);
    expect(q('.gn-find-count').textContent).toBe('1 of 1');
    grid.undo();
    grid.find('an');
    expect(grid.replace('AN', { all: true })).toBe(5);
    expect(grid.getRowData().map((r) => `${r.name} ${r.city}`)).toEqual([
      'ANn HANoi',
      'Bob DANANg',
      'Cid HANoi',
      'DAN Hue',
    ]);
    grid.undo();
    expect(grid.getRowData()[1].city).toBe('Danang');

    grid.find('110');
    grid.replace('42');
    expect(grid.getValue(2, 'qty')).toBe(42); // parsed back to a number
  });

  it('skips cells that cannot be edited, and can be turned off', () => {
    grid = make({
      columns: [{ field: 'name', editable: false }, { field: 'city' }, { field: 'qty' }],
    });
    grid.find('an');
    expect(grid.replace('x', { all: true })).toBe(3);
    expect(grid.getValue(1, 'name')).toBe('Ann');
    grid.destroy();

    grid = make({ findBar: false });
    grid.focus();
    key(grid.elements.scroller, 'f', { ctrlKey: true });
    expect(bar()).toBeNull();
  });

  it('finds on every page and switches to the page of a match', () => {
    grid = make({ pagination: true, pageSize: 2 });
    grid.find('Hue');
    expect(grid.getPage()).toBe(1);
    expect(grid.getFocusedCell()).toMatchObject({ rowIndex: 1, colId: 'city' });
  });
});
