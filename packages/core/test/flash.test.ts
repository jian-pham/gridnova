import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type Grid } from '../src';

interface Row {
  id: number;
  name: string;
  price: number;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(extra: { flashChanges?: boolean } = { flashChanges: true }): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [{ field: 'name' }, { field: 'price', type: 'number' }],
    rowData: [
      { id: 1, name: 'A', price: 10 },
      { id: 2, name: 'B', price: 20 },
    ],
    getRowId: (r) => r.id,
    editable: true,
    ...extra,
  });
}

afterEach(() => {
  vi.useRealTimers();
  grid?.destroy();
  host?.remove();
});

const cell = (r: number, c: number) =>
  host.querySelector<HTMLElement>(`.gn-row[data-r="${r}"] .gn-cell[aria-colindex="${c + 1}"]`)!;

describe('cell flash', () => {
  it('lights up changed cells by direction', () => {
    grid = make();
    grid.setValue(1, 'price', 15);
    grid.setValue(2, 'price', 5);
    grid.setValue(1, 'name', 'Z');
    expect(cell(0, 1).classList.contains('gn-flash-up')).toBe(true);
    expect(cell(1, 1).classList.contains('gn-flash-down')).toBe(true);
    expect(cell(0, 0).classList.contains('gn-flash-change')).toBe(true);
    expect(cell(1, 0).classList.contains('gn-cell-flash')).toBe(false);
  });

  it('keeps flashing when the cell is drawn again, then stops', () => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout'] });
    grid = make();
    grid.setValue(1, 'price', 15);
    vi.advanceTimersByTime(400);
    grid.refresh();
    const c = cell(0, 1);
    expect(c.classList.contains('gn-cell-flash')).toBe(true);
    expect(c.style.getPropertyValue('--gn-flash-delay')).toBe('-400ms');
    vi.advanceTimersByTime(700);
    grid.refresh();
    expect(cell(0, 1).classList.contains('gn-cell-flash')).toBe(false);
  });

  it('is off unless asked, per grid or per column', () => {
    grid = make({});
    grid.setValue(1, 'price', 15);
    expect(cell(0, 1).classList.contains('gn-cell-flash')).toBe(false);
    grid.flashCells({ rows: [2], columns: ['name'] });
    expect(cell(1, 0).classList.contains('gn-flash-change')).toBe(true);
    expect(cell(1, 1).classList.contains('gn-cell-flash')).toBe(false);
  });
});
