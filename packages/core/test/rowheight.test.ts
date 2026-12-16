import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  name: string;
  note: string;
}

let host: HTMLElement;
let grid: Grid<Row>;

const data = (n: number): Row[] =>
  Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `R${i + 1}`, note: 'x' }));

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [{ field: 'name' }, { field: 'note' }],
    rowData: data(5),
    getRowId: (r) => r.id,
    ...options,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
  vi.restoreAllMocks();
});

const rowEl = (i: number) => host.querySelector<HTMLElement>(`.gn-row[data-r="${i}"]`)!;
const top = (i: number) => rowEl(i).style.transform;
const body = () => host.querySelector<HTMLElement>('.gn-body')!;

describe('row heights', () => {
  it('places rows by getRowHeight', () => {
    grid = make({ getRowHeight: ({ data }) => (data.id === 2 ? 80 : undefined) });
    expect(top(0)).toBe('translateY(0px)');
    expect(top(1)).toBe('translateY(34px)');
    expect(rowEl(1).style.height).toBe('80px');
    expect(rowEl(1).style.getPropertyValue('--gn-row-height')).toBe('80px');
    expect(top(2)).toBe('translateY(114px)');
    expect(body().style.height).toBe(`${4 * 34 + 80}px`);
  });

  it('sets and clears one row height', () => {
    grid = make();
    grid.setRowHeight(3, 60);
    expect(rowEl(2).style.height).toBe('60px');
    expect(top(3)).toBe('translateY(128px)');
    grid.setRowHeight(3, null);
    expect(rowEl(2).style.height).toBe('34px');
    expect(top(3)).toBe('translateY(102px)');
  });

  it('draws the range box over taller rows', () => {
    grid = make({ getRowHeight: ({ data }) => (data.id === 1 ? 50 : 30) });
    grid.setSelectedRange({ startRow: 0, endRow: 1, startCol: 0, endCol: 1 });
    const box = host.querySelector<HTMLElement>('.gn-range-box')!;
    expect(box.style.transform).toBe('translate(0px, 0px)');
    expect(box.style.height).toBe('80px');
  });

  it('grows rows to fit autoHeight cells', () => {
    // jsdom has no layout: a wrapped cell reports 20px per 10 characters
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      if (!this.classList.contains('gn-cell-wrap') || this.style.height !== 'auto') return 0;
      return Math.ceil((this.textContent ?? '').length / 10) * 20 + 12;
    });
    const rows = data(3);
    rows[1].note = 'a long note that wraps over several lines'; // 41 chars: 5 lines
    grid = make({
      rowData: rows,
      columns: [{ field: 'name' }, { field: 'note', autoHeight: true }],
    });
    expect(host.querySelector('.gn-cell-wrap')).not.toBeNull();
    expect(rowEl(1).style.height).toBe('112px');
    expect(top(2)).toBe('translateY(146px)');
    // an edit that shortens the text shrinks the row
    grid.setValue(2, 'note', 'short');
    expect(rowEl(1).style.height).toBe('34px');
    expect(top(2)).toBe('translateY(68px)');
  });

  it('scrolls to rows by their real position', () => {
    grid = make({ rowData: data(100), getRowHeight: () => 50 });
    const scroller = host.querySelector<HTMLElement>('.gn-scroller')!;
    grid.ensureVisible(60);
    // 30 rows of 34px is the viewport without layout (1020px)
    expect(scroller.scrollTop).toBe(61 * 50 - 1020);
    expect(rowEl(60)).not.toBeNull();
  });
});
