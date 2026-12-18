import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid } from '../src';
import { FormulaEngine } from '../src/formula/formula';

interface Row {
  id: number;
  name: string;
  qty: number;
  price: number;
  calc?: number | string;
  customer?: { city: string };
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [
      { field: 'name' },
      { field: 'qty', type: 'number' },
      { field: 'price', type: 'number', header: 'Unit price' },
      { colId: 'amount', type: 'number', formula: 'qty * price' },
      { colId: 'vat', type: 'number', formula: 'ROUND(amount * 0.1, 2)' },
      { field: 'calc', type: 'number', formulas: true },
    ],
    rowData: [
      { id: 1, name: 'pen', qty: 3, price: 2.5, calc: '=qty + 1', customer: { city: 'Hue' } },
      { id: 2, name: 'book', qty: 1, price: 12, calc: 7 },
      { id: 3, name: 'cup', qty: 0, price: 4, calc: '=price / qty' },
    ],
    getRowId: (r) => r.id,
    editable: true,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const rows = () => grid.getRowData();
const key = (target: Element, k: string) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));

describe('formula engine', () => {
  const engine = new FormulaEngine();
  const row: Record<string, unknown> = { a: 2, b: 5, s: 'x', blank: null, d: '2026-03-15' };
  const run = (f: string) => engine.evaluate(f, { get: (n) => row[n] });

  it('follows operator precedence', () => {
    expect(run('a + b * 2')).toBe(12);
    expect(run('(a + b) * 2')).toBe(14);
    expect(run('-a ^ 2')).toBe(-4);
    expect(run('2 ^ 3 ^ 2')).toBe(512);
    expect(run('b - a - 1')).toBe(2);
    expect(run('b / a')).toBe(2.5);
  });

  it('compares and joins text', () => {
    expect(run('a < b')).toBe(true);
    expect(run('s = "X"')).toBe(true); // case is ignored
    expect(run('s & "-" & a')).toBe('x-2');
    expect(run('"say ""hi"""')).toBe('say "hi"');
  });

  it('has built-in functions in any case', () => {
    expect(run('sum(a, b, 3)')).toBe(10);
    expect(run('AVG(a, b)')).toBe(3.5);
    expect(run('ROUND(2.345, 2)')).toBe(2.35);
    expect(run('IF(a > 1, "big", "small")')).toBe('big');
    expect(run('IF(blank, 1 / 0, 0)')).toBe(0); // the other branch is not worked out
    expect(run('AND(a, b > 4)')).toBe(true);
    expect(run('a > 1 AND b < 3 OR s = "x"')).toBe(true); // AND first, then OR
    expect(run('a > 5 AND 1 / 0')).toBe(false); // the right side is not worked out
    expect(run('UPPER(s) & LEN("abc")')).toBe('X3');
    expect(run('YEAR(d) * 100 + MONTH(d)')).toBe(202603);
    expect(run('COALESCE(blank, a)')).toBe(2);
    expect(run('IFERROR(1 / 0, -1)')).toBe(-1);
  });

  it('gives error codes instead of throwing', () => {
    expect(run('a / 0')).toBe('#DIV/0!');
    expect(run('NOPE(a)')).toBe('#NAME?');
    expect(run('s * 2')).toBe('#VALUE!');
    expect(run('a +')).toBe('#ERROR!');
    expect(run('(a')).toBe('#ERROR!');
    expect(engine.check('a * (b + 1)')).toBeNull();
    expect(engine.check('a * * b')).toBe('#ERROR!');
  });

  it('never runs code', () => {
    // a call of a call is a LAMBDA call (round 7): an unknown function, not JavaScript
    expect(run('constructor.constructor("return 1")()')).toBe('#NAME?');
    expect(run('constructor("return 1")')).toBe('#NAME?');
    expect(run('__proto__(1)')).toBe('#NAME?');
    expect(run('a; b')).toBe('#ERROR!');
  });
});

describe('formula columns', () => {
  it('compute from fields and from other formula columns', () => {
    grid = make();
    expect(grid.getValue(1, 'amount')).toBe(7.5);
    expect(grid.getValue(1, 'vat')).toBe(0.75);
    expect(grid.getValue(2, 'amount')).toBe(12);
  });

  it('are read-only', () => {
    grid = make();
    expect(grid.startEditing(0, 3)).toBe(false);
  });

  it('sort and export by the computed value', () => {
    grid = make();
    grid.setSortModel([{ colId: 'amount', dir: 'desc' }]);
    expect(grid.getDisplayedRows().map((r) => r.id)).toEqual([2, 1, 3]);
    expect(grid.getCsv({ columns: ['name', 'amount'] })).toContain('pen,7.5');
  });

  it('follow edits of the fields they use', () => {
    grid = make();
    grid.setValue(1, 'qty', 10);
    expect(grid.getValue(1, 'amount')).toBe(25);
    expect(grid.getValue(1, 'vat')).toBe(2.5);
  });

  it('report a cycle', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid<Row>(host, {
      columns: [
        { colId: 'x', formula: 'y + 1' },
        { colId: 'y', formula: 'x + 1' },
      ],
      rowData: [{ id: 1, name: '', qty: 0, price: 0 }],
      getRowId: (r) => r.id,
    });
    expect(grid.getValue(1, 'x')).toBe('#CYCLE!');
  });

  it('find columns by [header] and rows by dotted path', () => {
    grid = make();
    expect(grid.evaluateFormula('[Unit price] * 2', rows()[1 - 1])).toBe(5);
    expect(grid.evaluateFormula('=customer.city & "!"', rows()[1 - 1])).toBe('Hue!');
    expect(grid.evaluateFormula('[Nope]', rows()[1 - 1])).toBe('#NAME?');
  });

  it('use functions added with registerFunction', () => {
    grid = make();
    grid.registerFunction('twice', (v: number) => v * 2);
    expect(grid.evaluateFormula('TWICE(qty)', rows()[1 - 1])).toBe(6);
  });
});

describe('typed formulas', () => {
  it('show their result and mark errors', () => {
    grid = make();
    expect(grid.getValue(1, 'calc')).toBe(4);
    expect(grid.getValue(2, 'calc')).toBe(7);
    expect(grid.getValue(3, 'calc')).toBe('#DIV/0!');
    const cells = host.querySelectorAll('.gn-cell-formula-error');
    expect(cells.length).toBe(1);
  });

  it('edit as the formula text and store it', () => {
    grid = make();
    grid.startEditing(1, 5);
    const input = host.querySelector<HTMLInputElement>('.gn-editor-input')!;
    expect(input.value).toBe('7');
    input.value = '=qty * price';
    key(input, 'Enter');
    expect(rows()[2 - 1].calc).toBe('=qty * price');
    expect(grid.getValue(2, 'calc')).toBe(12);

    grid.startEditing(1, 5);
    expect(host.querySelector<HTMLInputElement>('.gn-editor-input')!.value).toBe('=qty * price');
  });
});
