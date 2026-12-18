import { afterEach, describe, expect, it } from 'vitest';
import {
  getWorkbookBytes,
  importWorkbook,
  linkSheets,
  readXlsxSheet,
  type Grid,
  type GridOptions,
} from '../src';
import { zip } from '../src/export/zip';
import { fromExcelName, importedPlaces } from '../src/import/fromExcelFormula';
import { cleanup, file, make, raw, type Row } from './helpers/roundtrip';

afterEach(cleanup);

const grouped: GridOptions<Row>['columns'] = [
  { field: 'item' },
  {
    header: 'Q1',
    children: [
      { field: 'q1s', header: 'Sales', type: 'number' },
      { field: 'q1c', header: 'Cost', type: 'number' },
    ],
  },
  {
    header: 'Q2',
    children: [
      { field: 'q2s', header: 'Sales', type: 'number' },
      { field: 'q2c', header: 'Cost', type: 'number' },
    ],
  },
];

const rows = (): Row[] => [
  { id: 1, item: 'pen', q1s: 10, q1c: 4, q2s: 12, q2c: 5 },
  { id: 2, item: 'cup', q1s: 7, q1c: 3, q2s: 9, q2c: 2 },
];

const values = (grid: Grid<Row>) =>
  grid.getRowData().map((r) => [r.item, r.q1s, r.q1c, r.q2s, r.q2c]);

describe('Excel import of header rows over several lines (87)', () => {
  it('reads the header groups the export writes, and picks columns by them', async () => {
    const bytes = make({ columns: grouped, rowData: rows() }).getExcelBytes();
    const back = make({ columns: grouped });
    const result = await back.importFile(file(bytes), { xlsx: 'full' });
    expect(result).toMatchObject({ added: 2, skipped: 0, unmatched: [] });
    expect(values(back)).toEqual([
      ['pen', 10, 4, 12, 5],
      ['cup', 7, 3, 9, 2],
    ]);
  });

  it('keeps one header line by default', async () => {
    const bytes = make({ columns: grouped, rowData: rows() }).getExcelBytes();
    const back = make({ columns: grouped });
    const result = await back.importFile(file(bytes));
    // the group line names the columns, as before: only item matches
    expect(result.unmatched).toEqual(['Q1', 'Q2']);
    expect(result.added).toBe(3);
  });

  it('takes a number of header lines, groups from the cells above', () => {
    const back = make({ columns: grouped });
    const result = back.importRows(
      [
        ['', 'Q2', '', 'Q1', ''],
        ['item', 'Sales', 'Cost', 'Sales', 'Cost'],
        ['pen', 1, 2, 3, 4],
      ],
      { headerRows: 2 },
    );
    expect(result.added).toBe(1);
    // without merges a group names only the column under its cell (Q2 › Sales, Q1 › Sales);
    // the Costs under none go to the Cost columns in turn
    expect(values(back)).toEqual([['pen', 3, 2, 1, 4]]);
  });

  it('gives a factory the column headers and their groups', async () => {
    const bytes = make({ columns: grouped, rowData: rows() }).getExcelBytes();
    const seen: unknown[] = [];
    await importWorkbook(bytes, (sheet) => {
      seen.push(sheet.headers, sheet.headerGroups);
      return make({
        columns: [
          { field: 'item' },
          ...['Q1', 'Q2'].map((q) => ({
            header: q,
            children: sheet.headers
              .filter((_, i) => sheet.headerGroups[i][0] === q)
              .map((h) => ({
                field: `${q.toLowerCase()}${String(h)[0].toLowerCase()}`,
                header: String(h),
              })),
          })),
        ] as GridOptions<Row>['columns'],
      });
    });
    expect(seen).toEqual([
      ['item', 'Sales', 'Cost', 'Sales', 'Cost'],
      [[], ['Q1'], ['Q1'], ['Q2'], ['Q2']],
    ]);
  });

  it('reads a header merged down over two group lines once', async () => {
    const two: GridOptions<Row>['columns'] = [
      { field: 'item' },
      {
        header: 'Year',
        children: [
          { header: 'Q1', children: [{ field: 'q1s', header: 'Sales', type: 'number' }] },
          { header: 'Q2', children: [{ field: 'q2s', header: 'Sales', type: 'number' }] },
        ],
      },
    ];
    const bytes = make({ columns: two, rowData: rows() }).getExcelBytes();
    const sheet = await readXlsxSheet(bytes, { merges: true });
    expect(sheet.cells.length).toBe(5); // three header lines, two rows
    const back = make({ columns: two });
    await back.importFile(file(bytes), { headerRows: 'auto' });
    expect(back.getRowData().map((r) => [r.item, r.q1s, r.q2s])).toEqual([
      ['pen', 10, 12],
      ['cup', 7, 9],
    ]);
  });
});

describe('Excel import of defined names (87)', () => {
  const named = () =>
    make({
      rowData: [
        { id: 1, item: 'pen', qty: 3, price: 2, total: '=qty*Rate' },
        { id: 2, item: 'book', qty: 1, price: 12, total: '=SUM(Prices)' },
        { id: 3, item: 'cup', qty: 4, price: 5, total: '=Twice*2' },
      ],
      names: { Rate: '0.5', Prices: 'C1:C3', Twice: 'Rate*2' },
    });

  it("reads the file's names into the grid's, so formulas using them stay formulas", async () => {
    const bytes = named().getExcelBytes();
    const back = make();
    await back.importFile(file(bytes), { xlsx: 'full' });
    expect(back.getNames()).toEqual({ Prices: '$C$1:$C$3', Rate: '0.5', Twice: 'Rate*2' });
    expect(raw(back, 'total')).toEqual(['=B1*Rate', '=SUM(Prices)', '=Twice*2']);
    const ids = back.getRowData().map((r) => String(r.id));
    expect(ids.map((id) => back.getValue(id, 'total'))).toEqual([1.5, 19, 2]);
  });

  it('keeps the values without names, and undoes the names with the import', async () => {
    const bytes = named().getExcelBytes();
    const back = make();
    await back.importFile(file(bytes), { xlsx: 'full', names: false });
    expect(back.getNames()).toEqual({});
    expect(raw(back, 'total')).toEqual([1.5, 19, 2]);

    const again = make();
    await again.importFile(file(bytes), { formulas: true, names: true });
    expect(Object.keys(again.getNames()).sort()).toEqual(['Prices', 'Rate', 'Twice']);
    again.undo();
    expect(again.getNames()).toEqual({});
    expect(again.getRowData()).toEqual([]);
  });

  it('leaves out names with relative addresses, other sheets or Excel’s own', async () => {
    const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const PKG = 'http://schemas.openxmlformats.org/package/2006/relationships';
    const bytes = zip([
      {
        name: 'xl/workbook.xml',
        data:
          `<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets><definedNames>` +
          `<definedName name="Corner">S!A2</definedName>` +
          `<definedName name="Far">Other!$A$2</definedName>` +
          `<definedName name="_xlnm.Print_Area" localSheetId="0">S!$A$1:$B$3</definedName>` +
          `<definedName name="Mine" localSheetId="0">S!$B$2:$B$3</definedName>` +
          `<definedName name="Mine">S!$A$2</definedName>` +
          `<definedName name="Theirs" localSheetId="1">S!$A$2</definedName>` +
          `</definedNames></workbook>`,
      },
      {
        name: 'xl/_rels/workbook.xml.rels',
        data: `<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
      },
      {
        name: 'xl/worksheets/sheet1.xml',
        data:
          `<worksheet xmlns="${NS}"><sheetData>` +
          `<row r="1"><c r="A1" t="inlineStr"><is><t>qty</t></is></c><c r="B1" t="inlineStr"><is><t>price</t></is></c><c r="C1" t="inlineStr"><is><t>total</t></is></c></row>` +
          `<row r="2"><c r="A2"><v>2</v></c><c r="B2"><v>3</v></c><c r="C2"><f>SUM(Mine)+Corner</f><v>9</v></c></row>` +
          `<row r="3"><c r="A3"><v>4</v></c><c r="B3"><v>4</v></c><c r="C3"><f>SUM(Mine)</f><v>7</v></c></row>` +
          `</sheetData></worksheet>`,
      },
    ]);
    const sheet = await readXlsxSheet(bytes, { names: true });
    // the sheet's own Mine hides the workbook's; another sheet's name and Excel's are not seen
    expect(sheet.names).toEqual([
      { name: 'Corner', formula: 'S!A2', local: false },
      { name: 'Far', formula: 'Other!$A$2', local: false },
      { name: 'Mine', formula: 'S!$B$2:$B$3', local: true },
    ]);
    const back = make();
    await back.importFile(file(bytes), { xlsx: 'full' });
    expect(back.getNames()).toEqual({ Mine: '$C$1:$C$2' });
    expect(raw(back, 'total')).toEqual([9, '=SUM(Mine)']);
  });

  it('translates a definition only when all its addresses are fixed', () => {
    const places = importedPlaces([0, 1, 2], [-1, 0, 1, 2]);
    const ctx = { sheet: () => ({ places }), isName: () => false, builtin: () => true };
    expect(fromExcelName("'S'!$B$2:$B$4", ctx)).toBe('$B$1:$B$3');
    expect(fromExcelName('S!$A:$A', ctx)).toBe('$A:$A');
    expect(fromExcelName('S!$A2', ctx)).toBeNull();
    expect(fromExcelName('SUM(S!$A$2:$A$3)*2', ctx)).toBe('SUM($A$1:$A$2)*2');
    expect(fromExcelName('Other*2', ctx)).toBeNull();
    expect(fromExcelName('Other*2', { ...ctx, definedName: () => true })).toBe('Other*2');
  });

  it("puts a workbook's names into the workbook, a sheet's own into its grid", async () => {
    const rates = make({
      columns: [{ field: 'item' }, { field: 'qty', type: 'number' }],
      rowData: [
        { id: 1, item: 'vat', qty: 0.1 },
        { id: 2, item: 'fee', qty: 5 },
      ],
    });
    const orders = make({
      rowData: [{ id: 1, item: 'a', qty: 10, price: 2, total: '=qty*(1+Vat)+Own' }],
      names: { Own: '7' },
    });
    const book = linkSheets({ Rates: rates, Orders: orders });
    book.defineName('Vat', 'Rates!$B$1');
    const bytes = getWorkbookBytes([
      { grid: orders, sheetName: 'Orders' },
      { grid: rates, sheetName: 'Rates' },
    ]);
    book.dispose();
    const made: Grid<Row>[] = [];
    const out = await importWorkbook(bytes, (sheet) => {
      const grid =
        sheet.name === 'Orders'
          ? make()
          : make({ columns: [{ field: 'item' }, { field: 'qty', type: 'number' }] });
      made.push(grid);
      return grid;
    });
    const [o] = made;
    expect(out.links?.getNames()).toEqual({ Vat: 'Rates!$B$1' });
    expect(o.getNames()).toEqual({ Own: '7' });
    expect(raw(o, 'total')).toEqual(['=B1*(1+Vat)+Own']);
    expect(o.getValue(String(o.getRowData()[0].id), 'total')).toBeCloseTo(18);
    out.links?.dispose();
  });

  it('makes no grid for the hidden sheets the export adds for itself', async () => {
    const grid = make({
      columns: [{ field: 'item', type: 'select', options: ['a, b', 'c'] }],
      rowData: [{ id: 1, item: 'c' }],
    });
    const bytes = grid.getExcelBytes({ includeDropdowns: true });
    const asked: string[] = [];
    const out = await importWorkbook(bytes, (sheet) => {
      asked.push(sheet.name);
      return make({ columns: [{ field: 'item' }] });
    });
    expect(asked).toEqual(['Sheet1']);
    expect(out.sheets.map((s) => [s.name, !!s.grid])).toEqual([
      ['Sheet1', true],
      ['Lists', false],
    ]);
    out.links?.dispose();
  });
});
