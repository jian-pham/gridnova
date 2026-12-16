import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid } from '../src';

interface Row {
  id: number;
  item: string;
  qty: number;
  price: number;
  total?: unknown;
}

let host: HTMLElement;
let grid: Grid<Row>;

/** Columns A item, B qty, C price, D total (typed formulas). */
function make(rows: Row[], extra: Partial<Parameters<typeof createGrid<Row>>[1]> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [
      { field: 'item' },
      { field: 'qty', type: 'number' },
      { field: 'price', type: 'number' },
      { field: 'total', type: 'number', formulas: true },
    ],
    rowData: rows,
    getRowId: (r) => r.id,
    editable: true,
    ...extra,
  });
}

const sheet = (): Row[] => [
  { id: 1, item: 'pen', qty: 3, price: 2, total: '=B1*C1' },
  { id: 2, item: 'book', qty: 1, price: 12, total: '=B2*C2' },
  { id: 3, item: 'cup', qty: 4, price: 5, total: '=qty*price' },
  { id: 4, item: 'sum', qty: 0, price: 0, total: '=SUM(D1:D3)' },
];

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const cellText = (r: number, c: number) =>
  host.querySelector(`.gn-row[data-r="${r}"] .gn-cell[data-c="${c}"]`)?.textContent?.trim();

describe('A1 references in a grid', () => {
  it('read other rows by address next to field names', () => {
    grid = make(sheet());
    expect(grid.getValue(1, 'total')).toBe(6);
    expect(grid.getValue(3, 'total')).toBe(20);
    expect(grid.getValue(4, 'total')).toBe(38);
  });

  it('work out again when a cell they read changes', () => {
    grid = make(sheet());
    expect(grid.getValue(4, 'total')).toBe(38);
    grid.setValue(1, 'qty', 10);
    expect(grid.getValue(1, 'total')).toBe(20);
    expect(grid.getValue(4, 'total')).toBe(52);
  });

  it('redraw cells in other rows after an edit', () => {
    grid = make(sheet());
    const before = cellText(3, 3);
    grid.setValue(2, 'price', 100);
    const after = cellText(3, 3);
    expect(before).not.toBe(after);
    expect(after).toContain('126');
  });

  it('keep their meaning when the rows are sorted', () => {
    grid = make(sheet());
    grid.setSortModel([{ colId: 'item', dir: 'asc' }]);
    expect(grid.getValue(1, 'total')).toBe(6);
    expect(grid.getValue(4, 'total')).toBe(38);
  });

  it('report cycles, also across rows', () => {
    grid = make([
      { id: 1, item: 'a', qty: 1, price: 1, total: '=D1+1' },
      { id: 2, item: 'b', qty: 1, price: 1, total: '=D3' },
      { id: 3, item: 'c', qty: 1, price: 1, total: '=D2*2' },
      { id: 4, item: 'd', qty: 1, price: 1, total: '=IFERROR(D1, -1)' },
    ]);
    expect(grid.getValue(1, 'total')).toBe('#CYCLE!');
    expect(grid.getValue(2, 'total')).toBe('#CYCLE!');
    expect(grid.getValue(3, 'total')).toBe('#CYCLE!');
    expect(grid.getValue(4, 'total')).toBe(-1);
  });

  it('give #REF! past the last column and blanks past the last row', () => {
    grid = make([
      { id: 1, item: 'a', qty: 1, price: 1, total: '=Z1' },
      { id: 2, item: 'b', qty: 1, price: 1, total: '=B99 + 1' },
    ]);
    expect(grid.getValue(1, 'total')).toBe('#REF!');
    expect(grid.getValue(2, 'total')).toBe(1);
  });

  it('follow a long running total without running out of stack', () => {
    const rows: Row[] = [];
    for (let i = 1; i <= 3000; i++)
      rows.push({
        id: i,
        item: `r${i}`,
        qty: 1,
        price: 0,
        total: i === 1 ? '=B1' : `=D${i - 1}+B${i}`,
      });
    grid = make(rows);
    expect(grid.getValue(3000, 'total')).toBe(3000);
    grid.setValue(1, 'qty', 2);
    expect(grid.getValue(3000, 'total')).toBe(3001);
  });

  it('work in formula columns, with ROW() for the own row', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid<Row>(host, {
      columns: [
        { field: 'item' },
        { field: 'qty', type: 'number' },
        { colId: 'share', type: 'number', formula: 'ROUND(qty / SUM(B:B), 2)' },
        { colId: 'line', type: 'number', formula: 'ROW()' },
      ],
      rowData: sheet(),
      getRowId: (r) => r.id,
    });
    expect(grid.getValue(1, 'share')).toBe(0.38);
    expect(grid.getValue(3, 'line')).toBe(3);
  });

  it('let a column named like an address keep its meaning', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    const g = createGrid<{ id: number; ab1: number; calc?: string }>(host, {
      columns: [
        { field: 'ab1', type: 'number' },
        { field: 'calc', formulas: true },
      ],
      rowData: [{ id: 1, ab1: 5, calc: '=ab1 * 2 + A1' }],
      getRowId: (r) => r.id,
    });
    expect(g.getValue(1, 'calc')).toBe(15);
    g.destroy();
  });

  it('use functions added later', () => {
    grid = make(sheet());
    expect(grid.getValue(4, 'total')).toBe(38);
    grid.registerFunction('double', (v: number) => v * 2);
    grid.setValue(4, 'total', '=DOUBLE(D1)');
    expect(grid.getValue(4, 'total')).toBe(12);
  });
});
