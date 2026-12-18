import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, linkSheets, type Grid } from '../src';

/**
 * Undo across rows the server adds or removes (`applyTransaction`): the formulas an undo
 * writes back follow the rows as the cells' formulas do. Each check runs over random
 * sequences: a cell edited by the user and a control cell that held the same formula and was
 * never edited must read the same after the undo.
 */

interface Row {
  id: number;
  a: unknown;
  b?: unknown;
  c?: unknown;
  [key: string]: unknown;
}

const hosts: HTMLElement[] = [];
const grids: Grid<any>[] = [];

afterEach(() => {
  for (const g of grids.splice(0)) g.destroy();
  for (const h of hosts.splice(0)) h.remove();
});

function make(rowData: Row[]): Grid<Row> {
  const h = document.createElement('div');
  document.body.appendChild(h);
  hosts.push(h);
  const grid = createGrid<Row>(h, {
    columns: [
      { field: 'a', type: 'number', formulas: true },
      { field: 'b', formulas: true },
      { field: 'c', formulas: true },
    ],
    rowData,
    getRowId: (r) => r.id,
    editable: true,
    spreadsheet: { rowNumbers: false },
  });
  grids.push(grid);
  return grid;
}

/** A small seeded random source, so a failing run can be read again. */
function random(seed: number): (n: number) => number {
  let s = seed >>> 0 || 1;
  return (n) => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s % n;
  };
}

const cell = (grid: Grid<Row>, id: number, field: 'b' | 'c') =>
  grid.getRowData().find((r) => r.id === id)?.[field];

/** Rows whose `b` and `c` hold the same reference (`=A3`, `=SUM(A2:A5)` …). */
function sheetRows(pick: (n: number) => number, count: number, prefix = ''): Row[] {
  return Array.from({ length: count }, (_, i) => {
    const lo = pick(count) + 1;
    const hi = lo + pick(3);
    const f = pick(2) ? `=${prefix}A${lo}*2` : `=SUM(${prefix}A${lo}:A${hi})`;
    return { id: i + 1, a: i + 1, b: f, c: f };
  });
}

/** Random server inserts and removes; never the rows in `keep`. */
function serverChanges(grid: Grid<Row>, pick: (n: number) => number, keep: Set<number>): void {
  let next = 1000;
  for (let step = 0, n = 2 + pick(4); step < n; step++) {
    const ids = grid.getRowData().map((r) => r.id);
    if (pick(3) === 0) {
      const free = ids.filter((id) => !keep.has(id));
      if (!free.length) continue;
      grid.applyTransaction({ remove: [{ id: free[pick(free.length)] } as Row] });
    } else {
      const add = Array.from({ length: 1 + pick(2) }, () => ({ id: next++, a: 100 }) as Row);
      grid.applyTransaction({ add, addIndex: pick(ids.length + 1) });
    }
  }
}

describe('undo across server inserts and removes', () => {
  it('writes back the references as they stand now (random sequences)', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const pick = random(seed);
      const grid = make(sheetRows(pick, 8));
      const edited = new Set<number>();
      for (let i = 0, n = 1 + pick(3); i < n; i++) {
        const id = 1 + pick(8);
        grid.setValue(id, 'b', `=${i}`);
        edited.add(id);
      }
      serverChanges(grid, pick, edited);
      while (grid.canUndo) grid.undo();
      for (const id of edited)
        expect(cell(grid, id, 'b'), `seed ${seed}, row ${id}`).toBe(cell(grid, id, 'c'));
      // redo writes the edits again; a second undo gives the same formulas
      while (grid.canRedo) grid.redo();
      while (grid.canUndo) grid.undo();
      for (const id of edited) expect(cell(grid, id, 'b')).toBe(cell(grid, id, 'c'));
      for (const g of grids.splice(0)) g.destroy();
    }
  }, 30_000);

  it('keeps the cells unmarked and the saved values moved, so a revert reads right', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const pick = random(seed * 7);
      const grid = make(sheetRows(pick, 6));
      grid.setValue(3, 'b', '=1');
      serverChanges(grid, pick, new Set([3]));
      expect(grid.getChanges().changed.map((r) => r.id)).toEqual([3]);
      const now = cell(grid, 3, 'c');
      grid.revertChanges();
      // the row's saved values moved with the server's rows: c stays, b reads as c does
      expect(cell(grid, 3, 'c'), `seed ${seed}`).toBe(now);
      expect(cell(grid, 3, 'b'), `seed ${seed}`).toBe(now);
      for (const g of grids.splice(0)) g.destroy();
    }
  }, 30_000);

  it('a removed row gives #REF! in the undone formula, as in the cells', () => {
    const grid = make([
      { id: 1, a: 1, b: '=A2', c: '=A2' },
      { id: 2, a: 2 },
      { id: 3, a: 3, b: '=A3+1', c: '=A3+1' },
    ]);
    grid.setValue(1, 'b', 5);
    grid.setValue(3, 'b', 6);
    grid.applyTransaction({ remove: [{ id: 2 } as Row] });
    expect(cell(grid, 1, 'c')).toBe('=#REF!');
    expect(cell(grid, 3, 'c')).toBe('=A2+1');
    grid.undo();
    grid.undo();
    expect(cell(grid, 1, 'b')).toBe('=#REF!');
    expect(cell(grid, 3, 'b')).toBe('=A2+1');
  });

  it('an undo of an inserted row puts back formulas that follow the server rows', () => {
    const grid = make([
      { id: 1, a: 1, b: '=A3', c: '=A3' },
      { id: 2, a: 2 },
      { id: 3, a: 3 },
    ]);
    grid.insertRow(2, 'above');
    expect(cell(grid, 1, 'b')).toBe('=A4');
    grid.applyTransaction({ add: [{ id: 50, a: 0 } as Row], addIndex: 0 });
    expect(cell(grid, 1, 'b')).toBe('=A5');
    grid.undo();
    // the user's row is gone again: A4 is the row that was A3 before both
    expect(cell(grid, 1, 'b')).toBe('=A4');
    expect(grid.getValue(1, 'b')).toBe(3);
  });

  it('follows into the undo of other linked sheets', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const pick = random(seed * 13);
      const data = make(Array.from({ length: 8 }, (_, i) => ({ id: i + 1, a: i + 1 })));
      const other = make(sheetRows(pick, 4, 'Data!'));
      const links = linkSheets({ Data: data, Other: other });
      other.setValue(2, 'b', '=0');
      other.setValue(2, 'a', 7);
      serverChanges(data, pick, new Set());
      while (other.canUndo) other.undo();
      expect(cell(other, 2, 'b'), `seed ${seed}`).toBe(cell(other, 2, 'c'));
      links.dispose();
      for (const g of grids.splice(0)) g.destroy();
    }
  }, 30_000);

  it('keeps formula-like text in a column without formulas as it is', () => {
    const grid = createGrid<Row>(document.body.appendChild(document.createElement('div')), {
      columns: [{ field: 'a', type: 'number', formulas: true }, { field: 'b' }],
      rowData: [
        { id: 1, a: 1, b: '=A2' },
        { id: 2, a: 2 },
      ],
      getRowId: (r) => r.id,
      editable: true,
      spreadsheet: { rowNumbers: false },
    });
    grids.push(grid);
    grid.setValue(1, 'b', 'x');
    grid.applyTransaction({ add: [{ id: 9, a: 0 } as Row], addIndex: 0 });
    grid.undo();
    expect(cell(grid, 1, 'b')).toBe('=A2');
  });
});
