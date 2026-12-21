import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type ColumnDef, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  start: string | null;
  end: string | null;
  qty: number;
  max: number;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(columns: ColumnDef<Row>[], extra: Partial<GridOptions<Row>> = {}) {
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    columns,
    rowData: [
      { id: 1, start: '2026-01-10', end: '2026-01-20', qty: 5, max: 10 },
      { id: 2, start: '2026-01-10', end: '2026-01-20', qty: 5, max: 10 },
    ],
    getRowId: (r) => r.id,
    editable: true,
    ...extra,
  });
}

const errors = (id: number) => grid.getNode(id)!.errors ?? {};

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const dates: ColumnDef<Row>[] = [
  { field: 'start', header: 'Start', type: 'date' },
  {
    field: 'end',
    header: 'End',
    type: 'date',
    rules: [{ type: 'compare', column: 'start', op: '>=' }],
  },
];

describe('rechecking cells that depend on others', () => {
  it('rechecks a compare rule when the other column changes', () => {
    make(dates);
    grid.setValue(1, 'start', '2026-02-01');
    expect(errors(1).end).toBe('End must be >= Start');
    expect(errors(2).end).toBeUndefined(); // other rows are left alone
    grid.setValue(1, 'start', '2026-01-01');
    expect(errors(1).end).toBeUndefined();
  });

  it('rechecks again on undo and redo', () => {
    make(dates);
    grid.setValue(1, 'start', '2026-02-01');
    grid.undo();
    expect(errors(1).end).toBeUndefined();
    grid.redo();
    expect(errors(1).end).toBe('End must be >= Start');
  });

  it('follows dependsOn for a validator that reads the row', () => {
    make([
      { field: 'max', header: 'Max', type: 'number' },
      {
        field: 'qty',
        header: 'Qty',
        type: 'number',
        dependsOn: ['max'],
        validator: (v: number, row) => (v > row.max ? 'Over the max' : true),
      },
    ]);
    grid.setValue(1, 'max', 3);
    expect(errors(1).qty).toBe('Over the max');
  });

  it('does not recheck columns that do not depend on the change', () => {
    make([
      { field: 'max', header: 'Max', type: 'number' },
      {
        field: 'qty',
        header: 'Qty',
        type: 'number',
        validator: (v: number, row) => (v > row.max ? 'Over the max' : true),
      },
    ]);
    grid.setValue(1, 'max', 3);
    expect(errors(1).qty).toBeUndefined();
  });

  it('checks the whole row with validateRowOnEdit', () => {
    make(
      [
        { field: 'start', type: 'date' },
        { field: 'end', type: 'date' },
      ],
      {
        validateRowOnEdit: true,
        rowValidator: (r) => (r.end! < r.start! ? { end: 'End before start' } : undefined),
      },
    );
    grid.setValue(1, 'start', '2026-03-01');
    expect(errors(1).end).toBe('End before start');
    grid.setValue(1, 'end', '2026-03-05');
    expect(grid.getNode(1)!.errors).toBeUndefined();
  });

  it('leaves rowValidator to save() without validateRowOnEdit', () => {
    make(
      [
        { field: 'start', type: 'date' },
        { field: 'end', type: 'date' },
      ],
      {
        rowValidator: (r) => (r.end! < r.start! ? { end: 'End before start' } : undefined),
      },
    );
    grid.setValue(1, 'start', '2026-03-01');
    expect(errors(1).end).toBeUndefined();
    expect(grid.validate({ onlyChanged: true, focus: false })).toEqual([
      expect.objectContaining({ rowId: '1', colId: 'end', message: 'End before start' }),
    ]);
  });
});
