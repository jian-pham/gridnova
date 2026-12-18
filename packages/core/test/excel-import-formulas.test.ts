import { afterEach, describe, expect, it } from 'vitest';
import { readXlsxSheet } from '../src';
import { fromExcelFormula, importedPlaces } from '../src/import/fromExcelFormula';
import { cleanup, columns, file, make, raw, source, workbook } from './helpers/roundtrip';

afterEach(cleanup);

describe('Excel import of formulas (69)', () => {
  it('reads formulas back as the grid wrote them, field names as addresses', async () => {
    const bytes = make({ rowData: source() }).getExcelBytes();
    const back = make();
    const result = await back.importFile(file(bytes), { formulas: true });
    expect(result.added).toBe(4);
    expect(raw(back, 'total')).toEqual(['=B1*C1', '=B2*C2', '=ROUND(B3*C3/3,2)', '=SUM(D1:D3)']);
    const values = back.getRowData().map((r) => back.getValue(String(r.id), 'total'));
    expect(values).toEqual([6, 12, 6.67, 24.67]);
  });

  it('keeps the values by default', async () => {
    const bytes = make({ rowData: source() }).getExcelBytes();
    const back = make();
    await back.importFile(file(bytes));
    expect(raw(back, 'total')).toEqual([6, 12, 6.67, 24.67]);
  });

  it('moves addresses to rows appended under the grid’s own', async () => {
    const bytes = make({ rowData: source() }).getExcelBytes();
    const back = make({ rowData: [{ item: 'x', qty: 1, price: 1 }] });
    await back.importFile(file(bytes), { formulas: true });
    expect(raw(back, 'total').slice(1)).toEqual([
      '=B2*C2',
      '=B3*C3',
      '=ROUND(B4*C4/3,2)',
      '=SUM(D2:D4)',
    ]);
  });

  it('maps file columns to grid columns by header', async () => {
    const bytes = make({ rowData: source() }).getExcelBytes({ columns: ['total', 'qty', 'price'] });
    const back = make();
    await back.importFile(file(bytes), { formulas: true });
    // in the file total is A, qty B, price C; in the grid they are D, B, C
    expect(raw(back, 'total')[0]).toBe('=B1*C1');
  });

  it('leaves formulas in columns without `formulas` as values', async () => {
    const bytes = make({ rowData: source() }).getExcelBytes();
    const back = make({
      columns: columns!.map((c) => ({
        ...c,
        formulas: (c as { field: string }).field !== 'total',
      })),
    });
    await back.importFile(file(bytes), { formulas: true });
    expect(raw(back, 'total')).toEqual([6, 12, 6.67, 24.67]);
  });

  it('expands shared formulas and keeps what the grid cannot work out the same', async () => {
    const cells = [
      `<row r="1"><c r="A1" t="inlineStr"><is><t>qty</t></is></c><c r="B1" t="inlineStr"><is><t>price</t></is></c><c r="C1" t="inlineStr"><is><t>total</t></is></c></row>`,
      `<row r="2"><c r="A2"><v>2</v></c><c r="B2"><v>3</v></c><c r="C2"><f t="shared" ref="C2:C4" si="0">A2*B2</f><v>6</v></c></row>`,
      `<row r="3"><c r="A3"><v>4</v></c><c r="B3"><v>5</v></c><c r="C3"><f t="shared" si="0"/><v>20</v></c></row>`,
      `<row r="4"><c r="A4"><v>1</v></c><c r="B4"><v>1</v></c><c r="C4"><f t="shared" si="0"/><v>1</v></c></row>`,
      `<row r="5"><c r="A5"><v>-2</v></c><c r="B5"><v>2</v></c><c r="C5"><f>-A5^B5</f><v>4</v></c></row>`,
      `<row r="6"><c r="A6"><v>1</v></c><c r="B6"><v>1</v></c><c r="C6"><f>INDIRECT("A1")</f><v>7</v></c></row>`,
      `<row r="7"><c r="A7"><v>1</v></c><c r="B7"><v>1</v></c><c r="C7"><f>SUM(Prices)</f><v>8</v></c></row>`,
      `<row r="8"><c r="A8"><v>1</v></c><c r="B8"><v>1</v></c><c r="C8"><f>_xlfn.IFS(A8&gt;0,"y",TRUE,"n")</f><v>9</v></c></row>`,
      `<row r="9"><c r="A9"><v>1</v></c><c r="B9"><v>1</v></c><c r="C9"><f>Other!A1</f><v>10</v></c></row>`,
      `<row r="10"><c r="A10"><v>1</v></c><c r="B10"><v>1</v></c><c r="C10"><f>(2^3)^2</f><v>64</v></c></row>`,
    ].join('');
    const bytes = workbook(`<sheetData>${cells}</sheetData>`);
    const read = await readXlsxSheet(bytes, { formulas: true });
    expect(read.formulas!.slice(0, 3)).toEqual([
      { row: 1, col: 2, formula: 'A2*B2' },
      { row: 2, col: 2, formula: 'A3*B3' },
      { row: 3, col: 2, formula: 'A4*B4' },
    ]);
    expect((await readXlsxSheet(bytes)).formulas).toBeUndefined();

    const back = make({
      columns: [
        { field: 'qty', type: 'number' },
        { field: 'price', type: 'number' },
        { field: 'total', formulas: true },
      ],
    });
    await back.importFile(file(bytes), { formulas: true });
    expect(raw(back, 'total')).toEqual([
      '=A1*B1',
      '=A2*B2',
      '=A3*B3',
      '4', // Excel's minus goes before ^: the grid would read -(A5^B5)
      '7', // INDIRECT: not in the grid
      '8', // a defined name
      '=IFS(A7>0,"y",TRUE,"n")',
      '10', // a sheet that is not imported
      '=(2^3)^2',
    ]);
  });

  it('opens the round trip as one undo step', async () => {
    const bytes = make({ rowData: source() }).getExcelBytes();
    const back = make();
    await back.importFile(file(bytes), { formulas: true });
    back.undo();
    expect(back.getRowData()).toHaveLength(0);
  });
});

describe('fromExcelFormula', () => {
  const places = importedPlaces([0, 1, 2], [-1, 0, 1, 3]);
  const ctx = {
    sheet: (name?: string) => (name === undefined ? { places } : null),
    isName: () => false,
    builtin: () => true,
  };
  it('maps addresses and refuses ranges that come apart', () => {
    expect(fromExcelFormula('$A$2+B3', ctx)).toBe('=$A$1+B2');
    expect(fromExcelFormula('SUM(A2:A3)', ctx)).toBe('=SUM(A1:A2)');
    // file row 4 went to grid row 4, not 3
    expect(fromExcelFormula('SUM(A2:A4)', ctx)).toBeNull();
    // the header row was not imported
    expect(fromExcelFormula('A1', ctx)).toBeNull();
    // past the last file row: under the last row
    expect(fromExcelFormula('SUM(A4:A9)', ctx)).toBe('=SUM(A4:A9)');
    expect(fromExcelFormula('SUM(B:B)', ctx)).toBe('=SUM(B:B)');
    expect(fromExcelFormula('2^3^2', ctx)).toBeNull();
    expect(fromExcelFormula('2^-1', ctx)).toBe('=2^-1');
    expect(fromExcelFormula('Table1[qty]', ctx)).toBeNull();
    expect(fromExcelFormula('SUM({1,2})', ctx)).toBeNull();
  });
});

describe('Excel import of merges and frozen panes (69)', () => {
  it('reads merged ranges and panes back as the grid wrote them', async () => {
    const grid = make({
      rowData: source(),
      mergeCells: [{ rowId: 2, colId: 'qty', rowSpan: 2, colSpan: 2 }],
      freeze: { rows: 1, columns: 1 },
    });
    const bytes = grid.getExcelBytes({ freezePinnedColumns: true });
    const read = await readXlsxSheet(bytes, { merges: true, freeze: true });
    expect(read.merges).toEqual([{ row: 2, col: 1, rows: 2, cols: 2 }]);
    expect(read.freeze).toEqual({ rows: 2, columns: 1 });

    const back = make();
    await back.importFile(file(bytes), { merges: true, freeze: true });
    const ids = back.getRowData().map((r) => String(r.id));
    expect(back.getMergedCells()).toEqual([
      {
        rowId: ids[1],
        colId: 'qty',
        rowSpan: 2,
        colSpan: 2,
        rowIds: [ids[1], ids[2]],
        colIds: ['qty', 'price'],
      },
    ]);
    expect(back.getFreeze()).toEqual({ rows: 1, columns: 1 });
    back.undo();
    expect(back.getMergedCells()).toEqual([]);
    expect(back.getFreeze()).toEqual({ rows: 0, columns: 0 });
  });

  it('changes nothing without the options; xlsx: full turns them all on', async () => {
    const grid = make({
      rowData: source(),
      mergeCells: [{ rowId: 2, colId: 'item', rowSpan: 2, colSpan: 1 }],
      freeze: { rows: 1, columns: 0 },
    });
    const bytes = grid.getExcelBytes({ freezePinnedColumns: true });
    const plain = make();
    await plain.importFile(file(bytes));
    expect(plain.getMergedCells()).toEqual([]);
    expect(plain.getFreeze()).toEqual({ rows: 0, columns: 0 });
    expect(raw(plain, 'total')[0]).toBe(6);
    const full = make();
    await full.importFile(file(bytes), { xlsx: 'full' });
    expect(full.getMergedCells()).toHaveLength(1);
    expect(full.getFreeze()).toEqual({ rows: 1, columns: 0 });
    expect(raw(full, 'total')[0]).toBe('=B1*C1');
    const some = make();
    await some.importFile(file(bytes), { xlsx: 'full', formulas: false });
    expect(raw(some, 'total')[0]).toBe(6);
  });

  it('does not write the grid’s frozen rows without freezePinnedColumns', async () => {
    const grid = make({ rowData: source(), freeze: { rows: 2, columns: 0 } });
    const read = await readXlsxSheet(grid.getExcelBytes(), { freeze: true });
    expect(read.freeze).toEqual({ rows: 1, columns: 0 });
  });
});
