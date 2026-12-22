// An exported sheet holds rows that are not data: the footer totals, group rows and group
// total rows. Importing the file back must give only the data rows.
import { afterEach, describe, expect, it } from 'vitest';
import { buildXlsx, getWorkbookBytes, readXlsxSheet, type GridOptions } from '../src';
import { summaryRowsFormulas, summaryRowsOf } from '../src/export/summaryRows';
import { cleanup, file, make, type Row } from './helpers/roundtrip';

afterEach(cleanup);

const columns: GridOptions<Row>['columns'] = [
  { field: 'item' },
  { field: 'region' },
  { field: 'qty', type: 'number', aggregate: 'sum' },
];

const rows = (): Row[] => [
  { id: 1, item: 'pen', region: 'North', qty: 3 },
  { id: 2, item: 'cup', region: 'South', qty: 4 },
  { id: 3, item: 'mug', region: 'North', qty: 5 },
];

const items = (rows: Row[]) => rows.map((r) => [r.item, r.region, r.qty]);

describe('Excel import of an exported sheet with totals', () => {
  it('leaves the footer totals out', async () => {
    const bytes = make({ columns, rowData: rows() }).getExcelBytes();
    const back = make({ columns });
    const result = await back.importFile(file(bytes));
    expect(result).toMatchObject({ added: 3, skipped: 1 });
    expect(items(back.getRowData())).toEqual(items(rows()));
  });

  it('leaves the footer totals out when they are SUBTOTAL formulas', async () => {
    const bytes = make({ columns, rowData: rows() }).getExcelBytes({ subtotals: true });
    const back = make({ columns });
    const result = await back.importFile(file(bytes), { formulas: true });
    expect(result.added).toBe(3);
    expect(items(back.getRowData())).toEqual(items(rows()));
  });

  it('leaves group rows and group total rows out', async () => {
    const grouped = make({
      columns,
      rowData: rows(),
      groupBy: ['region'],
      groupTotalRow: 'bottom',
      groupDefaultExpanded: true,
    });
    const bytes = grouped.getExcelBytes();
    const back = make({ columns });
    await back.importFile(file(bytes));
    const imported = items(back.getRowData());
    expect(imported).toHaveLength(3);
    expect(imported).toEqual(expect.arrayContaining(items(rows())));
  });

  it('marks the rows in the file, so a reader of its own can skip them', async () => {
    const bytes = make({ columns, rowData: rows() }).getExcelBytes();
    const sheet = await readXlsxSheet(bytes);
    // the header is line 0, the data lines 1 to 3, the totals line 4
    expect(sheet.summaryRows).toEqual([4]);
    expect(sheet.cells[4][2]).toBe(12);
  });

  it('marks each sheet of a workbook with its own rows', async () => {
    const a = make({ columns, rowData: rows() });
    const b = make({ columns, rowData: rows().slice(0, 1) });
    const bytes = getWorkbookBytes([
      { grid: a, sheetName: 'Same' },
      { grid: b, sheetName: 'Same' },
    ]);
    expect((await readXlsxSheet(bytes, { sheet: 0 })).summaryRows).toEqual([4]);
    expect((await readXlsxSheet(bytes, { sheet: 1 })).summaryRows).toEqual([2]);
  });

  it('splits a long list of rows over several names, each short enough for Excel', async () => {
    // every other row of 1,200: no runs to join, too long for one name
    const marked = Array.from({ length: 600 }, (_, i) => 2 * i);
    const formulas = summaryRowsFormulas('Sheet1', marked);
    expect(formulas.length).toBeGreaterThan(1);
    expect(Math.max(...formulas.map((f) => f.length))).toBeLessThanOrEqual(8000);
    const bytes = buildXlsx({
      name: 'Sheet1',
      columns: [{ header: 'n' }],
      rows: Array.from({ length: 1200 }, (_, i) => [i]),
      summaryRows: marked,
    });
    // under the header line
    expect((await readXlsxSheet(bytes)).summaryRows).toEqual(marked.map((r) => r + 1));
  });

  it('reads runs of rows and quoted sheet names', () => {
    expect(summaryRowsFormulas("Bob's sheet", [5, 6, 7, 9])).toEqual([
      "'Bob''s sheet'!$5:$7,'Bob''s sheet'!$9:$9",
    ]);
    expect(summaryRowsOf("'Bob''s sheet'!$5:$7,'Bob''s sheet'!$9:$9")).toEqual([4, 5, 6, 8]);
  });

  it('imports every row of a file without the mark, as before', async () => {
    const back = make({ columns });
    const plain = make({ columns: columns.map((c) => ({ ...c, aggregate: undefined })) });
    plain.setRowData([...rows(), { id: 4, item: 'Total', region: '', qty: 12 }]);
    const result = await back.importFile(file(plain.getExcelBytes()));
    expect(result.added).toBe(4);
  });
});
