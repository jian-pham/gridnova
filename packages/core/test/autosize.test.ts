import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type Grid } from '../src';

interface Row {
  id: number;
  name: string;
  qty: number;
}

let host: HTMLElement;
let grid: Grid<Row>;

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  // jsdom has no layout: a header cell laid out at max-content is 130px wide
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const w =
      this.classList.contains('gn-header-leaf') && this.style.width === 'max-content' ? 130 : 0;
    return new DOMRect(0, 0, w, 0);
  });
});

afterEach(() => {
  grid.destroy();
  host.remove();
  vi.restoreAllMocks();
});

const width = (colId: string) => grid.getColumns().find((c) => c.colId === colId)?.width;

describe('autoSizeColumns', () => {
  it('fits the header as drawn, and never shrinks a column with a renderer', () => {
    grid = createGrid<Row>(host, {
      columns: [
        { field: 'name', width: 60 },
        { field: 'qty', width: 200, type: 'number', renderer: 'bar' },
      ],
      rowData: [{ id: 1, name: 'a', qty: 3 }],
      getRowId: (r) => r.id,
    });
    grid.autoSizeColumns();
    expect(width('name')).toBe(130);
    expect(width('qty')).toBe(200);
  });

  it('keeps filling the grid with fitColumns, from the fitted widths', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains('gn-scroller') ? 1000 : 0;
    });
    grid = createGrid<Row>(host, {
      columns: [
        { field: 'name', width: 300 },
        { field: 'qty', width: 300, type: 'number' },
      ],
      rowData: [{ id: 1, name: 'a', qty: 3 }],
      getRowId: (r) => r.id,
    });
    grid.autoSizeColumns();
    expect((width('name') ?? 0) + (width('qty') ?? 0)).toBe(1000);
    expect(grid.getState().columns?.map((c) => c.width)).toEqual([130, 130]);

    // this call only: held at the content width, the rest of the grid left empty
    grid.autoSizeColumns(undefined, { fill: false });
    expect([width('name'), width('qty')]).toEqual([130, 130]);
  });

  it('holds the columns at their content width with autoSizeFill: false', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains('gn-scroller') ? 1000 : 0;
    });
    grid = createGrid<Row>(host, {
      columns: [
        { field: 'name', width: 300 },
        { field: 'qty', width: 100, type: 'number', renderer: 'bar' },
      ],
      rowData: [{ id: 1, name: 'a', qty: 3 }],
      getRowId: (r) => r.id,
      autoSizeFill: false,
    });
    // fitColumns grew qty before: a renderer column keeps the width it is drawn at
    const drawn = width('qty');
    grid.autoSizeColumns();
    expect(width('name')).toBe(130);
    expect(width('qty')).toBe(drawn);

    grid.autoSizeColumns(['name'], { fill: true });
    expect((width('name') ?? 0) + (width('qty') ?? 0)).toBe(1000);
  });
});
