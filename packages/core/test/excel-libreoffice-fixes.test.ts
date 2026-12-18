import { afterEach, describe, expect, it } from 'vitest';
import { cellFormulas, zipParts } from './helpers/xlsxParts';
import { cleanup, make } from './helpers/roundtrip';

afterEach(cleanup);

const sheet = (bytes: Uint8Array) => zipParts(bytes).get('xl/worksheets/sheet1.xml')!;

/** What opening the exported files in LibreOffice found (item 86). */
describe('Excel export fixes found in LibreOffice (86)', () => {
  it('writes a formula giving a day as a serial number with a date format', () => {
    const grid = make({
      rowData: [
        { id: 1, item: '=DATE(2024,2,29)', qty: '=DATE(2024,1,1)' as never, price: 1, total: 2 },
      ],
    });
    const xml = sheet(grid.getExcelBytes());
    // a text column: the day, not "Thu Feb 29 2024 00:00:00 GMT…" in the export's time zone
    expect(xml).toMatch(/<c r="A2" s="\d+"><f>DATE\(2024,2,29\)<\/f><v>45351<\/v><\/c>/);
    // a number column: the serial number, not milliseconds
    expect(xml).toMatch(/<c r="B2"[^>]*><f>DATE\(2024,1,1\)<\/f><v>45292<\/v><\/c>/);
  });

  it("gives FILTER the grid's #N/A for no rows, where Excel would say #CALC!", () => {
    const grid = make({
      rowData: [
        { id: 1, item: 'a', qty: 1, price: 2, total: '=FILTER(B1:B2,B1:B2>5)' },
        { id: 2, item: 'b', qty: 2, price: 2, total: '=FILTER(B1:B2,B1:B2>1,0)' },
      ],
    });
    expect(cellFormulas(sheet(grid.getExcelBytes()))).toEqual({
      D2: '_xlfn._xlws.FILTER(B2:B3,B2:B3>5,NA())',
      D3: '_xlfn._xlws.FILTER(B2:B3,B2:B3>1,0)',
    });
  });
});
