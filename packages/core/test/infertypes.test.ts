import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';
import { inferType } from '../src/model/infer';

type Row = Record<string, unknown>;

let host: HTMLElement;
let grid: Grid<Row>;

const ROWS: Row[] = [
  {
    id: 1,
    name: 'Ann',
    qty: 3,
    due: '2024-05-01',
    paid: true,
    born: new Date(2000, 0, 2),
    code: '007',
  },
  { id: 2, name: 'Bob', qty: 1.5, due: '2024-06-15T10:30', paid: false, born: null, code: '12' },
];

function make(options: Partial<GridOptions<Row>> = {}, rows = ROWS): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [
      { field: 'name' },
      { field: 'qty' },
      { field: 'due' },
      { field: 'paid' },
      { field: 'born' },
      { field: 'code' },
    ],
    rowData: rows,
    getRowId: (r) => r.id as number,
    ...options,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const types = () => grid.getColumns().map((c) => [c.colId, grid.getColumnType(c.colId)]);
const cell = (r: number, c: number) =>
  host.querySelector<HTMLElement>(`.gn-body .gn-row[data-r="${r}"] .gn-cell[data-c="${c}"]`)!;

describe('inferType', () => {
  it('needs every non-blank value to agree', () => {
    expect(inferType([1, 2.5, null, ''])).toBe('number');
    expect(inferType([true, false, undefined])).toBe('boolean');
    expect(inferType([new Date(), '2024-01-31', '2024-01-31 08:00:00Z'])).toBe('date');
    expect(inferType([1, 'a'])).toBe('text');
    expect(inferType([1, true])).toBe('text');
    expect(inferType(['12', '13'])).toBe('text'); // digits as text are not converted
    expect(inferType(['2024-13-45'])).toBe('text');
    expect(inferType([NaN])).toBe('text');
    expect(inferType([null, ''])).toBeUndefined();
  });
});

describe('inferTypes option', () => {
  it('is off by default: columns without type are text', () => {
    grid = make();
    expect(types().every(([, t]) => t === 'text')).toBe(true);
  });

  it('gives columns without type the type of their values', () => {
    grid = make({ inferTypes: true });
    expect(types()).toEqual([
      ['name', 'text'],
      ['qty', 'number'],
      ['due', 'date'],
      ['paid', 'boolean'],
      ['born', 'date'],
      ['code', 'text'],
    ]);
    // number columns align right and format; boolean cells show a check box
    expect(cell(0, 1).classList.contains('gn-align-right')).toBe(true);
    expect(cell(1, 1).textContent).toBe((1.5).toLocaleString());
    expect(cell(0, 3).querySelector('.gn-bool')).not.toBeNull();
    expect(cell(0, 0).classList.contains('gn-align-right')).toBe(false);
  });

  it('keeps an explicit type and leaves option, lookup and formula columns alone', () => {
    grid = make({
      inferTypes: true,
      columns: [
        { field: 'qty', type: 'text' },
        { field: 'code', options: ['007', '12'] },
        { colId: 'twice', formula: 'qty * 2' },
      ],
    });
    expect(types()).toEqual([
      ['qty', 'text'],
      ['code', 'text'], // labelled by its options, not inferred
      ['twice', 'text'],
    ]);
  });

  it('looks again when rows arrive later, and a number samples that many rows', () => {
    grid = make({ inferTypes: 1 }, []);
    expect(grid.getColumnType('qty')).toBe('text');
    grid.setRowData([
      { id: 1, qty: 2 },
      { id: 2, qty: 'many' },
    ]);
    expect(grid.getColumnType('qty')).toBe('number'); // only the first row was looked at
    grid.setOptions({ inferTypes: 2 });
    expect(grid.getColumnType('qty')).toBe('text');
    grid.setOptions({ inferTypes: false });
    expect(grid.getColumnType('due')).toBe('text');
  });

  it('gives an inferred number column the number filter', () => {
    grid = make({ inferTypes: true });
    grid.setColumnFilter('qty', { op: 'gt', value: 2 });
    expect(grid.getDisplayedRows().map((r) => r.id)).toEqual([1]);
  });

  it('returns undefined for an unknown column', () => {
    grid = make();
    expect(grid.getColumnType('nope')).toBeUndefined();
  });
});
