import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, readXlsxSheet, type Grid, type GridOptions } from '../src';
import { zip } from '../src/export/zip';
import { formatWithCode } from '../src/formula/textformat';

interface Row {
  id: number;
  name: string;
  qty: number;
}

const hosts: HTMLElement[] = [];
const grids: Grid<Row>[] = [];

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  const host = document.createElement('div');
  document.body.appendChild(host);
  hosts.push(host);
  const grid = createGrid<Row>(host, {
    columns: [{ field: 'name' }, { field: 'qty', type: 'number' }],
    rowData: [
      { id: 1, name: 'Ann', qty: 1234.5 },
      { id: 2, name: 'Bob', qty: 0.25 },
    ],
    getRowId: (r) => r.id,
    ...options,
  });
  grids.push(grid);
  return grid;
}

afterEach(() => {
  grids.splice(0).forEach((g) => g.destroy());
  hosts.splice(0).forEach((h) => h.remove());
});

const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006/relationships';

/** A workbook as Excel writes it: a theme, theme colors with tints, borders, number formats. */
function excelFile(): Uint8Array {
  return zip([
    {
      name: 'xl/workbook.xml',
      data: `<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data:
        `<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/>` +
        `<Relationship Id="rId2" Type="${REL}/theme" Target="theme/theme1.xml"/></Relationships>`,
    },
    {
      name: 'xl/theme/theme1.xml',
      data:
        `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:themeElements><a:clrScheme name="Office">` +
        `<a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>` +
        `<a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2>` +
        `<a:accent1><a:srgbClr val="4472C4"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2>` +
        `</a:clrScheme></a:themeElements></a:theme>`,
    },
    {
      name: 'xl/styles.xml',
      data:
        `<styleSheet xmlns="${NS}"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00 &quot;kg&quot;"/></numFmts>` +
        `<fonts count="3"><font><sz val="11"/><color theme="1"/></font><font><b/><color theme="4"/></font><font><i/><color indexed="10"/></font></fonts>` +
        `<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>` +
        `<fill><patternFill patternType="solid"><fgColor theme="5" tint="0.79998168889431442"/></patternFill></fill></fills>` +
        `<borders count="2"><border/><border><left style="thin"><color auto="1"/></left><right/><top style="medium"><color rgb="FFFF0000"/></top><bottom style="dashed"><color theme="4"/></bottom></border></borders>` +
        `<cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>` +
        `<xf numFmtId="164" fontId="1" fillId="2" borderId="1" applyNumberFormat="1"/>` +
        `<xf numFmtId="10" fontId="2" fillId="0" borderId="0"/>` +
        `<xf numFmtId="14" fontId="0" fillId="0" borderId="0"/>` +
        `<xf numFmtId="0" fontId="0" fillId="2" borderId="0"/></cellXfs></styleSheet>`,
    },
    {
      name: 'xl/worksheets/sheet1.xml',
      data:
        `<worksheet xmlns="${NS}"><cols><col min="3" max="3" style="4"/></cols><sheetData>` +
        `<row r="1"><c r="A1" t="inlineStr"><is><t>name</t></is></c><c r="B1" t="inlineStr"><is><t>qty</t></is></c></row>` +
        `<row r="2"><c r="A2" t="inlineStr"><is><t>a</t></is></c><c r="B2" s="1"><v>1234.5</v></c><c r="C2"><v>1</v></c></row>` +
        `<row r="3"><c r="A3" s="2" t="inlineStr"><is><t>b</t></is></c><c r="B3" s="2"><v>0.25</v></c></row>` +
        `</sheetData></worksheet>`,
    },
  ]);
}

describe("readXlsxSheet with formats: 'full'", () => {
  it('reads theme colors with their tint, indexed colors, number formats and borders', async () => {
    const sheet = await readXlsxSheet(excelFile(), { formats: 'full' });
    const at = (row: number, col: number) =>
      sheet.formats.find((f) => f.row === row && f.col === col)?.format;
    expect(at(1, 1)).toEqual({
      bold: true,
      color: '#4472c4',
      // accent 2, 80% lighter
      background: '#fbe5d6',
      numberFormat: '#,##0.00 "kg"',
      borderTop: '2px solid #ff0000',
      borderBottom: '1px dashed #4472c4',
      borderLeft: '1px solid #000000',
    });
    expect(at(2, 0)).toEqual({ italic: true, color: '#ff0000', numberFormat: '0.00%' });
    // a column's style on its cells, written or not
    expect(at(1, 2)).toEqual({ background: '#fbe5d6' });
    expect(at(2, 2)).toEqual({ background: '#fbe5d6' });
    expect(sheet.columnFormats).toEqual([{ col: 2, format: { background: '#fbe5d6' } }]);
  });

  it('reads only RGB colors by default, as before', async () => {
    const sheet = await readXlsxSheet(excelFile());
    expect(sheet.formats).toEqual([
      { row: 1, col: 1, format: { bold: true } },
      { row: 2, col: 0, format: { italic: true } },
      { row: 2, col: 1, format: { italic: true } },
    ]);
    expect(sheet.columnFormats).toBeUndefined();
  });
});

describe('cell number formats and borders', () => {
  it('show numbers through the cell format code and draw borders', () => {
    const grid = make({
      cellFormats: [
        {
          rowId: 1,
          colId: 'qty',
          format: { numberFormat: '#,##0.00 "kg";[Red]-#,##0.00', borderBottom: '2px solid #f00' },
        },
        { rowId: 2, colId: 'qty', format: { numberFormat: '0%' } },
      ],
    });
    const cell = (r: number) =>
      document.querySelector<HTMLElement>(`.gn-row[data-r="${r}"] .gn-cell[data-c="1"]`)!;
    expect(cell(0).textContent).toBe('1,234.50 kg');
    expect(cell(0).style.borderBottom).toBe('2px solid rgb(255, 0, 0)');
    expect(cell(1).textContent).toBe('25%');
    expect(grid.getCellFormat(1, 'qty')?.numberFormat).toBe('#,##0.00 "kg";[Red]-#,##0.00');
  });

  it('go through an Excel export and a full import unchanged', async () => {
    const grid = make({
      cellFormats: [
        {
          rowId: 1,
          colId: 'qty',
          format: { numberFormat: '0.0', borderTop: '1px solid #000000', bold: true },
        },
        { rowId: 2, colId: 'name', format: { borderLeft: '3px double #00ff00' } },
      ],
    });
    const sheet = await readXlsxSheet(grid.getExcelBytes(), { formats: 'full' });
    // the header row has the header style
    expect(sheet.formats.filter((f) => f.row > 0)).toEqual([
      {
        row: 1,
        col: 1,
        format: { bold: true, numberFormat: '0.0', borderTop: '1px solid #000000' },
      },
      { row: 2, col: 0, format: { borderLeft: '3px double #00ff00' } },
    ]);
  });

  it("import with includeCellFormats: 'full' puts them on the rows", async () => {
    const grid = make({ rowData: [] });
    await grid.importFile(new File([excelFile() as BlobPart], 'styled.xlsx'), {
      includeCellFormats: 'full',
    });
    const formats = grid.getCellFormats();
    expect(formats.find((f) => f.colId === 'qty')?.format).toMatchObject({
      numberFormat: '#,##0.00 "kg"',
      background: '#fbe5d6',
    });
  });

  it('formatWithCode leaves out colors, padding and fill', () => {
    expect(formatWithCode(-2, '#,##0_);[Red](#,##0)')).toBe('(2)');
    expect(formatWithCode(45292, 'yyyy-mm-dd')).toBe('2024-01-01');
    expect(formatWithCode('2024-01-05', 'd mmm yyyy', 'date')).toBe('5 Jan 2024');
    expect(formatWithCode('text', '0.00')).toBeNull();
  });
});
