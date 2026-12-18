import { afterEach, describe, expect, it } from 'vitest';
import { readXlsxSheet } from '../src';
import { buildDocx } from '../src/export/docx';
import { buildPdf } from '../src/export/pdf/pdf';
import type { PrintTable } from '../src/export/pdf/table';
import { cleanup, file, make, source, workbook } from './helpers/roundtrip';

afterEach(cleanup);

describe('fonts and pattern fills (71)', () => {
  const styles =
    `<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font>` +
    `<font><sz val="14"/><name val="Arial"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>` +
    `<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>` +
    `<fill><patternFill patternType="lightGrid"><fgColor rgb="FF00FF00"/><bgColor rgb="FFFFFFFF"/></patternFill></fill></fills>` +
    `<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>` +
    `<xf numFmtId="0" fontId="1" fillId="2" borderId="0"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0"/></cellXfs>`;
  const sheet = `<sheetData><row r="1"><c r="A1" s="1"><v>1</v></c><c r="B1" s="2"><v>2</v></c></row></sheetData>`;

  it('reads font names and sizes and pattern fills with formats: full only', async () => {
    const bytes = workbook(sheet, styles);
    expect((await readXlsxSheet(bytes, { formats: 'full' })).formats).toEqual([
      { row: 0, col: 0, format: { fontFamily: 'Arial', fontSize: 14, background: '#00ff00' } },
      { row: 0, col: 1, format: { bold: true } },
    ]);
    expect((await readXlsxSheet(bytes)).formats).toEqual([
      { row: 0, col: 1, format: { bold: true } },
    ]);
  });

  it('round-trips fonts, number formats and borders through the Excel export', async () => {
    const grid = make({ rowData: source() });
    const format = {
      fontFamily: 'Arial',
      fontSize: 14,
      background: '#00ff00',
      numberFormat: '0.00',
      borderBottom: '2px solid #ff0000',
    };
    grid.setCellFormat([{ rowId: 1, colId: 'qty' }], format);
    const back = make();
    await back.importFile(file(grid.getExcelBytes()), { includeCellFormats: 'full' });
    expect(back.getCellFormat(String(back.getRowData()[0].id), 'qty')).toEqual(format);
  });

  it('draws formats in print only when asked', () => {
    const grid = make({ rowData: source() });
    grid.setCellFormat([{ rowId: 1, colId: 'qty' }], {
      bold: true,
      color: '#ff0000',
      fontFamily: 'Arial',
      fontSize: 12,
      numberFormat: '0.00',
      borderTop: '1px dashed #00f',
      align: 'center',
    });
    grid.setCellFormat([{ rowId: 2, colId: 'qty' }], { color: 'red;}body{x:1' });
    expect(grid.getPrintHtml()).not.toContain('f-0');
    const html = grid.getPrintHtml({ includeCellFormats: true });
    expect(html).toContain(
      "td.f-0 { font-weight: 700; color: #ff0000; text-align: center; font-family: 'Arial', sans-serif; font-size: 12pt; border-top: 1px dashed #0000ff }",
    );
    expect(html).toMatch(/class="a-right f-0">3\.00</);
    expect(html).not.toContain('body{x');
  });

  const table = (format: PrintTable['rows'][number]['cells'][number]['format']): PrintTable => ({
    columns: [{ width: 100, align: 'left' }],
    header: [[{ text: 'h' }]],
    rows: [{ kind: 'data', cells: [{ text: 'x', format }] }],
  });

  it('draws fills, colors, borders and sizes in the PDF', () => {
    const pdf = new TextDecoder('latin1').decode(
      buildPdf(
        table({
          background: '#00ff00',
          color: '#ff0000',
          italic: true,
          underline: true,
          fontSize: 12,
          borderLeft: '2px dotted #0000ff',
        }),
      ),
    );
    expect(pdf).toContain('q 0 1 0 rg');
    expect(pdf).toContain('q 1 0 0 rg 1 0 0 RG');
    expect(pdf).toContain('/F1 12 Tf 1 0 0.21 1');
    expect(pdf).toContain('q 0 0 1 RG 1.5 w [1 1] 0 d');
    const plain = new TextDecoder('latin1').decode(buildPdf(table(undefined)));
    expect(plain).not.toContain(' rg');
  });

  it('writes fonts and borders into Word cells', async () => {
    const bytes = buildDocx(
      table({ fontFamily: 'Arial', fontSize: 12, borderBottom: '1px solid #ff0000' }),
    );
    const doc = await wordDocument(bytes);
    expect(doc).toContain(
      '<w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="Arial" w:cs="Arial"/>',
    );
    expect(doc).toContain('<w:sz w:val="24"/>');
    expect(doc).toContain(
      '<w:tcBorders><w:bottom w:val="single" w:sz="6" w:space="0" w:color="FF0000"/></w:tcBorders>',
    );
  });
});

/** The document part of a .docx. */
async function wordDocument(bytes: Uint8Array): Promise<string> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = 0;
  while (v.getUint32(p, true) === 0x04034b50) {
    const method = v.getUint16(p + 8, true);
    const packed = v.getUint32(p + 18, true);
    const nameLen = v.getUint16(p + 26, true);
    const extra = v.getUint16(p + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 30, p + 30 + nameLen));
    const start = p + 30 + nameLen + extra;
    const data = bytes.slice(start, start + packed);
    if (name === 'word/document.xml') {
      if (method === 0) return new TextDecoder().decode(data);
      const ds = new DecompressionStream('deflate-raw');
      const w = ds.writable.getWriter();
      void w.write(data as BufferSource);
      void w.close();
      return new TextDecoder().decode(await new Response(ds.readable).arrayBuffer());
    }
    p = start + packed;
  }
  throw new Error('no document part');
}
