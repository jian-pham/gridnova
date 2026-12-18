import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid } from '../src';

interface Row {
  id: number;
  a: unknown;
  b: unknown;
}

const hosts: HTMLElement[] = [];
const grids: Grid<Row>[] = [];

function make(rowData: Row[]): Grid<Row> {
  const h = document.createElement('div');
  document.body.appendChild(h);
  hosts.push(h);
  const grid = createGrid<Row>(h, {
    columns: [
      { field: 'a', type: 'number', formulas: true },
      { field: 'b', type: 'number', formulas: true },
    ],
    rowData,
    getRowId: (r) => r.id,
    editable: true,
  });
  grids.push(grid);
  return grid;
}

afterEach(() => {
  for (const g of grids.splice(0)) g.destroy();
  for (const h of hosts.splice(0)) h.remove();
});

describe('undo of typed formulas', () => {
  it('puts the formula back, not its result', () => {
    const grid = make([{ id: 1, a: 2, b: '=A1*3' }]);
    grid.setValue(1, 'b', '=A1*4');
    expect(grid.getValue(1, 'b')).toBe(8);
    grid.undo();
    expect(grid.getRowData()[0].b).toBe('=A1*3');
    grid.redo();
    expect(grid.getRowData()[0].b).toBe('=A1*4');
  });

  it('writes a value equal to the result over the formula', () => {
    const grid = make([{ id: 1, a: 2, b: '=A1*3' }]);
    grid.setValue(1, 'b', 6);
    expect(grid.getRowData()[0].b).toBe(6);
    expect(grid.getChanges().changed).toHaveLength(1);
    grid.undo();
    expect(grid.getRowData()[0].b).toBe('=A1*3');
    expect(grid.getChanges().changed).toHaveLength(0);
  });
});
