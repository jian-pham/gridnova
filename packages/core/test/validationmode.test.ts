import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type ColumnDef, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  qty: number;
  note: string;
}

let host: HTMLElement;
let grid: Grid<Row>;
let reported: Array<{ colId: string; value: unknown; rejected: boolean }>;

const qty: ColumnDef<Row> = {
  field: 'qty',
  header: 'Qty',
  type: 'number',
  rules: [{ type: 'max', value: 10 }],
};

function make(columns: ColumnDef<Row>[], extra: Partial<GridOptions<Row>> = {}) {
  host = document.createElement('div');
  document.body.appendChild(host);
  reported = [];
  grid = createGrid<Row>(host, {
    columns,
    rowData: [
      { id: 1, qty: 1, note: 'a' },
      { id: 2, qty: 2, note: 'b' },
    ],
    getRowId: (r) => r.id,
    editable: true,
    ...extra,
  });
  grid.on('validationError', (e) =>
    reported.push({ colId: e.colId, value: e.value, rejected: e.rejected }),
  );
}

function typeInto(rowIndex: number, colId: string, text: string): boolean {
  grid.setFocusedCell(rowIndex, colId);
  grid.startEditing();
  host.querySelector<HTMLInputElement>('.gn-editor')!.value = text;
  return grid.stopEditing();
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

describe('validationMode', () => {
  it('without a mode: the editor blocks, other writes go in marked, as before', () => {
    make([qty]);
    expect(typeInto(0, 'qty', '50')).toBe(false);
    grid.stopEditing(true);
    grid.setValue(1, 'qty', 50);
    expect(grid.getValue(1, 'qty')).toBe(50);
    expect(grid.getNode(1)!.errors?.qty).toBe('Qty must be at most 10');
    // only the editor reports, so existing listeners see what they saw before
    expect(reported).toEqual([{ colId: 'qty', value: 50, rejected: true }]);
  });

  it('blocking: paste and API writes skip invalid cells and report them', () => {
    make([qty, { field: 'note' }], { validationMode: 'blocking' });
    grid.setSelectedRange({ startRow: 0, startCol: 0, endRow: 0, endCol: 0 });
    grid.pasteText('5\n99\n');
    expect(grid.getRowData().map((r) => r.qty)).toEqual([5, 2]);
    grid.setValue(1, 'qty', 70);
    expect(grid.getValue(1, 'qty')).toBe(5);
    expect(grid.getNode(2)!.errors).toBeUndefined();
    expect(reported).toEqual([
      { colId: 'qty', value: 99, rejected: true },
      { colId: 'qty', value: 70, rejected: true },
    ]);
  });

  it('blocking: an undo step holds only the values that went in', () => {
    make([qty], { validationMode: 'blocking' });
    grid.setSelectedRange({ startRow: 0, startCol: 0, endRow: 0, endCol: 0 });
    grid.pasteText('5\n99\n');
    grid.undo();
    expect(grid.getRowData().map((r) => r.qty)).toEqual([1, 2]);
  });

  it('highlight: the editor closes on an invalid value and marks the cell', () => {
    make([qty], { validationMode: 'highlight' });
    expect(typeInto(0, 'qty', '50')).toBe(true);
    expect(grid.getValue(1, 'qty')).toBe(50);
    expect(grid.getNode(1)!.errors?.qty).toBe('Qty must be at most 10');
    expect(reported).toEqual([{ colId: 'qty', value: 50, rejected: false }]);
  });

  it('highlight: save() still refuses the marked rows', async () => {
    make([qty], { validationMode: 'highlight' });
    grid.setValue(1, 'qty', 50);
    const result = await grid.save(() => undefined);
    expect(result.reason).toBe('invalid');
  });

  it('a column mode overrides the grid mode', () => {
    make([{ ...qty, validationMode: 'highlight' }], { validationMode: 'blocking' });
    grid.setValue(1, 'qty', 50);
    expect(grid.getValue(1, 'qty')).toBe(50);
    expect(reported).toEqual([{ colId: 'qty', value: 50, rejected: false }]);
  });

  it('blocking a required column keeps Delete from clearing it', () => {
    const pressDelete = () => {
      grid.setSelectedRange({ startRow: 0, startCol: 0, endRow: 1, endCol: 0 });
      grid.elements.scroller.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }),
      );
    };
    make([{ ...qty, required: true }], { validationMode: 'blocking' });
    pressDelete();
    expect(grid.getRowData().map((r) => r.qty)).toEqual([1, 2]);
    grid.destroy();
    host.remove();
    make([{ ...qty, required: true }]);
    pressDelete();
    expect(grid.getRowData().map((r) => r.qty)).toEqual([null, null]);
  });
});
