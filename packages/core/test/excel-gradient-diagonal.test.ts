import { afterEach, describe, expect, it } from 'vitest';
import { readXlsxSheet } from '../src';
import { cellImages, diagonalCss, gradientCss, parseGradient } from '../src/export/cellLook';
import { buildDocx } from '../src/export/docx';
import { buildPdf } from '../src/export/pdf/pdf';
import type { PrintTable } from '../src/export/pdf/table';
import { cleanup, file, make, source, workbook } from './helpers/roundtrip';
import { packageProblems, zipParts } from './helpers/xlsxParts';

afterEach(cleanup);

const styles =
  `<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>` +
  `<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>` +
  `<fill><gradientFill degree="90"><stop position="0"><color rgb="FFFF0000"/></stop>` +
  `<stop position="1"><color theme="1"/></stop></gradientFill></fill>` +
  `<fill><gradientFill type="path" left="0.5" right="0.5" top="0.5" bottom="0.5"><stop position="0"><color rgb="FF00FF00"/></stop>` +
  `<stop position="1"><color rgb="FF0000FF"/></stop></gradientFill></fill></fills>` +
  `<borders count="3"><border/><border diagonalUp="1" diagonalDown="1"><left/><right/><top/><bottom/>` +
  `<diagonal style="medium"><color rgb="FFFF0000"/></diagonal></border>` +
  `<border diagonalDown="1"><left/><right/><top/><bottom/><diagonal style="thin"/></border></borders>` +
  `<cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>` +
  `<xf numFmtId="0" fontId="0" fillId="2" borderId="1"/><xf numFmtId="0" fontId="0" fillId="3" borderId="2"/>` +
  `<xf numFmtId="0" fontId="0" fillId="2" borderId="0"/></cellXfs>`;
const sheet =
  `<sheetData><row r="1"><c r="A1" s="1"><v>1</v></c><c r="B1" s="2"><v>2</v></c>` +
  `<c r="C1" s="3"><v>3</v></c></row></sheetData>`;

describe('gradient fills and diagonal borders (89)', () => {
  it('reads gradients and diagonals with formats: full only', async () => {
    const bytes = workbook(sheet, styles);
    const full = (await readXlsxSheet(bytes, { formats: 'full' })).formats;
    expect(full).toEqual([
      {
        row: 0,
        col: 0,
        // a stop of a theme color the file has no theme for: the first stop only
        format: {
          background: '#ff0000',
          borderDiagonalUp: '2px solid #ff0000',
          borderDiagonalDown: '2px solid #ff0000',
        },
      },
      {
        row: 0,
        col: 1,
        format: {
          background: '#00ff00',
          gradient: 'radial-gradient(circle at 50% 50%, #00ff00 0%, #0000ff 100%)',
          borderDiagonalDown: '1px solid #000000',
        },
      },
      { row: 0, col: 2, format: { background: '#ff0000' } },
    ]);
    expect((await readXlsxSheet(bytes)).formats).toEqual([]);
  });

  it('reads a linear gradient as CSS, its angle turned from Excel to CSS', async () => {
    const bytes = workbook(
      sheet,
      styles
        .replace('<color theme="1"/>', '<color rgb="FF0000FF"/>')
        .replace('degree="90"', 'degree="45"'),
    );
    const [a] = (await readXlsxSheet(bytes, { formats: 'full' })).formats;
    expect(a.format.gradient).toBe('linear-gradient(135deg, #ff0000 0%, #0000ff 100%)');
  });

  it('round-trips gradients and diagonals through the Excel export', async () => {
    const grid = make({ rowData: source() });
    const format = {
      background: '#ff0000',
      gradient: 'linear-gradient(180deg, #ff0000 0%, #ffffff 50%, #0000ff 100%)',
      borderDiagonalDown: '2px dashed #00ff00',
      borderBottom: '1px solid #000000',
    };
    const path = {
      background: '#00ff00',
      gradient: 'radial-gradient(circle at 0% 0%, #00ff00 0%, #0000ff 100%)',
      borderDiagonalUp: '1px solid #ff0000',
    };
    grid.setCellFormat([{ rowId: 1, colId: 'qty' }], format);
    grid.setCellFormat([{ rowId: 2, colId: 'qty' }], path);
    const bytes = grid.getExcelBytes();
    const parts = zipParts(bytes);
    expect(packageProblems(parts)).toEqual([]);
    const xml = parts.get('xl/styles.xml')!;
    expect(xml).toContain(
      '<fill><gradientFill degree="90"><stop position="0"><color rgb="FFFF0000"/></stop>' +
        '<stop position="0.5"><color rgb="FFFFFFFF"/></stop><stop position="1"><color rgb="FF0000FF"/></stop></gradientFill></fill>',
    );
    expect(xml).toContain('<gradientFill type="path" left="0" right="0" top="0" bottom="0">');
    expect(xml).toContain(
      '<border diagonalDown="1"><left/><right/><top/><bottom style="thin"><color rgb="FF000000"/></bottom>' +
        '<diagonal style="mediumDashed"><color rgb="FF00FF00"/></diagonal></border>',
    );
    expect(xml).toContain('<border diagonalUp="1">');
    const back = make();
    await back.importFile(file(bytes), { includeCellFormats: 'full' });
    const [r1, r2] = back.getRowData();
    expect(back.getCellFormat(String(r1.id), 'qty')).toEqual(format);
    expect(back.getCellFormat(String(r2.id), 'qty')).toEqual(path);
  });

  it('draws gradients and diagonals in the grid, and only as parsed', () => {
    // diagonals are gradients with calc() stops, which jsdom's CSS parser refuses: checked
    // as the images the cell gets
    expect(
      cellImages({
        borderDiagonalDown: '1px solid #ff0000',
        gradient: 'linear-gradient(#f00, #00f)',
      }),
    ).toBe(
      'linear-gradient(to top right, transparent calc(50% - 0.5px), #ff0000 calc(50% - 0.5px), ' +
        '#ff0000 calc(50% + 0.5px), transparent calc(50% + 0.5px)), ' +
        'linear-gradient(180deg, #ff0000 0%, #0000ff 100%)',
    );
    const grid = make({ rowData: source() });
    grid.setCellFormat([{ rowId: 1, colId: 'qty' }], {
      gradient: 'linear-gradient(90deg, #ff0000, rgb(0, 0, 255))',
    });
    grid.setCellFormat([{ rowId: 2, colId: 'qty' }], {
      gradient: 'url(https://example.com/x.png)',
    });
    const cell = (id: number) =>
      document.querySelector<HTMLElement>(`[row-id="${id}"] [col-id="qty"]`) ??
      [...document.querySelectorAll<HTMLElement>('.gn-cell-formatted')][id - 1];
    const one = cell(1)!;
    expect(one.style.backgroundImage).toContain('linear-gradient(90deg, #ff0000 0%, #0000ff 100%)');
    expect(cell(2)?.style.backgroundImage ?? '').toBe('');
  });

  it('parses CSS gradients Excel can hold, and nothing else', () => {
    expect(parseGradient('linear-gradient(to bottom, #f00, #00f 80%)')).toEqual({
      type: 'linear',
      degree: 90,
      stops: [
        { color: '#ff0000', position: 0 },
        { color: '#0000ff', position: 0.8 },
      ],
    });
    expect(
      parseGradient('linear-gradient(#f00, #0f0, #00f)')?.stops.map((s) => s.position),
    ).toEqual([0, 0.5, 1]);
    expect(parseGradient('linear-gradient(red, blue)')).toBeNull();
    expect(parseGradient('linear-gradient(#f00)')).toBeNull();
    expect(parseGradient('repeating-linear-gradient(#f00, #00f)')).toBeNull();
    expect(parseGradient('url(x.png)')).toBeNull();
    const css = 'radial-gradient(circle at 25% 75%, #00ff00 0%, #0000ff 100%)';
    expect(gradientCss(parseGradient(css)!)).toBe(css);
    expect(diagonalCss('none', 'up')).toBeNull();
  });

  it('prints gradients and diagonals, and draws diagonals in the PDF and Word', async () => {
    const grid = make({ rowData: source() });
    grid.setCellFormat([{ rowId: 1, colId: 'qty' }], {
      background: '#ff0000',
      gradient: 'linear-gradient(90deg, #ff0000 0%, #0000ff 100%)',
      borderDiagonalUp: '1px solid #00ff00',
    });
    const html = grid.getPrintHtml({ includeCellFormats: true });
    expect(html).toContain(
      'background-color: #ff0000; background-image: linear-gradient(to bottom right',
    );
    expect(html).toContain('linear-gradient(90deg, #ff0000 0%, #0000ff 100%)');

    const table: PrintTable = {
      columns: [{ width: 100, align: 'left' }],
      header: [[{ text: 'h' }]],
      rows: [
        {
          kind: 'data',
          cells: [
            {
              text: 'x',
              format: {
                borderDiagonalDown: '1px solid #ff0000',
                borderDiagonalUp: '2px solid #0000ff',
              },
            },
          ],
        },
      ],
    };
    const pdf = new TextDecoder('latin1').decode(buildPdf(table));
    // the cell box: x 34, width 527.28; from its top left down, and from its bottom left up
    expect(pdf).toMatch(/q 1 0 0 RG 0\.75 w 34 (\d+\.?\d*) m 561\.28 (\d+\.?\d*) l S Q/);
    expect(pdf).toMatch(/q 0 0 1 RG 1\.5 w 34 \d+\.?\d* m 561\.28 \d+\.?\d* l S Q/);
    const doc = await wordDocument(buildDocx(table));
    expect(doc).toContain(
      '<w:tl2br w:val="single" w:sz="6" w:space="0" w:color="FF0000"/><w:tr2bl w:val="single" w:sz="12" w:space="0" w:color="0000FF"/></w:tcBorders>',
    );
  });
});

/** The document part of a stored or deflated .docx. */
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
