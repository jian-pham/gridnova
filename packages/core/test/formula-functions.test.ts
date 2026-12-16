import { describe, expect, it } from 'vitest';
import { FormulaEngine, type FormulaScope } from '../src/formula/formula';
import { functionNames } from '../src/formula/functions';
import type { CellAddress } from '../src/formula/a1';
import { FormulaError } from '../src/formula/values';

/**
 * Results checked against a spreadsheet (most cases come from the examples of the function's
 * documentation in Excel). Numbers compare to 9 digits.
 */

const engine = new FormulaEngine();

// A small sheet: columns A–F, rows 1–4
const SHEET: unknown[][] = [
  [101, 'Kim', 10, 'Q1', 'Q2', 'Q3'],
  [102, 'Ben', 20, 5, 7, 9],
  [103, 'Ana', 30, null, null, null],
  [104, 'Joe', 40, null, null, null],
];

function sheetScope(data: unknown[][], fields: Record<string, unknown> = {}): FormulaScope {
  return {
    get: (n) => fields[n],
    has: (n) => n in fields,
    cell: (c, r) => data[r]?.[c] ?? null,
    range: (from: CellAddress, to: CellAddress) => {
      const r0 = from.row < 0 ? 0 : Math.min(from.row, to.row);
      const r1 =
        from.row < 0 ? data.length - 1 : Math.min(data.length - 1, Math.max(from.row, to.row));
      const out: unknown[][] = [];
      for (let r = r0; r <= r1; r++) {
        const line: unknown[] = [];
        for (let c = Math.min(from.col, to.col); c <= Math.max(from.col, to.col); c++)
          line.push(data[r]?.[c] ?? null);
        out.push(line);
      }
      return out;
    },
    here: () => ({ row: 2, col: 6 }),
  };
}

const scope = sheetScope(SHEET);
const run = (f: string, s: FormulaScope = scope) => engine.evaluate(f, s);
/** Runs a formula over a list of numbers in column A. */
const over = (f: string, values: unknown[]) =>
  engine.evaluate(f.replace(/#R/g, `A1:A${values.length}`), sheetScope(values.map((v) => [v])));
const close = (v: unknown, expected: number) => {
  expect(typeof v).toBe('number');
  expect(Math.abs((v as number) - expected)).toBeLessThanOrEqual(
    1e-8 * Math.max(1, Math.abs(expected)),
  );
};
const ymd = (v: unknown) => {
  expect(v).toBeInstanceOf(Date);
  const d = v as Date;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

describe('function library', () => {
  it('has well over a hundred functions', () => {
    expect(functionNames().length).toBeGreaterThan(150);
    for (const name of [
      'VLOOKUP',
      'XLOOKUP',
      'INDEX',
      'MATCH',
      'SUMIFS',
      'COUNTIFS',
      'AVERAGEIFS',
      'IFERROR',
      'TEXT',
      'EOMONTH',
    ])
      expect(functionNames()).toContain(name);
  });
});

describe('math functions', () => {
  it('round like a spreadsheet', () => {
    expect(run('ROUND(2.5, 0)')).toBe(3);
    expect(run('ROUND(-2.5, 0)')).toBe(-3);
    expect(run('ROUND(1.005, 2)')).toBe(1.01);
    expect(run('ROUND(1234.567, -2)')).toBe(1200);
    expect(run('ROUNDUP(3.2, 0)')).toBe(4);
    expect(run('ROUNDUP(-3.14159, 1)')).toBe(-3.2);
    expect(run('ROUNDUP(31415.92654, -2)')).toBe(31500);
    expect(run('ROUNDDOWN(3.7, 0)')).toBe(3);
    expect(run('ROUNDDOWN(-3.14159, 1)')).toBe(-3.1);
    expect(run('TRUNC(8.9)')).toBe(8);
    expect(run('TRUNC(-8.9)')).toBe(-8);
    expect(run('INT(-8.9)')).toBe(-9);
    expect(run('MROUND(10, 3)')).toBe(9);
    expect(run('MROUND(-10, -3)')).toBe(-9);
    close(run('MROUND(1.3, 0.2)'), 1.4);
    expect(run('MROUND(5, -2)')).toBe('#NUM!');
  });

  it('take ceilings and floors', () => {
    expect(run('CEILING(2.5, 1)')).toBe(3);
    expect(run('CEILING(-2.5, -2)')).toBe(-4);
    expect(run('CEILING(-2.5, 2)')).toBe(-2);
    expect(run('CEILING(1.5, 0.1)')).toBe(1.5);
    expect(run('CEILING(0.234, 0.01)')).toBe(0.24);
    expect(run('FLOOR(3.7, 2)')).toBe(2);
    expect(run('FLOOR(-2.5, -2)')).toBe(-2);
    expect(run('FLOOR(2.5, -2)')).toBe('#NUM!');
    expect(run('FLOOR(1.58, 0.1)')).toBe(1.5);
    expect(run('CEILING.MATH(-5.5, 2)')).toBe(-4);
    expect(run('CEILING.MATH(-5.5, 2, -1)')).toBe(-6);
    expect(run('FLOOR.MATH(-5.5, 2)')).toBe(-6);
    expect(run('FLOOR.MATH(-5.5, 2, -1)')).toBe(-4);
    expect(run('CEILING(4.2)')).toBe(5); // one argument, as in 1.0
    expect(run('FLOOR(4.8)')).toBe(4);
  });

  it('do integer arithmetic', () => {
    expect(run('EVEN(1.5)')).toBe(2);
    expect(run('EVEN(3)')).toBe(4);
    expect(run('EVEN(-1)')).toBe(-2);
    expect(run('ODD(1.5)')).toBe(3);
    expect(run('ODD(2)')).toBe(3);
    expect(run('ODD(-1)')).toBe(-1);
    expect(run('ODD(0)')).toBe(1);
    expect(run('MOD(3, 2)')).toBe(1);
    expect(run('MOD(-3, 2)')).toBe(1);
    expect(run('MOD(3, -2)')).toBe(-1);
    expect(run('MOD(3, 0)')).toBe('#DIV/0!');
    expect(run('QUOTIENT(5, 2)')).toBe(2);
    expect(run('QUOTIENT(-10, 3)')).toBe(-3);
    expect(run('GCD(24, 36)')).toBe(12);
    expect(run('GCD(5, 0)')).toBe(5);
    expect(run('LCM(4, 6)')).toBe(12);
    expect(run('LCM(24, 36)')).toBe(72);
    expect(run('FACT(5)')).toBe(120);
    expect(run('FACT(1.9)')).toBe(1);
    expect(run('FACT(-1)')).toBe('#NUM!');
    expect(run('FACTDOUBLE(7)')).toBe(105);
    expect(run('FACTDOUBLE(6)')).toBe(48);
    expect(run('COMBIN(8, 2)')).toBe(28);
    expect(run('COMBINA(4, 3)')).toBe(20);
    expect(run('PERMUT(100, 3)')).toBe(970200);
    expect(run('MULTINOMIAL(2, 3, 4)')).toBe(1260);
  });

  it('do powers, logs and trigonometry', () => {
    expect(run('POWER(5, 2)')).toBe(25);
    close(run('POWER(98.6, 3.2)'), 2401077.22206958);
    expect(run('SQRT(16)')).toBe(4);
    expect(run('SQRT(-16)')).toBe('#NUM!');
    close(run('SQRTPI(2)'), 2.50662827463);
    close(run('LN(EXP(1))'), 1);
    close(run('LOG(8, 2)'), 3);
    close(run('LOG(10)'), 1);
    close(run('LOG10(1000)'), 3);
    expect(run('LN(0)')).toBe('#NUM!');
    expect(run('SIGN(-3)')).toBe(-1);
    expect(run('ABS(-4)')).toBe(4);
    close(run('PI()'), Math.PI);
    close(run('DEGREES(PI())'), 180);
    close(run('RADIANS(270)'), 4.71238898);
    close(run('SIN(PI() / 2)'), 1);
    close(run('COS(0)'), 1);
    close(run('TAN(RADIANS(45))'), 1);
    close(run('ASIN(-0.5)'), -0.523598776);
    close(run('ACOS(-0.5)'), 2.094395102);
    close(run('ATAN(1)'), 0.785398163);
    close(run('ATAN2(1, 1)'), 0.785398163);
    close(run('ATAN2(-1, -1)'), -2.35619449);
    close(run('SINH(1)'), 1.175201194);
    close(run('COSH(4)'), 27.30823284);
    close(run('TANH(0.5)'), 0.462117157);
    const r = run('RANDBETWEEN(1, 6)') as number;
    expect(r >= 1 && r <= 6 && Number.isInteger(r)).toBe(true);
    const x = run('RAND()') as number;
    expect(x >= 0 && x < 1).toBe(true);
  });

  it('sum ranges, skipping text in them', () => {
    expect(run('SUM(A1:C4)')).toBe(510);
    expect(run('SUM(C1:C4, 5)')).toBe(105);
    expect(run('SUM($C$1:C4)')).toBe(100);
    expect(run('SUM(C:C)')).toBe(100);
    expect(run('SUM("3", 2)')).toBe(5); // text given directly is read as a number
    expect(run('SUMSQ(3, 4)')).toBe(25);
    expect(run('PRODUCT(C1:C2, 2)')).toBe(400);
    expect(run('SUMPRODUCT(A1:A2, C1:C2)')).toBe(3050);
    expect(run('SUMPRODUCT(A1:A2, C1:C3)')).toBe('#VALUE!');
    expect(run('SUBTOTAL(9, C1:C4)')).toBe(100);
    expect(run('SUBTOTAL(101, C1:C4)')).toBe(25);
  });

  it('sum and count with criteria', () => {
    expect(run('SUMIF(C1:C4, ">15")')).toBe(90);
    expect(run('SUMIF(B1:B4, "?en", C1:C4)')).toBe(20);
    expect(run('SUMIF(B1:B4, "<>Kim", C1:C4)')).toBe(90);
    expect(run('SUMIFS(C1:C4, A1:A4, ">=102", B1:B4, "<>Joe")')).toBe(50);
    expect(run('COUNTIF(B1:B4, "*a*")')).toBe(1);
    expect(run('COUNTIF(C1:C4, 20)')).toBe(1);
    expect(run('COUNTIF(C1:C4, "<=20")')).toBe(2);
    expect(run('COUNTIF(D1:F4, "")')).toBe(6);
    expect(run('COUNTIFS(A1:A4, ">101", C1:C4, "<40")')).toBe(2);
    close(run('AVERAGEIF(C1:C4, "<>20")'), 26.666666667);
    expect(run('AVERAGEIF(C1:C4, ">100")')).toBe('#DIV/0!');
    expect(run('AVERAGEIFS(C1:C4, A1:A4, "<103")')).toBe(15);
    expect(run('MAXIFS(C1:C4, A1:A4, "<104")')).toBe(30);
    expect(run('MINIFS(C1:C4, B1:B4, "<>Kim")')).toBe(20);
    expect(run('COUNTIF(B1:B4, "~*")')).toBe(0);
  });
});

describe('statistics functions', () => {
  const DATA = [1345, 1301, 1368, 1322, 1310, 1370, 1318, 1350, 1303, 1299];

  it('average, median and mode', () => {
    expect(run('AVERAGE(C1:C4)')).toBe(25);
    expect(run('AVERAGE(D1:F1)')).toBe('#DIV/0!');
    expect(over('MEDIAN(#R)', [1, 2, 3, 4, 5, 6])).toBe(3.5);
    expect(over('MEDIAN(#R)', [1, 2, 3, 4, 5])).toBe(3);
    expect(over('MODE.SNGL(#R)', [5.6, 4, 4, 3, 2, 4])).toBe(4);
    expect(over('MODE(#R)', [1, 2, 3])).toBe('#N/A');
    expect(over('AVERAGEA(#R)', [10, 7, 9, 2, 'Not available'])).toBe(5.6);
    expect(over('MAXA(#R)', [0, 0.2, 0.5, 0.4, true])).toBe(1);
    expect(over('MINA(#R)', [false, 0.2, 0.5, 0.4, 0.8])).toBe(0);
  });

  it('count', () => {
    expect(run('COUNT(A1:F4)')).toBe(11);
    expect(run('COUNTA(A1:F4)')).toBe(18);
    expect(run('COUNTBLANK(A1:F4)')).toBe(6);
    expect(run('COUNT(1, "x", 3)')).toBe(3); // given directly: any value that is not blank (1.0)
  });

  it('spread', () => {
    close(over('STDEV.S(#R)', DATA), 27.46391572);
    close(over('STDEV(#R)', DATA), 27.46391572);
    close(over('STDEV.P(#R)', DATA), 26.05455814);
    close(over('VAR.S(#R)', DATA), 754.2666667);
    close(over('VAR.P(#R)', DATA), 678.84);
    close(over('AVEDEV(#R)', [4, 5, 6, 7, 5, 4, 3]), 1.020408163);
    expect(over('DEVSQ(#R)', [4, 5, 8, 7, 11, 4, 3])).toBeCloseTo(48, 9);
    close(over('GEOMEAN(#R)', [4, 5, 8, 7, 11, 4, 3]), 5.476986969);
    close(over('HARMEAN(#R)', [4, 5, 8, 7, 11, 4, 3]), 5.028375962);
    close(run('STANDARDIZE(42, 40, 1.5)'), 1.333333333);
    expect(run('STDEV.S(1)')).toBe('#DIV/0!');
  });

  it('rank and percentiles', () => {
    expect(over('LARGE(#R, 3)', [3, 5, 3, 5, 4])).toBe(4);
    expect(over('SMALL(#R, 4)', [3, 4, 5, 2, 3, 4, 6, 4, 7])).toBe(4);
    expect(over('LARGE(#R, 9)', [1, 2])).toBe('#NUM!');
    expect(over('RANK.EQ(7, #R, 1)', [7, 3.5, 3.5, 1, 2])).toBe(5);
    expect(over('RANK(3.5, #R, 1)', [7, 3.5, 3.5, 1, 2])).toBe(3);
    expect(over('RANK.EQ(7, #R)', [7, 3.5, 3.5, 1, 2])).toBe(1);
    expect(over('RANK.AVG(94, #R)', [89, 88, 92, 101, 94, 97, 95])).toBe(4);
    expect(over('RANK.AVG(3.5, #R, 1)', [7, 3.5, 3.5, 1, 2])).toBe(3.5);
    close(over('PERCENTILE.INC(#R, 0.3)', [1, 3, 2, 4]), 1.9);
    close(over('PERCENTILE.EXC(#R, 0.25)', [1, 2, 3, 6, 6, 6, 7, 8, 9]), 2.5);
    expect(over('PERCENTILE.EXC(#R, 0)', [1, 2, 3])).toBe('#NUM!');
    close(over('QUARTILE.INC(#R, 1)', [1, 2, 4, 7, 8, 9, 10, 12]), 3.5);
    expect(over('QUARTILE.EXC(#R, 1)', [6, 7, 15, 36, 39, 40, 41, 42, 43, 47, 49])).toBe(15);
    expect(over('QUARTILE.EXC(#R, 3)', [6, 7, 15, 36, 39, 40, 41, 42, 43, 47, 49])).toBe(43);
    const pr = [13, 12, 11, 8, 4, 3, 2, 1, 1, 1];
    expect(over('PERCENTRANK.INC(#R, 2)', pr)).toBe(0.333);
    expect(over('PERCENTRANK.INC(#R, 4)', pr)).toBe(0.555);
    expect(over('PERCENTRANK.INC(#R, 8)', pr)).toBe(0.666);
    expect(over('PERCENTRANK.INC(#R, 5)', pr)).toBe(0.583);
  });

  it('correlation and regression', () => {
    const two = (f: string, a: number[], b: number[]) =>
      engine.evaluate(
        f.replace('X', `A1:A${a.length}`).replace('Y', `B1:B${b.length}`),
        sheetScope(a.map((v, i) => [v, b[i]])),
      );
    close(two('CORREL(X, Y)', [3, 2, 4, 5, 6], [9, 7, 12, 15, 17]), 0.997054486);
    close(two('PEARSON(X, Y)', [3, 2, 4, 5, 6], [9, 7, 12, 15, 17]), 0.997054486);
    close(two('COVARIANCE.P(X, Y)', [3, 2, 4, 5, 6], [9, 7, 12, 15, 17]), 5.2);
    close(two('COVARIANCE.S(X, Y)', [2, 4, 8], [5, 11, 12]), 9.666666667);
    close(two('SLOPE(X, Y)', [2, 3, 9, 1, 8, 7, 5], [6, 5, 11, 7, 5, 4, 4]), 0.305555556);
    close(two('INTERCEPT(X, Y)', [2, 3, 9, 1, 8], [6, 5, 11, 7, 5]), 0.048387097);
    close(two('RSQ(X, Y)', [2, 3, 9, 1, 8, 7, 5], [6, 5, 11, 7, 5, 4, 4]), 0.05795019);
    close(two('FORECAST(30, X, Y)', [6, 7, 9, 15, 21], [20, 28, 31, 38, 40]), 10.607253086);
    close(two('FORECAST.LINEAR(30, X, Y)', [6, 7, 9, 15, 21], [20, 28, 31, 38, 40]), 10.607253086);
  });
});

describe('text functions', () => {
  it('cut, find and replace', () => {
    expect(run('LEFT("Sale Price", 4)')).toBe('Sale');
    expect(run('RIGHT("Sale Price", 5)')).toBe('Price');
    expect(run('MID("Fluid Flow", 1, 5)')).toBe('Fluid');
    expect(run('MID("Fluid Flow", 7, 20)')).toBe('Flow');
    expect(run('MID("Fluid Flow", 20, 5)')).toBe('');
    expect(run('LEN("Phoenix, AZ")')).toBe(11);
    expect(run('FIND("M", "Miriam McGovern")')).toBe(1);
    expect(run('FIND("m", "Miriam McGovern")')).toBe(6);
    expect(run('FIND("M", "Miriam McGovern", 3)')).toBe(8);
    expect(run('FIND("z", "abc")')).toBe('#VALUE!');
    expect(run('SEARCH("e", "Statements", 6)')).toBe(7);
    expect(run('SEARCH("margin", "Profit Margin")')).toBe(8);
    expect(run('SEARCH("p?o", "Profit")')).toBe(1);
    expect(run('SUBSTITUTE("Sales Data", "Sales", "Cost")')).toBe('Cost Data');
    expect(run('SUBSTITUTE("Quarter 1, 2008", "1", "2", 1)')).toBe('Quarter 2, 2008');
    expect(run('SUBSTITUTE("Quarter 1, 2011", "1", "2", 3)')).toBe('Quarter 1, 2012');
    expect(run('REPLACE("abcdefghijk", 6, 5, "*")')).toBe('abcde*k');
    expect(run('REPLACE("2009", 3, 2, "10")')).toBe('2010');
    expect(run('TEXTBEFORE("Red riding hood\'s, red hood", "hood")')).toBe('Red riding ');
    expect(run('TEXTAFTER("Red riding hood\'s, red hood", "hood")')).toBe("'s, red hood");
    expect(run('TEXTAFTER("a-b-c", "-", -1)')).toBe('c');
    expect(run('TEXTBEFORE("a-b-c", "-", 2)')).toBe('a-b');
    expect(run('TEXTBEFORE("abc", "x")')).toBe('#N/A');
  });

  it('change case, trim and join', () => {
    expect(run('PROPER("this is a TITLE")')).toBe('This Is A Title');
    expect(run('PROPER("2-way street")')).toBe('2-Way Street');
    expect(run('PROPER("76BudGet")')).toBe('76Budget');
    expect(run('UPPER("total")')).toBe('TOTAL');
    expect(run('LOWER("E. E. Cummings")')).toBe('e. e. cummings');
    expect(run('TRIM("  First Quarter   Earnings ")')).toBe('First Quarter Earnings');
    expect(run('CLEAN(CHAR(9) & "Monthly report" & CHAR(10))')).toBe('Monthly report');
    expect(run('REPT("*-", 3)')).toBe('*-*-*-');
    expect(run('CONCAT("a", 1.5, TRUE)')).toBe('a1.5TRUE');
    expect(run('CONCATENATE(B1, " ", C1)')).toBe('Kim 10');
    expect(run('CONCAT(B1:B3)')).toBe('KimBenAna');
    expect(run('TEXTJOIN(", ", TRUE, "a", "", "b")')).toBe('a, b');
    expect(run('TEXTJOIN("-", FALSE, D1:F1, "")')).toBe('Q1-Q2-Q3-');
    expect(run('TEXTJOIN(",", TRUE, B1:B4)')).toBe('Kim,Ben,Ana,Joe');
    expect(run('EXACT("word", "Word")')).toBe(false);
    expect(run('EXACT("word", "word")')).toBe(true);
  });

  it('convert codes and values', () => {
    expect(run('CHAR(65)')).toBe('A');
    expect(run('CODE("A")')).toBe(65);
    expect(run('UNICHAR(8364)')).toBe('€');
    expect(run('UNICODE("€")')).toBe(8364);
    expect(run('T("Rainfall")')).toBe('Rainfall');
    expect(run('T(19)')).toBe('');
    expect(run('N(TRUE)')).toBe(1);
    expect(run('N("7")')).toBe(0);
    expect(run('VALUE("$1,000")')).toBe(1000);
    expect(run('VALUE("50%")')).toBe(0.5);
    close(run('VALUE("16:48:00") - VALUE("12:00:00")'), 0.2);
    expect(run('VALUE("abc")')).toBe('#VALUE!');
    expect(run('NUMBERVALUE("2.500,27", ",", ".")')).toBe(2500.27);
    expect(run('NUMBERVALUE("3.5%")')).toBe(0.035);
  });

  it('format numbers and dates as text', () => {
    expect(run('TEXT(1234.567, "$#,##0.00")')).toBe('$1,234.57');
    expect(run('TEXT(0.285, "0.0%")')).toBe('28.5%');
    expect(run('TEXT(1234.5, "#,##0")')).toBe('1,235');
    expect(run('TEXT(1234, "0000000")')).toBe('0001234');
    expect(run('TEXT(12345.678, "0.00E+00")')).toBe('1.23E+04');
    expect(run('TEXT(-5, "0;(0)")')).toBe('(5)');
    expect(run('TEXT(0, "0;(0);""zero""")')).toBe('zero');
    expect(run('TEXT(-5.5, "0.0")')).toBe('-5.5');
    expect(run('TEXT(3.14159, "#.##")')).toBe('3.14');
    expect(run('TEXT(12000, "#,##0,""K""")')).toBe('12K');
    expect(run('TEXT(DATE(2024, 3, 5), "yyyy-mm-dd")')).toBe('2024-03-05');
    expect(run('TEXT(DATE(2024, 3, 5), "dddd, mmmm d")')).toBe('Tuesday, March 5');
    expect(run('TEXT(DATE(2024, 3, 5), "dd/mm/yy")')).toBe('05/03/24');
    expect(run('TEXT(DATE(2024, 12, 1), "mmm yyyy")')).toBe('Dec 2024');
    expect(run('TEXT(0.5, "hh:mm")')).toBe('12:00');
    expect(run('TEXT(0.75, "h:mm AM/PM")')).toBe('6:00 PM');
    expect(run('TEXT("12.5", "0.00")')).toBe('12.50');
    expect(run('FIXED(1234.567, 1)')).toBe('1,234.6');
    expect(run('FIXED(1234.567, -1)')).toBe('1,230');
    expect(run('FIXED(-1234.567, -1, TRUE)')).toBe('-1230');
    expect(run('FIXED(44.332)')).toBe('44.33');
    expect(run('DOLLAR(1234.567, 2)')).toBe('$1,234.57');
    expect(run('DOLLAR(-1234.567, -2)')).toBe('($1,200)');
  });
});

describe('date functions', () => {
  it('build and take apart dates', () => {
    expect(ymd(run('DATE(2008, 1, 2)'))).toBe('2008-01-02');
    expect(ymd(run('DATE(2008, 14, 2)'))).toBe('2009-02-02');
    expect(ymd(run('DATE(2008, 1, 35)'))).toBe('2008-02-04');
    expect(ymd(run('DATE(108, 1, 2)'))).toBe('2008-01-02');
    expect(ymd(run('DATE(2008, 1, -15)'))).toBe('2007-12-16');
    expect(run('YEAR(DATE(2024, 7, 9))')).toBe(2024);
    expect(run('MONTH("2024-07-09")')).toBe(7);
    expect(run('DAY(DATE(2024, 7, 9))')).toBe(9);
    expect(ymd(run('DATEVALUE("2011-08-22")'))).toBe('2011-08-22');
    expect(ymd(run('TODAY()'))).toBe(ymd(new Date()));
    expect(run('NOW()')).toBeInstanceOf(Date);
  });

  it('do date arithmetic in days', () => {
    expect(ymd(run('DATE(2024, 1, 31) + 1'))).toBe('2024-02-01');
    expect(ymd(run('DATE(2024, 3, 1) - 1'))).toBe('2024-02-29');
    expect(run('DATE(2024, 3, 1) - DATE(2024, 2, 1)')).toBe(29);
    expect(run('DAYS(DATE(2021, 3, 15), DATE(2021, 2, 1))')).toBe(42);
    expect(run('DAYS360(DATE(2011, 1, 30), DATE(2011, 12, 31))')).toBe(330);
    expect(run('DAYS360(DATE(2011, 1, 30), DATE(2011, 12, 31), TRUE)')).toBe(330);
    expect(run('DAYS360(DATE(2011, 2, 28), DATE(2011, 3, 31))')).toBe(30);
  });

  it('move by months and find month ends', () => {
    expect(ymd(run('EDATE(DATE(2011, 1, 15), 1)'))).toBe('2011-02-15');
    expect(ymd(run('EDATE(DATE(2011, 1, 15), -1)'))).toBe('2010-12-15');
    expect(ymd(run('EDATE(DATE(2011, 1, 31), 1)'))).toBe('2011-02-28');
    expect(ymd(run('EOMONTH(DATE(2011, 1, 1), 1)'))).toBe('2011-02-28');
    expect(ymd(run('EOMONTH(DATE(2011, 1, 1), -3)'))).toBe('2010-10-31');
    expect(ymd(run('EOMONTH("2024-02-10", 0)'))).toBe('2024-02-29');
  });

  it('count weekdays and weeks', () => {
    expect(run('WEEKDAY(DATE(2008, 2, 14))')).toBe(5);
    expect(run('WEEKDAY(DATE(2008, 2, 14), 2)')).toBe(4);
    expect(run('WEEKDAY(DATE(2008, 2, 14), 3)')).toBe(3);
    expect(run('WEEKDAY(DATE(2008, 2, 14), 11)')).toBe(4);
    expect(run('WEEKDAY(DATE(2008, 2, 14), 9)')).toBe('#NUM!');
    expect(run('WEEKNUM(DATE(2012, 3, 9))')).toBe(10);
    expect(run('WEEKNUM(DATE(2012, 3, 9), 2)')).toBe(11);
    expect(run('ISOWEEKNUM(DATE(2012, 3, 9))')).toBe(10);
    expect(run('ISOWEEKNUM(DATE(2021, 1, 1))')).toBe(53);
    expect(run('WEEKNUM(DATE(2021, 1, 1), 21)')).toBe(53);
  });

  it('count working days', () => {
    const h = sheetScope([
      [new Date(2012, 10, 22)],
      [new Date(2012, 11, 4)],
      [new Date(2013, 0, 21)],
    ]);
    expect(run('NETWORKDAYS(DATE(2012, 10, 1), DATE(2013, 3, 1))')).toBe(110);
    expect(run('NETWORKDAYS(DATE(2012, 10, 1), DATE(2013, 3, 1), A1)', h)).toBe(109);
    expect(run('NETWORKDAYS(DATE(2012, 10, 1), DATE(2013, 3, 1), A1:A3)', h)).toBe(107);
    const w = sheetScope([
      [new Date(2008, 10, 26)],
      [new Date(2008, 11, 4)],
      [new Date(2009, 0, 21)],
    ]);
    expect(ymd(run('WORKDAY(DATE(2008, 10, 1), 151)'))).toBe('2009-04-30');
    expect(ymd(run('WORKDAY(DATE(2008, 10, 1), 151, A1:A3)', w))).toBe('2009-05-05');
    expect(ymd(run('WORKDAY(DATE(2024, 1, 8), -1)'))).toBe('2024-01-05');
  });

  it('measure spans', () => {
    expect(run('DATEDIF(DATE(2001, 1, 1), DATE(2003, 1, 1), "Y")')).toBe(2);
    expect(run('DATEDIF(DATE(2001, 6, 1), DATE(2002, 8, 15), "D")')).toBe(440);
    expect(run('DATEDIF(DATE(2001, 6, 1), DATE(2002, 8, 15), "YD")')).toBe(75);
    expect(run('DATEDIF(DATE(2001, 6, 1), DATE(2002, 8, 15), "M")')).toBe(14);
    expect(run('DATEDIF(DATE(2001, 6, 1), DATE(2002, 8, 15), "YM")')).toBe(2);
    expect(run('DATEDIF(DATE(2001, 6, 1), DATE(2002, 8, 15), "MD")')).toBe(14);
    expect(run('DATEDIF(DATE(2003, 1, 1), DATE(2001, 1, 1), "Y")')).toBe('#NUM!');
    close(run('YEARFRAC(DATE(2012, 1, 1), DATE(2012, 7, 30))'), 0.580555556);
    close(run('YEARFRAC(DATE(2012, 1, 1), DATE(2012, 7, 30), 1)'), 0.576502732);
    close(run('YEARFRAC(DATE(2012, 1, 1), DATE(2012, 7, 30), 3)'), 0.578082192);
    close(run('YEARFRAC(DATE(2012, 1, 1), DATE(2012, 7, 30), 2)'), 0.586111111);
  });

  it('read times as fractions of a day', () => {
    expect(run('TIME(12, 0, 0)')).toBe(0.5);
    close(run('TIME(16, 48, 10)'), 0.700115741);
    expect(run('HOUR(0.75)')).toBe(18);
    expect(run('MINUTE("12:45:00 PM")')).toBe(45);
    expect(run('SECOND("4:48:18 PM")')).toBe(18);
    close(run('TIMEVALUE("2:24 AM")'), 0.1);
    close(run('TIMEVALUE("22-Aug-2011 6:35 AM")'), 0.274305556);
    expect(run('HOUR(DATE(2024, 1, 1) + 0.25)')).toBe(6);
  });
});

describe('logical and information functions', () => {
  it('choose between values', () => {
    expect(run('IFS(5 > 3, "a", TRUE, "b")')).toBe('a');
    expect(run('IFS(1 > 3, "a", 2 > 3, "b")')).toBe('#N/A');
    expect(run('SWITCH(2, 1, "x", 2, "y", "z")')).toBe('y');
    expect(run('SWITCH(9, 1, "x", "def")')).toBe('def');
    expect(run('SWITCH(9, 1, "x")')).toBe('#N/A');
    expect(run('CHOOSE(2, "a", "b", 1 / 0)')).toBe('b');
    expect(run('CHOOSE(4, "a", "b")')).toBe('#VALUE!');
    expect(run('XOR(TRUE, FALSE)')).toBe(true);
    expect(run('XOR(3 > 0, 2 < 9)')).toBe(false);
    expect(run('AND(C1:C4)')).toBe(true);
    expect(run('OR(C1:C4 > 100, FALSE)')).toBe(false);
    expect(run('NOT(FALSE)')).toBe(true);
    expect(run('TRUE()')).toBe(true);
    expect(run('IFERROR(NA(), "none")')).toBe('none');
    expect(run('IFNA(NA(), "x")')).toBe('x');
    expect(run('IFNA(1 / 0, "x")')).toBe('#DIV/0!');
    expect(run('IFNA(5, "x")')).toBe(5);
  });

  it('tell what a value is', () => {
    expect(run('ISNUMBER(4)')).toBe(true);
    expect(run('ISNUMBER("4")')).toBe(false);
    expect(run('ISTEXT(B1)')).toBe(true);
    expect(run('ISNONTEXT(C1)')).toBe(true);
    expect(run('ISLOGICAL(TRUE)')).toBe(true);
    expect(run('ISBLANK(D3)')).toBe(true);
    expect(run('ISERROR(NA())')).toBe(true);
    expect(run('ISERR(NA())')).toBe(false);
    expect(run('ISERR(1 / 0)')).toBe(true);
    expect(run('ISNA(NA())')).toBe(true);
    expect(run('ISERROR(5)')).toBe(false);
    expect(run('ERROR.TYPE(1 / 0)')).toBe(2);
    expect(run('ERROR.TYPE(NA())')).toBe(7);
    expect(run('ERROR.TYPE(1)')).toBe('#N/A');
    expect(run('TYPE("x")')).toBe(2);
    expect(run('TYPE(1)')).toBe(1);
    expect(run('TYPE(TRUE)')).toBe(4);
    expect(run('TYPE(A1:B2)')).toBe(64);
    expect(run('ISEVEN(-1)')).toBe(false);
    expect(run('ISODD(5)')).toBe(true);
    expect(run('NA()')).toBe('#N/A');
  });
});

describe('lookup functions', () => {
  it('VLOOKUP and HLOOKUP', () => {
    expect(run('VLOOKUP(102, A1:C4, 2, FALSE)')).toBe('Ben');
    expect(run('VLOOKUP(105, A1:C4, 2, FALSE)')).toBe('#N/A');
    expect(run('VLOOKUP(102.5, A1:C4, 3, TRUE)')).toBe(20);
    expect(run('VLOOKUP(102.5, A1:C4, 3)')).toBe(20);
    expect(run('VLOOKUP(100, A1:C4, 2)')).toBe('#N/A');
    expect(run('VLOOKUP(999, A1:C4, 2)')).toBe('Joe');
    expect(run('VLOOKUP(102, A1:C4, 4, FALSE)')).toBe('#REF!');
    expect(run('VLOOKUP("b*", B1:C4, 2, FALSE)')).toBe(20);
    expect(run('VLOOKUP("ANA", B1:C4, 2, FALSE)')).toBe(30);
    expect(run('HLOOKUP("Q2", D1:F2, 2, FALSE)')).toBe(7);
    expect(run('HLOOKUP("Q9", D1:F2, 2, FALSE)')).toBe('#N/A');
  });

  it('INDEX and MATCH', () => {
    expect(run('INDEX(A1:C4, 2, 3)')).toBe(20);
    expect(run('INDEX(A1:C4, 4, 2)')).toBe('Joe');
    expect(run('INDEX(A1:C4, 5, 1)')).toBe('#REF!');
    expect(run('INDEX(D1:F1, 2)')).toBe('Q2');
    expect(run('SUM(INDEX(A1:C4, 0, 3))')).toBe(100);
    expect(run('MATCH(103, A1:A4, 0)')).toBe(3);
    expect(run('MATCH(102.5, A1:A4)')).toBe(2);
    expect(run('MATCH(100, A1:A4)')).toBe('#N/A');
    expect(run('MATCH("a?a", B1:B4, 0)')).toBe(3);
    expect(run('MATCH("Q3", D1:F1, 0)')).toBe(3);
    expect(run('INDEX(B1:B4, MATCH(30, C1:C4, 0))')).toBe('Ana');
    expect(run('ROWS(A1:C4)')).toBe(4);
    expect(run('COLUMNS(A1:C4)')).toBe(3);
    expect(run('ROW(C3)')).toBe(3);
    expect(run('COLUMN(C3)')).toBe(3);
    expect(run('ROW()')).toBe(3);
    expect(run('COLUMN()')).toBe(7);
  });

  it('MATCH on a list sorted from largest down', () => {
    const s = sheetScope([[40], [30], [20], [10]]);
    expect(run('MATCH(25, A1:A4, -1)', s)).toBe(2);
    expect(run('MATCH(45, A1:A4, -1)', s)).toBe('#N/A');
  });

  it('XLOOKUP, XMATCH and LOOKUP', () => {
    expect(run('XLOOKUP("Ana", B1:B4, C1:C4)')).toBe(30);
    expect(run('XLOOKUP("Zed", B1:B4, C1:C4, "none")')).toBe('none');
    expect(run('XLOOKUP("Zed", B1:B4, C1:C4)')).toBe('#N/A');
    expect(run('XLOOKUP(25, C1:C4, B1:B4, "-", 1)')).toBe('Ana');
    expect(run('XLOOKUP(25, C1:C4, B1:B4, "-", -1)')).toBe('Ben');
    expect(run('XLOOKUP("?en", B1:B4, A1:A4, "-", 2)')).toBe(102);
    expect(run('XLOOKUP("Ben", B1:B4, A1:C4)')).toBe(102); // the row; a cell shows its first value
    expect(run('SUM(XLOOKUP("Ben", B1:B4, A1:C4))')).toBe(122);
    expect(run('XLOOKUP("Q2", D1:F1, D2:F2)')).toBe(7);
    expect(run('XMATCH(30, C1:C4)')).toBe(3);
    expect(run('XMATCH(35, C1:C4, 1)')).toBe(4);
    expect(run('XMATCH(35, C1:C4, -1)')).toBe(3);
    expect(run('LOOKUP(102.5, A1:A4, B1:B4)')).toBe('Ben');
    expect(run('LOOKUP(103, A1:C4)')).toBe(30);
  });

  it('dynamic array functions feed other functions', () => {
    const s = sheetScope([['a'], ['b'], ['A'], ['c'], ['b']]);
    expect(run('COUNTA(UNIQUE(A1:A5))', s)).toBe(3);
    expect(run('INDEX(SORT(C1:C4, 1, -1), 1)')).toBe(40);
    expect(run('SUM(FILTER(C1:C4, C1:C4 > 15))')).toBe('#VALUE!'); // no array arithmetic
    expect(run('SUM(SEQUENCE(4))')).toBe(10);
    expect(run('INDEX(TRANSPOSE(A1:B2), 2, 1)')).toBe('Kim');
  });
});

describe('financial functions', () => {
  it('loans and investments', () => {
    close(run('PMT(0.08 / 12, 10, 10000)'), -1037.03208935);
    close(run('PMT(0.06 / 12, 18 * 12, 0, 50000)'), -129.08116086);
    close(run('PMT(0, 10, 1000)'), -100);
    close(run('IPMT(0.1 / 12, 1, 36, 8000)'), -66.6666666667);
    close(run('IPMT(0.1, 3, 3, 8000)'), -292.4471299094);
    close(run('PPMT(0.1 / 12, 1, 24, 2000)'), -75.6231860084);
    close(run('FV(0.06 / 12, 10, -200, -500, 1)'), 2581.40337406);
    close(run('FV(0.12 / 12, 12, -1000)'), 12682.5030131);
    close(run('PV(0.08 / 12, 12 * 20, 500)'), -59777.1458511);
    close(run('NPER(0.12 / 12, -100, -1000, 10000, 1)'), 59.6738656743);
    close(run('NPER(0.12 / 12, -100, -1000)'), -9.5785940398);
    close(run('RATE(4 * 12, -200, 8000)'), 0.00770147248);
    expect(run('SLN(30000, 7500, 10)')).toBe(2250);
  });

  it('cash flows', () => {
    const s = sheetScope([[-10000], [3000], [4200], [6800]]);
    close(run('NPV(0.1, A1:A4)', s), 1188.44341396);
    const irr = sheetScope([[-70000], [12000], [15000], [18000], [21000], [26000]]);
    close(run('IRR(A1:A6)', irr), 0.086630948);
    expect(run('IRR(A1:A5)', irr)).toBeCloseTo(-0.0212448, 6);
    expect(run('IRR(A2:A3)', irr)).toBe('#NUM!');
  });
});

describe('A1 references in the parser', () => {
  it('reads addresses, absolute parts and whole columns', () => {
    expect(run('A1 + C2')).toBe(121);
    expect(run('$A$1 + C$2 + $C2')).toBe(141);
    expect(run('b1')).toBe('Kim'); // any case
    expect(run('SUM(A1:A2, C:C)')).toBe(303);
    expect(run('SUM(C4:C1)')).toBe(100); // corners in any order
    expect(run('A1:B2')).toBe(101); // a range in a cell shows its first value
    expect(run('A1:')).toBe('#ERROR!');
    expect(run('A1:5')).toBe('#ERROR!');
    expect(run('A:B2')).toBe('#ERROR!');
  });

  it('reads 50% as a number', () => {
    expect(run('200 * 50%')).toBe(100);
    expect(run('-10%')).toBe(-0.1);
  });

  it('prefers a field over an address of the same spelling', () => {
    const s = sheetScope(SHEET, { ab1: 7 });
    expect(run('ab1 * 2', s)).toBe(14);
    expect(run('A1 + ab1', s)).toBe(108);
  });

  it('reads addresses as names where no sheet is given', () => {
    const plain = new FormulaEngine();
    expect(plain.evaluate('B3 + 1', { get: (n) => (n === 'B3' ? 4 : null) })).toBe(5);
    expect(plain.evaluate('SUM(A1:A2)', { get: () => null })).toBe('#REF!');
  });

  it('keeps errors inside ranges for the functions that handle them', () => {
    const s = sheetScope([[1], [new FormulaError('#DIV/0!')], [3]]);
    expect(run('SUM(A1:A3)', s)).toBe('#DIV/0!');
    expect(run('IFERROR(SUM(A1:A3), 0)', s)).toBe(0);
    expect(run('COUNTIF(A1:A3, ">0")', s)).toBe(2);
    expect(run('ISERROR(A2)', s)).toBe(true);
  });
});
