import { describe, expect, it } from 'vitest';
import { FormulaEngine, parseFormula, type FormulaScope } from '../src/formula/formula';
import type { CellAddress } from '../src/formula/a1';

/**
 * Round 7's functions (item 107): INDIRECT, OFFSET, LET, LAMBDA and the functions calling one,
 * the array shaping functions and TEXTSPLIT / TEXTBEFORE / TEXTAFTER. Expected values follow
 * the examples of Excel's documentation of each function.
 */

// columns A–D, rows 1–5
const SHEET: unknown[][] = [
  [1, 'a', 10, 'x'],
  [2, 'b', 20, null],
  [3, 'c', 30, 'B2'],
  [4, 'd', 40, null],
  [5, 'e', 50, 'C1:C3'],
];

function sheetScope(
  data: unknown[][],
  fields: Record<string, unknown> = {},
  other: Record<string, unknown[][]> = {},
): FormulaScope {
  const book = (sheet?: string) => (sheet === undefined ? data : (other[sheet] ?? null));
  return {
    get: (n) => fields[n],
    has: (n) => n in fields,
    defines: (n) => n in fields,
    cell: (c, r, sheet) => {
      const d = book(sheet);
      if (!d) throw new Error('no sheet');
      return d[r]?.[c] ?? null;
    },
    range: (from: CellAddress, to: CellAddress, sheet) => {
      const d = book(sheet) ?? [];
      const r0 = from.row < 0 ? 0 : Math.min(from.row, to.row);
      const r1 = from.row < 0 ? d.length - 1 : Math.max(from.row, to.row);
      const out: unknown[][] = [];
      for (let r = r0; r <= r1; r++) {
        const line: unknown[] = [];
        for (let c = Math.min(from.col, to.col); c <= Math.max(from.col, to.col); c++)
          line.push(d[r]?.[c] ?? null);
        out.push(line);
      }
      return out;
    },
    here: () => ({ row: 2, col: 5 }),
  };
}

const engine = new FormulaEngine();
const scope = sheetScope(
  SHEET,
  {},
  {
    Two: [
      [7, 8],
      [9, 10],
    ],
  },
);
const run = (f: string, s: FormulaScope = scope) => engine.evaluate(f, s);
/** A result kept whole, as a spilling cell gets it. */
const all = (f: string, s: FormulaScope = scope) => engine.evaluate(f, s, true);

describe('array constants and left-out arguments', () => {
  it('reads {…} as rows split by ; and values by ,', () => {
    expect(all('{1,2;3,4}')).toEqual([
      [1, 2],
      [3, 4],
    ]);
    expect(all('{"a",TRUE,-1.5}')).toEqual([['a', true, -1.5]]);
    expect(run('SUM({1,2;3,4})')).toBe(10);
    expect(run('{1,2;3}')).toBe('#ERROR!');
    expect(run('{A1}')).toBe('#ERROR!');
  });

  it('lets an argument be left out: TAKE(A1:B5,,1)', () => {
    expect(parseFormula('F(1,,3)')).toEqual({
      t: 'call',
      name: 'F',
      args: [
        { t: 'lit', v: 1 },
        { t: 'lit', v: undefined },
        { t: 'lit', v: 3 },
      ],
    });
    expect(all('TAKE(A1:B2,,1)')).toEqual([[1], [2]]);
  });
});

describe('LET', () => {
  it('binds names in order, each seeing the ones before', () => {
    expect(run('LET(x, 5, x + 1)')).toBe(6);
    expect(run('LET(x, 2, y, x * 10, x + y)')).toBe(22);
    expect(run('LET(total, SUM(A1:A5), total / COUNT(A1:A5))')).toBe(3);
    expect(all('LET(r, A1:A3, r * 2)')).toEqual([[2], [4], [6]]);
  });

  it('wins over fields and names, inside its own call only', () => {
    const e = new FormulaEngine();
    e.names.set('RATE', '0.5');
    const s = sheetScope(SHEET, { qty: 4 });
    expect(e.evaluate('LET(qty, 10, qty * 2)', s)).toBe(20);
    expect(e.evaluate('LET(rate, 2, rate) + Rate', s)).toBe(2.5);
    expect(e.evaluate('LET(x, 1, x) + qty', s)).toBe(5);
  });

  it('keeps an error in a name until it is used', () => {
    expect(run('LET(x, 1/0, 5)')).toBe(5);
    expect(run('LET(x, 1/0, x + 1)')).toBe('#DIV/0!');
    expect(run('LET(x, 1/0, IFERROR(x, "none"))')).toBe('none');
  });

  it('refuses a wrong shape', () => {
    expect(run('LET(x, 1)')).toBe('#VALUE!');
    expect(run('LET(A1, 1, A1)')).toBe('#VALUE!');
    expect(run('LET("x", 1, 2)')).toBe('#VALUE!');
    expect(run('LET(x, 1, x, 2, x)')).toBe('#VALUE!');
  });
});

describe('LAMBDA', () => {
  it('is called right where it is written, or through LET', () => {
    expect(run('LAMBDA(x, x * 2)(21)')).toBe(42);
    expect(run('LAMBDA(a, b, a ^ 2 + b ^ 2)(3, 4)')).toBe(25);
    expect(run('LET(sq, LAMBDA(n, n * n), sq(3) + sq(4))')).toBe(25);
    expect(run('LAMBDA(x, LAMBDA(y, x + y))(1)(2)')).toBe(3);
  });

  it('keeps the names around it (a closure)', () => {
    expect(run('LET(k, 10, f, LAMBDA(x, x + k), LET(k, 99, f(1)))')).toBe(11);
  });

  it('is #CALC! left uncalled in a cell, #VALUE! with the wrong count', () => {
    expect(run('LAMBDA(x, x)')).toBe('#CALC!');
    expect(run('LAMBDA(x, x)(1, 2)')).toBe('#VALUE!');
    expect(run('LAMBDA(x, y, x)(1)')).toBe('#VALUE!');
    expect(run('LAMBDA(x, x, 1)(1, 2)')).toBe('#VALUE!');
    expect(run('SUM(1)(2)')).toBe('#VALUE!');
    expect(run('ERROR.TYPE(TAKE(A1:A3, 0))')).toBe(14);
  });

  it('passes errors in as values', () => {
    expect(run('LAMBDA(x, IFERROR(x, 0))(1/0)')).toBe(0);
    expect(run('LAMBDA(x, x + 1)(1/0)')).toBe('#DIV/0!');
  });

  it('in a name is called as a function', () => {
    const e = new FormulaEngine();
    e.names.set('TAX', 'LAMBDA(amount, rate, ROUND(amount * rate, 2))');
    e.names.set('DOUBLE', 'LAMBDA(x, x * 2)');
    e.names.set('LOOP', 'LAMBDA(n, IF(n <= 0, 0, n + LOOP(n - 1)))');
    e.names.set('PLAIN', '5');
    expect(e.evaluate('Tax(B1, 0.07)', sheetScope([[0, 100.5]]))).toBe(7.04);
    expect(e.evaluate('double(4) + DOUBLE(1)', scope)).toBe(10);
    // a LAMBDA calling itself through its name, as Excel allows
    expect(e.evaluate('LOOP(4)', scope)).toBe(10);
    expect(e.evaluate('PLAIN(1)', scope)).toBe('#NAME?');
    expect(e.evaluate('NOPE(1)', scope)).toBe('#NAME?');
    // a name holding a LAMBDA read as a value is #CALC!
    expect(e.evaluate('Tax', scope)).toBe('#CALC!');
  });

  it('leaves a function the app registered under a new built-in name alone', () => {
    const e = new FormulaEngine();
    e.functions.set('MAP', (x: number) => x + 1);
    e.functions.set('OFFSET', () => 'mine');
    expect(e.evaluate('MAP(1)', scope)).toBe(2);
    expect(e.evaluate('OFFSET(A1, 1, 0)', scope)).toBe('mine');
  });
});

describe('functions calling a LAMBDA', () => {
  it('MAP works out each cell', () => {
    expect(all('MAP(A1:A3, LAMBDA(x, x * 10))')).toEqual([[10], [20], [30]]);
    expect(all('MAP(A1:A2, C1:C2, LAMBDA(a, b, a + b))')).toEqual([[11], [22]]);
    expect(all('MAP({1,0}, LAMBDA(x, 1 / x))')).toEqual([[1, '#DIV/0!']]);
    expect(run('MAP(A1:A3, LAMBDA(x, y, x))')).toBe('#VALUE!');
    expect(run('MAP(A1:A3, 5)')).toBe('#VALUE!');
    // a cell given an array by the LAMBDA is #CALC!
    expect(all('MAP({1,2}, LAMBDA(x, {1,2}))')).toEqual([['#CALC!', '#CALC!']]);
  });

  it('REDUCE folds to one value, SCAN keeps each step', () => {
    expect(run('REDUCE(0, A1:A5, LAMBDA(acc, x, acc + x))')).toBe(15);
    expect(run('REDUCE(1, A1:A5, LAMBDA(acc, x, acc * x))')).toBe(120);
    expect(run('REDUCE(, A1:A3, LAMBDA(a, x, a + x))')).toBe(6);
    expect(all('REDUCE(0, {1,2,3}, LAMBDA(acc, x, VSTACK(acc, x)))')).toEqual([[0], [1], [2], [3]]);
    expect(all('SCAN(0, A1:A4, LAMBDA(acc, x, acc + x))')).toEqual([[1], [3], [6], [10]]);
    expect(all('SCAN("", {"a","b","c"}, LAMBDA(t, x, t & x))')).toEqual([['a', 'ab', 'abc']]);
  });

  it('BYROW and BYCOL give one value per row or column', () => {
    expect(all('BYROW(A1:C2, LAMBDA(r, SUM(r)))')).toEqual([[11], [22]]);
    expect(all('BYCOL(A1:C2, LAMBDA(c, MAX(c)))')).toEqual([[2, 0, 20]]);
    expect(all('BYCOL({1,2;3,4}, LAMBDA(c, SUM(c)))')).toEqual([[4, 6]]);
    expect(all('BYROW({1,2;3,4}, LAMBDA(r, r))')).toEqual([['#CALC!'], ['#CALC!']]);
  });

  it('MAKEARRAY gets each row and column number', () => {
    expect(all('MAKEARRAY(2, 3, LAMBDA(r, c, r * 10 + c))')).toEqual([
      [11, 12, 13],
      [21, 22, 23],
    ]);
    expect(run('MAKEARRAY(0, 3, LAMBDA(r, c, 1))')).toBe('#VALUE!');
  });
});

describe('INDIRECT', () => {
  it('reads the cells its text names', () => {
    expect(run('INDIRECT("C2")')).toBe(20);
    expect(run('INDIRECT("C" & 3)')).toBe(30);
    expect(run('SUM(INDIRECT("C1:C3"))')).toBe(60);
    expect(run('INDIRECT(D3)')).toBe('b');
    expect(run('SUM(INDIRECT(D5))')).toBe(60);
    expect(run('INDIRECT("Two!B2")')).toBe(10);
    expect(all('INDIRECT("A1:A2")')).toEqual([[1], [2]]);
  });

  it('reads R1C1 text when its second argument is FALSE', () => {
    expect(run('INDIRECT("R2C3", FALSE)')).toBe(20);
    // relative to the formula's own cell (row 3, column F)
    expect(run('INDIRECT("R[-1]C[-3]", FALSE)')).toBe(20);
    expect(run('SUM(INDIRECT("R1C1:R3C1", FALSE))')).toBe(6);
  });

  it('reads a named range, as Excel does', () => {
    const e = new FormulaEngine();
    e.names.set('PRICES', 'C1:C5');
    expect(e.evaluate('SUM(INDIRECT("Prices"))', scope)).toBe(150);
  });

  it('is #REF! for text that is no reference', () => {
    expect(run('INDIRECT("hello world")')).toBe('#REF!');
    expect(run('INDIRECT("1+1")')).toBe('#REF!');
    expect(run('INDIRECT("R0C1", FALSE)')).toBe('#REF!');
    expect(run('INDIRECT("A1")', { get: () => null })).toBe('#REF!');
  });
});

describe('OFFSET', () => {
  it('moves a cell or range and resizes it', () => {
    expect(run('OFFSET(A1, 2, 2)')).toBe(30);
    expect(run('SUM(OFFSET(A1, 1, 0, 3))')).toBe(9);
    expect(run('SUM(OFFSET(A1:A2, 1, 2))')).toBe(50);
    expect(all('OFFSET(A1, 0, 0, 2, 2)')).toEqual([
      [1, 'a'],
      [2, 'b'],
    ]);
    // a negative height or width runs up or left, as in Excel 365
    expect(run('SUM(OFFSET(C5, 0, 0, -2))')).toBe(90);
    expect(run('OFFSET(OFFSET(A1, 1, 0), 1, 2)')).toBe(30);
    expect(run('OFFSET(INDIRECT("A2"), 0, 2)')).toBe(20);
    expect(run('SUM(OFFSET(A:A, 0, 2))')).toBe(150);
  });

  it('is #REF! off the sheet or with no size, #VALUE! on a value', () => {
    expect(run('OFFSET(A1, -1, 0)')).toBe('#REF!');
    expect(run('OFFSET(A1, 0, -1)')).toBe('#REF!');
    expect(run('OFFSET(A1, 0, 0, 0)')).toBe('#REF!');
    expect(run('OFFSET(5, 0, 0)')).toBe('#VALUE!');
    expect(run('OFFSET(A1, 1)')).toBe('#VALUE!');
  });

  it('gives ROW and COLUMN the cells it stands for', () => {
    expect(run('ROW(OFFSET(A1, 3, 2))')).toBe(4);
    expect(run('COLUMN(INDIRECT("C2"))')).toBe(3);
    expect(run('ROW(5)')).toBe('#VALUE!');
  });

  it('marks the engine as reading cells, so a change works it out again', () => {
    const e = new FormulaEngine();
    e.compile('INDIRECT("A" & 1)');
    expect(e.usesCells).toBe(true);
    const f = new FormulaEngine();
    f.compile('LET(x, 1, x + 1)');
    expect(f.usesCells).toBe(false);
    f.compile('LET(x, {1,2}, x)');
    expect(f.usesCells).toBe(true);
  });
});

describe('array shaping', () => {
  it('TAKE and DROP', () => {
    expect(all('TAKE(A1:C5, 2)')).toEqual([
      [1, 'a', 10],
      [2, 'b', 20],
    ]);
    expect(all('TAKE(A1:C5, -1, 2)')).toEqual([[5, 'e']]);
    expect(all('TAKE(A1:A3, 9)')).toEqual([[1], [2], [3]]);
    expect(run('TAKE(A1:A3, 0)')).toBe('#CALC!');
    expect(all('DROP(A1:C3, 1, 1)')).toEqual([
      ['b', 20],
      ['c', 30],
    ]);
    expect(all('DROP(A1:A5, -3)')).toEqual([[1], [2]]);
    expect(run('DROP(A1:A3, 3)')).toBe('#CALC!');
  });

  it('CHOOSEROWS and CHOOSECOLS', () => {
    expect(all('CHOOSEROWS(A1:B5, 1, -1)')).toEqual([
      [1, 'a'],
      [5, 'e'],
    ]);
    expect(all('CHOOSEROWS(A1:A5, {2,4})')).toEqual([[2], [4]]);
    expect(run('CHOOSEROWS(A1:A5, 6)')).toBe('#VALUE!');
    expect(run('CHOOSEROWS(A1:A5, 0)')).toBe('#VALUE!');
    expect(all('CHOOSECOLS(A1:C2, 3, 1)')).toEqual([
      [10, 1],
      [20, 2],
    ]);
  });

  it('VSTACK and HSTACK pad with #N/A', () => {
    expect(all('VSTACK({1,2}, {3})')).toEqual([
      [1, 2],
      [3, '#N/A'],
    ]);
    expect(all('HSTACK(A1:A2, {9})')).toEqual([
      [1, 9],
      [2, '#N/A'],
    ]);
    expect(all('IFERROR(VSTACK({1,2}, 3), 0)')).toEqual([
      [1, 2],
      [3, 0],
    ]);
  });

  it('TOCOL and TOROW, skipping blanks or errors', () => {
    expect(all('TOROW({1,2;3,4})')).toEqual([[1, 2, 3, 4]]);
    expect(all('TOROW({1,2;3,4}, 0, TRUE)')).toEqual([[1, 3, 2, 4]]);
    expect(all('TOCOL(D1:D5, 1)')).toEqual([['x'], ['B2'], ['C1:C3']]);
    expect(run('TOCOL(MAP({1,0}, LAMBDA(x, 1/x)), 2)')).toBe(1);
    expect(run('TOCOL(D2, 1)')).toBe('#CALC!');
    expect(run('TOCOL(A1, 4)')).toBe('#VALUE!');
  });

  it('WRAPROWS and WRAPCOLS', () => {
    expect(all('WRAPROWS(A1:A5, 2)')).toEqual([
      [1, 2],
      [3, 4],
      [5, '#N/A'],
    ]);
    expect(all('WRAPROWS(A1:A5, 2, 0)')).toEqual([
      [1, 2],
      [3, 4],
      [5, 0],
    ]);
    expect(all('WRAPCOLS({1,2,3,4,5}, 2, "")')).toEqual([
      [1, 3, 5],
      [2, 4, ''],
    ]);
    expect(run('WRAPROWS(A1:B2, 2)')).toBe('#VALUE!');
    expect(run('WRAPROWS(A1:A5, 0)')).toBe('#NUM!');
  });
});

describe('text splitting', () => {
  it('TEXTSPLIT splits into columns and rows', () => {
    expect(all('TEXTSPLIT("a,b,c", ",")')).toEqual([['a', 'b', 'c']]);
    expect(all('TEXTSPLIT("a,b;c", ",", ";")')).toEqual([
      ['a', 'b'],
      ['c', '#N/A'],
    ]);
    expect(all('TEXTSPLIT("a,b;c", ",", ";", FALSE, 0, "-")')).toEqual([
      ['a', 'b'],
      ['c', '-'],
    ]);
    expect(all('TEXTSPLIT("a,,b", ",")')).toEqual([['a', '', 'b']]);
    expect(all('TEXTSPLIT("a,,b", ",", , TRUE)')).toEqual([['a', 'b']]);
    expect(all('TEXTSPLIT("1-2/3", {"-","/"})')).toEqual([['1', '2', '3']]);
    expect(all('TEXTSPLIT("aXbxc", "x", , , 1)')).toEqual([['a', 'b', 'c']]);
    expect(all('TEXTSPLIT("a;b", , ";")')).toEqual([['a'], ['b']]);
    expect(run('TEXTSPLIT("abc", "")')).toBe('#VALUE!');
  });

  it("TEXTBEFORE and TEXTAFTER take Excel's arguments", () => {
    expect(run('TEXTBEFORE("Red riding hood\'s, red hood", "hood")')).toBe('Red riding ');
    expect(run('TEXTAFTER("Red riding hood\'s, red hood", "hood")')).toBe("'s, red hood");
    expect(run('TEXTBEFORE("Red riding hood\'s, red hood", "red", 2)')).toBe('#N/A');
    expect(run('TEXTBEFORE("Red riding hood\'s, red hood", "Red", 2)')).toBe('#N/A');
    expect(run('TEXTBEFORE("Red riding hood\'s, red hood", "Red", 2, 1)')).toBe(
      "Red riding hood's, ",
    );
    expect(run('TEXTAFTER("Red riding hood\'s, red hood", "red", -2, 1)')).toBe(
      " riding hood's, red hood",
    );
    expect(run('TEXTAFTER("a-b-c", "-", -1)')).toBe('c');
    expect(run('TEXTBEFORE("a-b-c", "-", 2)')).toBe('a-b');
    expect(run('TEXTBEFORE("abc", "x")')).toBe('#N/A');
    expect(run('TEXTBEFORE("abc", "x", 1, 0, 0, "none")')).toBe('none');
    // the end of the text counts as a delimiter with match_end
    expect(run('TEXTBEFORE("abc", "x", 1, 0, 1)')).toBe('abc');
    expect(run('TEXTAFTER("abc", "x", -1, 0, 1)')).toBe('abc');
    expect(run('TEXTBEFORE("a-b+c", {"+","-"}, 2)')).toBe('a-b');
    expect(run('TEXTBEFORE("abc", "")')).toBe('');
    expect(run('TEXTAFTER("abc", "")')).toBe('abc');
    expect(run('TEXTBEFORE("abc", "b", 0)')).toBe('#VALUE!');
    expect(run('TEXTBEFORE("abc", "b", 9)')).toBe('#VALUE!');
  });
});
