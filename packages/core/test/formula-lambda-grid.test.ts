import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, readXlsxSheet, type Grid, type GridOptions } from '../src';

/** Round 7's functions in a grid: spilling, working out again, names, Excel export. */

interface Row {
  id: number;
  a?: unknown;
  b?: unknown;
  c?: unknown;
}

const hosts: HTMLElement[] = [];
const grids: Grid<Row>[] = [];

/** Columns A, B, C, all taking typed formulas. */
function make(rowData: Row[], options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  const host = document.createElement('div');
  document.body.appendChild(host);
  hosts.push(host);
  const grid = createGrid<Row>(host, {
    columns: [
      { field: 'a', formulas: true },
      { field: 'b', formulas: true },
      { field: 'c', formulas: true },
    ],
    rowData,
    getRowId: (r) => r.id,
    editable: true,
    ...options,
  });
  grids.push(grid);
  return grid;
}

afterEach(() => {
  grids.splice(0).forEach((g) => g.destroy());
  hosts.splice(0).forEach((h) => h.remove());
});

describe('round 7 functions in a grid', () => {
  it('spills TEXTSPLIT and VSTACK where Excel spills', () => {
    const grid = make([
      { id: 1, a: '=TEXTSPLIT("x,y,z", ",")' },
      { id: 2, a: '=VSTACK(1, 2)' },
      { id: 3 },
    ]);
    expect([grid.getValue(1, 'a'), grid.getValue(1, 'b'), grid.getValue(1, 'c')]).toEqual([
      'x',
      'y',
      'z',
    ]);
    expect(grid.getValue(2, 'a')).toBe(1);
    expect(grid.getValue(3, 'a')).toBe(2);
  });

  it('works INDIRECT and OFFSET out again when a cell they read changes', () => {
    const grid = make([
      { id: 1, a: 5, b: '=INDIRECT("A" & 2)', c: '=SUM(OFFSET(A1, 0, 0, 2))' },
      { id: 2, a: 7 },
    ]);
    expect(grid.getValue(1, 'b')).toBe(7);
    expect(grid.getValue(1, 'c')).toBe(12);
    grid.setValue(2, 'a', 10);
    expect(grid.getValue(1, 'b')).toBe(10);
    expect(grid.getValue(1, 'c')).toBe(15);
  });

  it('calls a LAMBDA kept in a name, and LET in a cell', () => {
    const grid = make([{ id: 1, a: 4, b: '=Twice(A1)', c: '=LET(x, A1, x * x)' }], {
      names: { Twice: '=LAMBDA(n, n * 2)' },
    });
    expect(grid.getValue(1, 'b')).toBe(8);
    expect(grid.getValue(1, 'c')).toBe(16);
  });

  it('exports them as Excel writes them', async () => {
    const grid = make(
      [
        { id: 1, a: 4, b: '=Twice(A1)', c: '=LET(x, A1, x * x)' },
        { id: 2, a: '=SUM(TAKE(A1:A1, 1))', b: '=TEXTAFTER("a-b", "-")', c: '=OFFSET(A1, 0, 1)' },
      ],
      { names: { Twice: 'LAMBDA(n, n * 2)' } },
    );
    const sheet = await readXlsxSheet(grid.getExcelBytes(), { formulas: true, names: true });
    const byCell = Object.fromEntries(
      (sheet.formulas ?? []).map((f) => [`${'ABC'[f.col]}${f.row + 1}`, f.formula]),
    );
    expect(byCell).toEqual({
      B2: 'Twice(A2)',
      C2: '_xlfn.LET(_xlpm.x,A2,_xlpm.x*_xlpm.x)',
      A3: 'SUM(_xlfn.TAKE(A2:A2,1))',
      B3: '_xlfn.TEXTAFTER("a-b","-")',
      C3: 'OFFSET(A2,0,1)',
    });
    expect(sheet.names?.find((n) => n.name === 'Twice')?.formula).toBe(
      '_xlfn.LAMBDA(_xlpm.n,_xlpm.n*2)',
    );
  });
});
