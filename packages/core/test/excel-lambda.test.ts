import { describe, expect, it } from 'vitest';
import { sheetLayout, toExcelFormula, type ExcelFormulaContext } from '../src/export/excelFormula';
import {
  fromExcelFormula,
  importedPlaces,
  type FromExcelContext,
} from '../src/import/fromExcelFormula';

/**
 * Round 7's functions in the Excel writer (item 107): the `_xlfn.` prefixes, `_xlpm.` for LET
 * names and LAMBDA parameters, array constants, left-out arguments, INDIRECT and OFFSET only
 * where they reach the same cells in the file; and the way back on import.
 */

// three sheet columns and three rows, exported in place under one header row
const layout = sheetLayout([0, 1, 2], [2, 3, 4]);
const ctx: ExcelFormulaContext = {
  name: (name) => (name === 'qty' ? { col: 1, row: 3 } : null),
  isName: (name) => name === 'qty',
  sheet: (name) => (name === undefined ? { layout } : null),
  dynamicArrays: true,
  definedName: (name) => (name.toUpperCase() === 'TAX' ? { name: 'Tax', range: true } : null),
};
const x = (src: string, c: ExcelFormulaContext = ctx) => toExcelFormula(src, c);

describe('Excel export of round 7 functions', () => {
  it('writes LET names and LAMBDA parameters with _xlpm.', () => {
    expect(x('LET(x, A1, y, x * 2, x + y)')).toEqual({
      formula: '_xlfn.LET(_xlpm.x,A2,_xlpm.y,_xlpm.x*2,_xlpm.x+_xlpm.y)',
      array: false,
      dynamic: true,
    });
    expect(x('LAMBDA(a, b, a + b)(1, 2)')?.formula).toBe(
      '_xlfn.LAMBDA(_xlpm.a,_xlpm.b,_xlpm.a+_xlpm.b)(1,2)',
    );
    expect(x('LET(f, LAMBDA(n, n * qty), f(3))')?.formula).toBe(
      '_xlfn.LET(_xlpm.f,_xlfn.LAMBDA(_xlpm.n,_xlpm.n*B3),_xlpm.f(3))',
    );
    // a LET name wins over a field of the same spelling, as in the grid
    expect(x('LET(qty, 2, qty)')?.formula).toBe('_xlfn.LET(_xlpm.qty,2,_xlpm.qty)');
  });

  it('writes the functions calling a LAMBDA and the array functions with _xlfn.', () => {
    expect(x('MAP(A1:A3, LAMBDA(v, v * 2))')?.formula).toBe(
      '_xlfn.MAP(A2:A4,_xlfn.LAMBDA(_xlpm.v,_xlpm.v*2))',
    );
    expect(x('REDUCE(0, A1:C1, LAMBDA(a, v, a + v))')?.formula).toBe(
      '_xlfn.REDUCE(0,A2:C2,_xlfn.LAMBDA(_xlpm.a,_xlpm.v,_xlpm.a+_xlpm.v))',
    );
    for (const fn of ['SCAN', 'BYROW', 'BYCOL', 'MAKEARRAY']) {
      expect(x(`${fn}(1, LAMBDA(a, a))`)?.formula).toBe(
        `_xlfn.${fn}(1,_xlfn.LAMBDA(_xlpm.a,_xlpm.a))`,
      );
    }
    for (const fn of [
      'TAKE',
      'DROP',
      'CHOOSEROWS',
      'CHOOSECOLS',
      'VSTACK',
      'HSTACK',
      'TOCOL',
      'TOROW',
      'WRAPROWS',
      'WRAPCOLS',
    ]) {
      expect(x(`${fn}(A1:B3, 1)`)).toEqual({
        formula: `_xlfn.${fn}(A2:B4,1)`,
        array: false,
        dynamic: true,
      });
    }
    expect(x('TEXTSPLIT(A1, ",", , TRUE)')?.formula).toBe('_xlfn.TEXTSPLIT(A2,",",,TRUE)');
    expect(x('TEXTBEFORE(A1, {"-","+"}, 1, 1, 0, "")')).toEqual({
      formula: '_xlfn.TEXTBEFORE(A2,{"-","+"},1,1,0,"")',
      array: false,
    });
    expect(x('TAKE({1,2;3,4}, -1)')?.formula).toBe('_xlfn.TAKE({1,2;3,4},-1)');
  });

  it('keeps the value without dynamic arrays (Excel before 2021 has none of them)', () => {
    const old = { ...ctx, dynamicArrays: false };
    expect(x('LET(x, 1, x)', old)).toBeNull();
    expect(x('SUM(TAKE(A1:A3, 2))', old)).toBeNull();
    expect(x('TEXTAFTER(A1, "-")', old)?.formula).toBe('_xlfn.TEXTAFTER(A2,"-")');
  });

  it('calls a LAMBDA the file defines as a name by that name', () => {
    expect(x('tax(A1)')?.formula).toBe('Tax(A2)');
    expect(x('NOPE(A1)')).toBeNull();
    // a LET name spelled as a function would read differently: kept as a value
    expect(x('LET(sum, LAMBDA(v, v), SUM(1))')).toBeNull();
  });

  it('writes INDIRECT with its text moved, only for a constant A1 reference', () => {
    expect(x('INDIRECT("A1")')).toEqual({ formula: 'INDIRECT("A2")', array: false });
    expect(x('SUM(INDIRECT("B1:C3"))')?.formula).toBe('SUM(INDIRECT("B2:C4"))');
    expect(x('INDIRECT("A1:A2")')?.dynamic).toBe(true);
    expect(x('INDIRECT("A" & 1)')).toBeNull();
    expect(x('INDIRECT("R1C1", FALSE)')).toBeNull();
    expect(x('INDIRECT("A9")')).toBeNull();
  });

  it('writes OFFSET when the cells it can reach lie in the file as in the grid', () => {
    expect(x('OFFSET(A1, 1, 1)')).toEqual({ formula: 'OFFSET(A2,1,1)', array: false });
    expect(x('SUM(OFFSET(A1, 0, 0, 2, 2))')?.formula).toBe('SUM(OFFSET(A2,0,0,2,2))');
    expect(x('OFFSET(A1, 0, 0, 2)')?.dynamic).toBe(true);
    expect(x('OFFSET(A1, qty, 0)')?.formula).toBe('OFFSET(A2,B3,0)');
    // past the exported rows, or over rows the file holds in another order
    expect(x('OFFSET(A1, 5, 0)')).toBeNull();
    const sorted = { ...ctx, sheet: () => ({ layout: sheetLayout([0, 1, 2], [3, 2, 4]) }) };
    expect(x('OFFSET(A1, 1, 0)', sorted)).toBeNull();
    expect(x('OFFSET(C1, 0, -2)', sorted)?.formula).toBe('OFFSET(C3,0,-2)');
    expect(x('OFFSET(A1, B1, 0)', sorted)).toBeNull();
    expect(x('OFFSET(5, 0, 0)')).toBeNull();
  });
});

describe('Excel import of round 7 functions', () => {
  const places = importedPlaces([0, 1, 2], [-1, 0, 1, 2]);
  const ictx: FromExcelContext = {
    sheet: (name) => (name === undefined ? { places } : null),
    isName: () => false,
    builtin: () => true,
  };
  const back = (src: string) => fromExcelFormula(src, ictx);

  it('reads LET, LAMBDA and the new functions back without their prefixes', () => {
    expect(back('_xlfn.LET(_xlpm.x,A2,_xlpm.y,_xlpm.x*2,_xlpm.x+_xlpm.y)')).toBe(
      '=LET(x,A1,y,x*2,x+y)',
    );
    expect(back('_xlfn.MAP(A2:A4,_xlfn.LAMBDA(_xlpm.v,_xlpm.v*2))')).toBe(
      '=MAP(A1:A3,LAMBDA(v,v*2))',
    );
    expect(back('_xlfn.LAMBDA(_xlpm.a,_xlpm.a+1)(B2)')).toBe('=LAMBDA(a,a+1)(B1)');
    expect(back('_xlfn.TAKE(A2:C4,2)')).toBe('=TAKE(A1:C3,2)');
    expect(back('_xlfn.TEXTSPLIT(A2,",")')).toBe('=TEXTSPLIT(A1,",")');
  });

  it('keeps the value of INDIRECT and OFFSET, and of an unknown name', () => {
    expect(back('INDIRECT("A2")')).toBeNull();
    expect(back('OFFSET(A2,1,0)')).toBeNull();
    expect(back('_xlfn.LET(_xlpm.x,1,y)')).toBeNull();
  });
});
