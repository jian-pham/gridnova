import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid } from '../src';

interface Row {
  id: number;
  a: string;
  b: string;
  c: string;
  section?: boolean;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [
      // a section row: its first cell runs across a and b
      { field: 'a', width: 100, colSpan: (p) => (p.row.section ? 2 : 1) },
      { field: 'b', width: 80 },
      { field: 'c', width: 60 },
    ],
    rowData: [
      { id: 1, a: 'Section one', b: '', c: 'x', section: true },
      { id: 2, a: 'a2', b: 'b2', c: 'c2' },
    ],
    getRowId: (r) => r.id,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const cells = (r: number) =>
  [...host.querySelectorAll<HTMLElement>(`.gn-row[data-r="${r}"] .gn-cell`)].map((c) => [
    c.dataset.c,
    c.textContent,
    c.style.width,
  ]);
const key = (k: string) =>
  host
    .querySelector('.gn-scroller')!
    .dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));

describe('column spans', () => {
  it('draws one wide cell over the columns it spans', () => {
    grid = make();
    expect(cells(0)).toEqual([
      ['0', 'Section one', '180px'],
      ['2', 'x', '60px'],
    ]);
    expect(cells(1)).toHaveLength(3);
    expect(host.querySelector('.gn-cell-spanned')!.getAttribute('aria-colspan')).toBe('2');
  });

  it('steps over covered columns with the keyboard and focuses the spanning cell', () => {
    grid = make();
    grid.setFocusedCell(0, 0);
    key('ArrowRight');
    expect(grid.getFocusedCell()!.colIndex).toBe(2);
    key('ArrowLeft');
    expect(grid.getFocusedCell()!.colIndex).toBe(0);
    grid.setFocusedCell(1, 1);
    key('ArrowUp');
    expect(grid.getFocusedCell()).toMatchObject({ rowIndex: 0, colIndex: 0 });
    expect(host.querySelector('.gn-cell-focus')!.textContent).toBe('Section one');
  });

  it('widens a range to whole spanning cells', () => {
    grid = make();
    grid.setSelectedRange({ startRow: 0, endRow: 1, startCol: 1, endCol: 2 });
    expect(grid.getSelectedRange()).toMatchObject({ startCol: 0, endCol: 2 });
  });
});
