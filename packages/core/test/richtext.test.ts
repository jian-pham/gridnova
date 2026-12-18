import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createGrid,
  editRichText,
  readXlsxSheet,
  richTextString,
  richValue,
  type Grid,
  type GridOptions,
  type RichText,
} from '../src';
import { alignRuns, parseClipboardHtml } from '../src/export/clipboardHtml';
import { buildDocx } from '../src/export/docx';
import { buildPdf } from '../src/export/pdf/pdf';
import type { PrintTable } from '../src/export/pdf/table';
import { zipParts } from './helpers/xlsxParts';
import { workbook } from './helpers/roundtrip';

interface Row {
  id: number;
  note: unknown;
  qty?: number;
}

const hosts: HTMLElement[] = [];
const grids: Grid<Row>[] = [];
afterEach(() => {
  grids.splice(0).forEach((g) => g.destroy());
  hosts.splice(0).forEach((h) => h.remove());
});

const RICH: RichText = {
  richText: [{ text: 'Hello ' }, { text: 'big', bold: true, color: '#ff0000' }, { text: ' world' }],
};

function make(options: Partial<GridOptions<Row>> = {}, rows?: Row[]): Grid<Row> {
  const host = document.createElement('div');
  document.body.appendChild(host);
  hosts.push(host);
  const grid = createGrid<Row>(host, {
    columns: [
      { field: 'note', richText: true },
      { field: 'qty', type: 'number' },
    ],
    rowData: rows ?? [
      { id: 1, note: RICH, qty: 1 },
      { id: 2, note: 'plain', qty: 2 },
      { id: 3, note: 'zeta', qty: 3 },
    ],
    getRowId: (r) => r.id,
    editable: true,
    ...options,
  });
  grids.push(grid);
  return grid;
}

const cellOf = (grid: Grid<Row>, rowId: number) =>
  grid.root.querySelector<HTMLElement>(
    `.gn-row[data-row-id="${rowId}"] .gn-cell[data-col-id="note"]`,
  );

describe('rich text values (105)', () => {
  it('draws runs as text nodes and spans styled through the CSSOM, never as HTML', () => {
    const evil: RichText = {
      richText: [
        { text: '<img src=x onerror=alert(1)>', italic: true },
        { text: 'x', color: 'red;background:url(x)', fontFamily: 'Arial"><b', fontSize: 1e9 },
      ],
    };
    const grid = make({}, [
      { id: 1, note: RICH },
      { id: 2, note: evil },
    ]);
    const cell = cellOf(grid, 1)!;
    expect(cell.textContent).toBe('Hello big world');
    const span = cell.querySelector<HTMLElement>('.gn-run')!;
    expect(span.textContent).toBe('big');
    expect(span.style.fontWeight).toBe('700');
    expect(span.style.color).toBe('rgb(255, 0, 0)');
    expect(span.getAttribute('style')).not.toBeNull(); // set through element.style only
    const bad = cellOf(grid, 2)!;
    expect(bad.querySelector('img')).toBeNull();
    expect(bad.textContent).toBe('<img src=x onerror=alert(1)>x');
    // the second run's look was not a valid one: it is plain text
    expect(bad.querySelectorAll('.gn-run')).toHaveLength(1);
  });

  it('sorts, filters, finds and copies by its text; formulas read the text', () => {
    const grid = make({
      columns: [
        { field: 'note', richText: true },
        { field: 'qty', type: 'number' },
        { field: 'len', formula: 'LEN(note)' } as never,
      ],
    });
    grid.setSortModel([{ colId: 'note', dir: 'asc' }]);
    expect(grid.getDisplayedRows().map((n) => n.id)).toEqual([1, 2, 3]);
    grid.setSortModel([{ colId: 'note', dir: 'desc' }]);
    expect(grid.getDisplayedRows().map((n) => n.id)).toEqual([3, 2, 1]);
    grid.setFilterModel({ note: { op: 'contains', value: 'big w' } });
    expect(grid.getDisplayedRows().map((n) => n.id)).toEqual([1]);
    grid.setFilterModel({});
    grid.setSortModel([]);
    expect(grid.getValue(1, 'len')).toBe(15);
    grid.setSelectedRange({ startRow: 0, endRow: 0, startCol: 0, endCol: 0 });
    expect(grid.getSelectionText()).toBe('Hello big world');
    expect(grid.getCsv()).toContain('Hello big world');
  });

  it('keeps the runs through an edit of its text', () => {
    expect(editRichText(RICH, 'Hello big world')).toBe(RICH);
    // typed inside the bold word: bold; typed after a plain space: plain
    expect(editRichText(RICH, 'Hello bigger world')).toEqual({
      richText: [
        { text: 'Hello ' },
        { text: 'bigger', bold: true, color: '#ff0000' },
        { text: ' world' },
      ],
    });
    expect(editRichText(RICH, 'Hello big new world')).toEqual({
      richText: [
        { text: 'Hello ' },
        { text: 'big', bold: true, color: '#ff0000' },
        { text: ' new world' },
      ],
    });
    // the bold word deleted: no look left, a string again
    expect(editRichText(RICH, 'Hello  world')).toBe('Hello  world');
    // all of it typed over: the first character's look
    expect(editRichText({ richText: [{ text: 'ab', italic: true }, { text: 'c' }] }, 'x')).toEqual({
      richText: [{ text: 'x', italic: true }],
    });
    // a surrogate pair is never cut
    const emoji = editRichText({ richText: [{ text: '😀', bold: true }, { text: 'a' }] }, '😁a');
    expect(richTextString(emoji as RichText)).toBe('😁a');
  });

  it('edits a rich cell as its text and writes the runs back, one undo step', () => {
    const grid = make();
    grid.startEditing(0, 0);
    const input = grid.root.querySelector<HTMLInputElement>('.gn-editor')!;
    expect(input.value).toBe('Hello big world');
    input.value = 'Hello bigger world';
    grid.stopEditing();
    expect(grid.getValue(1, 'note')).toEqual({
      richText: [
        { text: 'Hello ' },
        { text: 'bigger', bold: true, color: '#ff0000' },
        { text: ' world' },
      ],
    });
    grid.undo();
    expect(grid.getValue(1, 'note')).toBe(RICH);
    // an unchanged text changes nothing
    const changed = vi.fn();
    grid.on('cellValueChanged', changed);
    grid.startEditing(0, 0);
    grid.stopEditing();
    expect(changed).not.toHaveBeenCalled();
  });

  it('keeps the runs in full-row editing too', () => {
    const grid = make({ editType: 'row' });
    grid.startEditing(0, 0);
    const input = grid.root.querySelector<HTMLInputElement>(
      '.gn-cell[data-col-id="note"] .gn-editor',
    )!;
    expect(input.value).toBe('Hello big world');
    input.value = 'Hello big world!';
    grid.stopEditing();
    expect(grid.getValue(1, 'note')).toEqual({
      richText: [
        { text: 'Hello ' },
        { text: 'big', bold: true, color: '#ff0000' },
        { text: ' world!' },
      ],
    });
  });

  it('richValue gives plain text when no run has a look', () => {
    expect(richValue([{ text: 'a' }, { text: 'b' }])).toBe('ab');
    expect(richValue([{ text: 'a', bold: true }, { text: '' }])).toEqual({
      richText: [{ text: 'a', bold: true }],
    });
  });
});

describe('rich text in print, PDF and Word (105)', () => {
  it('prints runs as spans with classes, no inline style', () => {
    const grid = make();
    const html = grid.getPrintHtml();
    expect(html).toContain('Hello <span class="r-0">big</span> world');
    expect(html).toContain('span.r-0 { font-weight: 700; color: #ff0000 }');
    expect(html).not.toMatch(/style="/);
  });

  const table: PrintTable = {
    columns: [{ width: 300, align: 'left' }],
    header: [[{ text: 'h' }]],
    rows: [
      {
        kind: 'data',
        cells: [
          {
            text: 'ab cd',
            runs: [
              { text: 'ab ', bold: true },
              { text: 'cd', strike: true, color: '#0000ff', italic: true },
            ],
          },
        ],
      },
    ],
  };

  it('draws each run in its own font and color in the PDF', () => {
    const pdf = new TextDecoder('latin1').decode(buildPdf(table, { compress: false }));
    expect(pdf).toMatch(/\/F2 9 Tf [\d.]+ [\d.]+ Td \(ab \) Tj/);
    expect(pdf).toMatch(/q 0 0 1 rg 0 0 1 RG BT \/F1 9 Tf 1 0 0.21 1 [\d.]+ [\d.]+ Tm \(cd\) Tj/);
    // the strike line
    expect(pdf).toMatch(/\(cd\) Tj ET\n0\.54 w [\d.]+ [\d.]+ m [\d.]+ [\d.]+ l S\nQ/);
  });

  it('cuts runs that do not fit with an ellipsis', () => {
    // a narrow column beside a wide one: about 30 points for the text
    const narrow: PrintTable = {
      columns: [
        { width: 25, align: 'left' },
        { width: 400, align: 'left' },
      ],
      header: [[{ text: '' }, { text: '' }]],
      rows: [{ kind: 'data', cells: [table.rows[0].cells[0], { text: '' }] }],
    };
    const pdf = new TextDecoder('latin1').decode(buildPdf(narrow, { compress: false }));
    expect(pdf).not.toContain('(cd) Tj');
    expect(pdf).toMatch(/\.\.\.\) Tj|\\205\) Tj/);
  });

  it('writes Word runs with their own properties', async () => {
    const doc = await wordDocument(buildDocx(table));
    expect(doc).toContain(
      '<w:r><w:rPr><w:b/><w:bCs/></w:rPr><w:t xml:space="preserve">ab </w:t></w:r>',
    );
    expect(doc).toContain(
      '<w:r><w:rPr><w:i/><w:iCs/><w:strike/><w:color w:val="0000FF"/></w:rPr><w:t xml:space="preserve">cd</w:t></w:r>',
    );
  });
});

describe('rich text in Excel files (105)', () => {
  it('writes inline runs over the cell format and reads them back', async () => {
    const grid = make({ cellFormats: [{ rowId: 1, colId: 'note', format: { fontSize: 14 } }] });
    const sheet = zipParts(grid.getExcelBytes()).get('xl/worksheets/sheet1.xml')!;
    expect(sheet).toContain(
      '<is><r><rPr><sz val="14"/><rFont val="Calibri"/></rPr><t xml:space="preserve">Hello </t></r><r><rPr><b/><sz val="14"/><color rgb="FFFF0000"/><rFont val="Calibri"/></rPr><t xml:space="preserve">big</t></r><r><rPr><sz val="14"/><rFont val="Calibri"/></rPr><t xml:space="preserve"> world</t></r></is>',
    );
    const read = await readXlsxSheet(grid.getExcelBytes(), { richText: true });
    expect(read.cells[1][0]).toBe('Hello big world');
    expect(read.richText).toEqual([
      {
        row: 1,
        col: 0,
        runs: [
          { text: 'Hello ' },
          // the size is the cell's (its format), not the run's own
          { text: 'big', bold: true, color: '#ff0000' },
          { text: ' world' },
        ],
      },
    ]);
    expect((await readXlsxSheet(grid.getExcelBytes())).richText).toBeUndefined();
  });

  it("reads shared strings with runs, theme colors and the cell's font left out", async () => {
    const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const sst =
      `<sst xmlns="${NS}"><si><r><rPr><sz val="11"/><color theme="1"/><rFont val="Calibri"/></rPr><t xml:space="preserve">Net </t></r>` +
      `<r><rPr><i/><strike/><u/><sz val="11"/><color rgb="FF00B050"/><rFont val="Calibri"/></rPr><t>gain</t></r>` +
      `<rPh><t>ignored</t></rPh></si><si><t>plain</t></si></sst>`;
    const bytes = workbook(
      `<sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row></sheetData>`,
      `<fonts count="1"><font><sz val="11"/><color theme="1"/><name val="Calibri"/></font></fonts>`,
    );
    const { zip } = await import('../src/export/zip');
    const parts = [...zipParts(bytes)].map(([name, data]) => ({ name, data }));
    parts.push({ name: 'xl/sharedStrings.xml', data: sst });
    const read = await readXlsxSheet(zip(parts), { richText: true });
    expect(read.cells[0]).toEqual(['Net gain', 'plain']);
    expect(read.richText).toEqual([
      {
        row: 0,
        col: 0,
        runs: [
          { text: 'Net ' },
          { text: 'gain', italic: true, underline: true, strike: true, color: '#00b050' },
        ],
      },
    ]);
  });

  it("imports runs into richText columns with xlsx: 'full', text elsewhere", async () => {
    const bytes = make().getExcelBytes();
    const into = make({}, []);
    await into.importFile(new File([bytes as BlobPart], 'a.xlsx'), { xlsx: 'full' });
    expect(into.getRowData()[0].note).toEqual(RICH);
    const plain = make({ columns: [{ field: 'note' }, { field: 'qty', type: 'number' }] }, []);
    await plain.importFile(new File([bytes as BlobPart], 'a.xlsx'), { xlsx: 'full' });
    expect(plain.getRowData()[0].note).toBe('Hello big world');
    const off = make({}, []);
    await off.importFile(new File([bytes as BlobPart], 'a.xlsx'));
    expect(off.getRowData()[0].note).toBe('Hello big world');
  });
});

describe('rich text on the clipboard (105)', () => {
  it('copies runs as spans and pastes them back into a richText column', () => {
    const grid = make();
    grid.setSelectedRange({ startRow: 0, endRow: 0, startCol: 0, endCol: 0 });
    const html = grid.getSelectionHtml();
    expect(html).toContain('Hello <span style="font-weight:700;color:#ff0000">big</span> world');
    const text = grid.getSelectionText();
    const other = make({ pasteFormats: true });
    other.setSelectedRange({ startRow: 1, endRow: 1, startCol: 0, endCol: 0 });
    other.pasteText(text, html);
    expect(other.getValue(2, 'note')).toEqual(RICH);
    // without pasteFormats, or into a column without richText: the text
    const off = make();
    off.setSelectedRange({ startRow: 1, endRow: 1, startCol: 0, endCol: 0 });
    off.pasteText(text, html);
    expect(off.getValue(2, 'note')).toBe('Hello big world');
    const plainCol = make({
      pasteFormats: true,
      columns: [{ field: 'note' }, { field: 'qty', type: 'number' }],
    });
    plainCol.setSelectedRange({ startRow: 1, endRow: 1, startCol: 0, endCol: 0 });
    plainCol.pasteText(text, html);
    expect(plainCol.getValue(2, 'note')).toBe('Hello big world');
  });

  it("reads Excel's font classes and tags inside a cell, the cell's own look left out", () => {
    const html =
      '<html><head><style>td{font-size:11.0pt;font-family:Calibri,sans-serif;color:black}' +
      '.xl65{color:red}.font5{color:#00B050;font-size:11.0pt;font-weight:700;font-family:Calibri}</style></head>' +
      '<body><table><tr><td class=xl65>Net\r\n  <font class="font5">gain</font></td>' +
      '<td><u>a</u><s>b</s> <i><b>whole</b></i></td><td><b>all</b></td></tr></table></body></html>';
    const read = parseClipboardHtml(html)!;
    expect(read.formats[0][0]).toEqual({ color: '#ff0000' });
    expect(alignRuns('Net gain', read.runs[0][0]!)).toEqual([
      { text: 'Net ' },
      { text: 'gain', bold: true, color: '#00b050' },
    ]);
    expect(alignRuns('ab whole', read.runs[0][1]!)).toEqual([
      { text: 'a', underline: true },
      { text: 'b', strike: true },
      { text: ' ' },
      { text: 'whole', bold: true, italic: true },
    ]);
    // one look over the whole text is the cell's format, not runs
    expect(read.runs[0][2]).toBeNull();
    expect(read.formats[0][2]).toEqual({ bold: true });
    // other text: no runs
    expect(alignRuns('Net loss', read.runs[0][0]!)).toBeNull();
  });

  it('beforePaste gets the runs and can drop them', () => {
    const grid = make({ pasteFormats: true });
    grid.on('beforePaste', (e) => {
      expect(e.richText?.[0][0]).toEqual([{ text: 'a', bold: true }, { text: 'b' }]);
      e.richText = null;
    });
    grid.setSelectedRange({ startRow: 1, endRow: 1, startCol: 0, endCol: 0 });
    grid.pasteText('ab', '<table><tr><td><b>a</b>b</td></tr></table>');
    expect(grid.getValue(2, 'note')).toBe('ab');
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
