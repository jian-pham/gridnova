import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createGrid,
  parseClipboardHtml,
  parseDelimited,
  type CellFormat,
  type Grid,
  type GridOptions,
} from '../src';
import { matchesText } from '../src/export/clipboardHtml';

const fixture = (name: string) =>
  readFileSync(resolve(__dirname, 'fixtures/clipboard', `${name}.html`), 'utf8');

/** A blob's text (jsdom's Blob has no `text()`). */
const blobText = (b: Blob) =>
  new Promise<string>((done) => {
    const r = new FileReader();
    r.onload = () => done(String(r.result));
    r.readAsText(b);
  });

/** The text each app puts beside its HTML for the same four rows. */
const TEXT: Record<string, string> = {
  excel: 'Name\tAmount\tDate\r\nAnn\t1,234.50\t3/5/2024\r\nMerged\t\t12.5%\r\nBordered\t\tBig\r\n',
  libreoffice: 'Name\tAmount\tDate\nAnn\t1,234.50\t03/05/2024\nMerged\t\t12.5%\nBordered\t\tBig\n',
  'google-sheets':
    'Name\tAmount\tDate\r\nAnn\t1,234.50\t3/5/2024\r\nMerged\t\t12.5%\r\nBordered\t\tBig',
};

/** What each app's HTML says about the cells, as cell formats. */
const EXPECTED: Record<string, (CellFormat | null)[][]> = {
  excel: [
    [{ bold: true }, { bold: true }, { bold: true }],
    [null, { numberFormat: '#,##0.00' }, { numberFormat: 'm/d/yyyy' }],
    [
      { color: '#ff0000', background: '#ffff00', align: 'center' },
      { color: '#ff0000', background: '#ffff00', align: 'center' },
      { numberFormat: '0.0%' },
    ],
    [
      { borderTop: '1px solid #000000', borderBottom: '3px solid #000000' },
      null,
      { italic: true, underline: true, fontFamily: 'Times New Roman', fontSize: 14 },
    ],
  ],
  libreoffice: [
    [{ bold: true }, { bold: true }, { bold: true }],
    [null, { numberFormat: '#,##0.00' }, { numberFormat: 'MM/DD/YYYY' }],
    [
      { color: '#ff0000', background: '#ffff00', align: 'center' },
      { color: '#ff0000', background: '#ffff00', align: 'center' },
      { numberFormat: '0.0%' },
    ],
    [
      { borderTop: '1px solid #000000', borderBottom: '3px double #000000' },
      null,
      { italic: true, underline: true, fontFamily: 'DejaVu Serif' },
    ],
  ],
  'google-sheets': [
    [{ bold: true }, { bold: true }, { bold: true }],
    [null, { numberFormat: '#,##0.00' }, { numberFormat: 'M/d/yyyy' }],
    [
      { color: '#ff0000', background: '#ffff00', align: 'center' },
      { color: '#ff0000', background: '#ffff00', align: 'center' },
      { numberFormat: '0.0%' },
    ],
    [
      { borderTop: '1px solid #000000', borderBottom: '3px double #000000' },
      null,
      { italic: true, underline: true, fontFamily: 'Georgia', fontSize: 14 },
    ],
  ],
};

describe('clipboard HTML from spreadsheet apps', () => {
  for (const app of ['excel', 'libreoffice', 'google-sheets']) {
    it(`reads the formats of ${app}`, () => {
      const read = parseClipboardHtml(fixture(app))!;
      expect(read.formats).toEqual(EXPECTED[app]);
      expect(read.merges).toEqual([{ row: 2, col: 0, rowSpan: 1, colSpan: 2 }]);
      expect(matchesText(read, parseDelimited(TEXT[app]))).toBe(true);
      // the app's normal font (Calibri 11, Liberation Sans, Arial 10) is not a format
      expect(JSON.stringify(read.formats)).not.toMatch(/Calibri|Liberation|Arial/);
    });
  }

  it('does not match other text', () => {
    const read = parseClipboardHtml(fixture('excel'))!;
    expect(matchesText(read, parseDelimited('Name\tAmount\tDate\nBob\t1\t2'))).toBe(false);
    expect(matchesText(read, parseDelimited('Name\tAmount\tDate'))).toBe(false);
    expect(parseClipboardHtml('<p>no table</p>')).toBeNull();
    expect(parseClipboardHtml('')).toBeNull();
  });

  it('reads nothing that runs, loads or styles outside its list', () => {
    const ran = vi.fn();
    (globalThis as { ranFromPaste?: () => void }).ranFromPaste = ran;
    const html =
      '<style>td.x{color:red;behavior:url(evil.htc);background:url(javascript:ranFromPaste())}</style>' +
      '<script>ranFromPaste()</script><table><tr>' +
      '<td class="x" style="color:expression(ranFromPaste());position:fixed;font-family:x}y;' +
      'background-image:url(http://example.com/a.png)" onclick="ranFromPaste()">' +
      '<img src="x" onerror="ranFromPaste()">a<script>ranFromPaste()</script></td>' +
      '<td style="font-family:\'Comic Sans MS\', cursive;font-size:16px;border:2px dashed rgb(1, 2, 3)">b</td>' +
      '</tr></table>';
    const read = parseClipboardHtml(html)!;
    expect(ran).not.toHaveBeenCalled();
    expect(read.texts).toEqual([['a', 'b']]);
    expect(read.formats).toEqual([
      [
        { color: '#ff0000' },
        {
          fontFamily: 'Comic Sans MS',
          fontSize: 12,
          borderTop: '2px dashed rgb(1, 2, 3)',
          borderRight: '2px dashed rgb(1, 2, 3)',
          borderBottom: '2px dashed rgb(1, 2, 3)',
          borderLeft: '2px dashed rgb(1, 2, 3)',
        },
      ],
    ]);
    delete (globalThis as { ranFromPaste?: () => void }).ranFromPaste;
  });
});

interface Row {
  id: number;
  name: string;
  amount: number;
  when: string;
}

let host: HTMLElement;
let grid: Grid<Row>;
let other: Grid<Row> | undefined;

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [
      { field: 'name' },
      { field: 'amount', type: 'number', numberFormat: { minimumFractionDigits: 2 } },
      { field: 'when' },
    ],
    rowData: [1, 2, 3, 4, 5].map((id) => ({ id, name: `n${id}`, amount: id, when: '' })),
    getRowId: (r) => r.id,
    editable: true,
    ...options,
  });
}

afterEach(() => {
  grid?.destroy();
  other?.destroy();
  other = undefined;
  host?.remove();
});

const at = (r: number) => grid.setSelectedRange({ startRow: r, endRow: r, startCol: 0, endCol: 0 });

describe('paste with formats', () => {
  it('pastes values only unless pasteFormats or userFormatting is on', () => {
    grid = make();
    at(0);
    grid.pasteText(TEXT.excel, fixture('excel'));
    expect(grid.getValue(2, 'amount')).toBe(1234.5);
    expect(grid.getCellFormats()).toEqual([]);
  });

  it('takes the formats of an Excel paste, values and formats as one undo step', () => {
    grid = make({ pasteFormats: true });
    const before = vi.fn();
    grid.on('beforePaste', before);
    const changed = vi.fn();
    grid.on('cellFormatChanged', changed);
    at(0);
    grid.pasteText(TEXT.excel, fixture('excel'));
    expect(before.mock.calls[0][0].formats).toEqual(EXPECTED.excel);
    expect(grid.getValue(1, 'name')).toBe('Name');
    expect(grid.getCellFormat(1, 'name')).toEqual({ bold: true });
    expect(grid.getCellFormat(2, 'amount')).toEqual({ numberFormat: '#,##0.00' });
    expect(grid.getCellFormat(3, 'name')).toEqual({
      color: '#ff0000',
      background: '#ffff00',
      align: 'center',
    });
    expect(grid.getCellFormat(4, 'when')?.fontFamily).toBe('Times New Roman');
    expect(changed.mock.calls[0][0].source).toBe('paste');
    grid.undo();
    expect(grid.getValue(1, 'name')).toBe('n1');
    expect(grid.getCellFormats()).toEqual([]);
    grid.redo();
    expect(grid.getCellFormat(1, 'name')).toEqual({ bold: true });
    expect(grid.getValue(1, 'name')).toBe('Name');
  });

  it('follows userFormatting, and pasteFormats: false turns it off', () => {
    grid = make({ userFormatting: true });
    at(0);
    grid.pasteText(TEXT['google-sheets'], fixture('google-sheets'));
    expect(grid.getCellFormat(1, 'name')).toEqual({ bold: true });
    grid.destroy();
    host.remove();
    grid = make({ userFormatting: true, pasteFormats: false });
    at(0);
    grid.pasteText(TEXT['google-sheets'], fixture('google-sheets'));
    expect(grid.getCellFormats()).toEqual([]);
  });

  it('replaces the formats of the cells pasted into, and beforePaste can drop them', () => {
    grid = make({
      pasteFormats: true,
      cellFormats: [{ rowId: 2, colId: 'name', format: { italic: true } }],
    });
    at(0);
    grid.pasteText(TEXT.libreoffice, fixture('libreoffice'));
    // Ann had no format in Calc: the italic is gone, as a paste from Excel clears it
    expect(grid.getCellFormat(2, 'name')).toBeNull();
    grid.undo();
    expect(grid.getCellFormat(2, 'name')).toEqual({ italic: true });
    const off = grid.on('beforePaste', (e) => {
      e.formats = null;
    });
    grid.pasteText(TEXT.libreoffice, fixture('libreoffice'));
    expect(grid.getCellFormat(2, 'name')).toEqual({ italic: true });
    expect(grid.getValue(1, 'name')).toBe('Name');
    off();
  });

  it('pastes values only when the HTML holds other text', () => {
    grid = make({ pasteFormats: true });
    const before = vi.fn();
    grid.on('beforePaste', before);
    at(0);
    grid.pasteText('x\ny', fixture('excel'));
    expect(before.mock.calls[0][0].formats).toBeNull();
    expect(grid.getValue(1, 'name')).toBe('x');
    expect(grid.getCellFormats()).toEqual([]);
  });

  it('fills a range with one cell and its format', () => {
    grid = make({ pasteFormats: true });
    grid.setSelectedRange({ startRow: 0, endRow: 2, startCol: 0, endCol: 0 });
    grid.pasteText('Hi', '<table><tr><td style="font-weight:bold">Hi</td></tr></table>');
    expect([1, 2, 3].map((id) => grid.getCellFormat(id, 'name'))).toEqual([
      { bold: true },
      { bold: true },
      { bold: true },
    ]);
  });

  it('takes the HTML of a paste event', () => {
    grid = make({ pasteFormats: true });
    grid.setFocusedCell(0, 'name');
    grid.root.focus();
    const data: Record<string, string> = {
      'text/plain': 'Big',
      'text/html': '<table><tr><td><b><i>Big</i></b></td></tr></table>',
    };
    const paste = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(paste, 'clipboardData', { value: { getData: (t: string) => data[t] } });
    document.dispatchEvent(paste);
    expect(grid.getCellFormat(1, 'name')).toEqual({ bold: true, italic: true });
  });
});

describe('copy with formats', () => {
  it('writes formats, number formats, numbers and merged areas as Excel reads them', () => {
    grid = make({
      cellFormats: [
        { rowId: 1, colId: 'name', format: { bold: true, color: '#dc2626', fontSize: 12 } },
        {
          rowId: 2,
          colId: 'amount',
          format: { numberFormat: '0.0%', borderTop: '1px solid #000' },
        },
      ],
      mergeCells: [{ rowId: 3, colId: 'name', rowSpan: 1, colSpan: 2 }],
    });
    grid.setValue(1, 'name', '<b>&"x"');
    grid.setSelectedRange({ startRow: 0, endRow: 2, startCol: 0, endCol: 1 });
    const html = grid.getSelectionHtml();
    expect(html).toContain('xmlns:x="urn:schemas-microsoft-com:office:excel"');
    expect(html).toContain('&lt;b&gt;&amp;&quot;x&quot;</td>');
    expect(html).toContain('font-weight:700;color:#dc2626;font-size:12pt');
    expect(html).toContain('mso-number-format:&quot;#,##0.00&quot;');
    expect(html).toContain('mso-number-format:&quot;0.0%&quot;');
    expect(html).toContain('x:num="2"');
    expect(html).toMatch(/<td colspan="2"[^>]*>n3<\/td><\/tr>/);
    // the text holds what it held before
    expect(grid.getSelectionText()).toBe('"<b>&""x"""\t1\nn2\t2\nn3\t');
  });

  it('round-trips formats from one grid into another', () => {
    grid = make({
      cellFormats: [
        {
          rowId: 1,
          colId: 'name',
          format: {
            bold: true,
            italic: true,
            underline: true,
            background: '#fef9c3',
            align: 'right',
          },
        },
        { rowId: 2, colId: 'amount', format: { numberFormat: '0.0%', fontFamily: 'Georgia' } },
      ],
    });
    grid.setSelectedRange({ startRow: 0, endRow: 1, startCol: 0, endCol: 1 });
    const text = grid.getSelectionText();
    const html = grid.getSelectionHtml();
    const first = grid;
    const firstHost = host;
    other = make({ pasteFormats: true });
    other.setSelectedRange({ startRow: 2, endRow: 2, startCol: 0, endCol: 0 });
    other.pasteText(text, html);
    expect(other.getCellFormat(3, 'name')).toEqual({
      bold: true,
      italic: true,
      underline: true,
      background: '#fef9c3',
      align: 'right',
    });
    // the column's number format comes along with the cell's own
    expect(other.getCellFormat(3, 'amount')).toEqual({ numberFormat: '#,##0.00' });
    expect(other.getCellFormat(4, 'amount')).toEqual({
      numberFormat: '0.0%',
      fontFamily: 'Georgia',
    });
    expect(other.getCellFormat(4, 'name')).toBeNull();
    other.destroy();
    other = undefined;
    host.remove();
    grid = first;
    host = firstHost;
  });

  it('puts the HTML on the clipboard of a copy event and of copySelection', async () => {
    grid = make({ cellFormats: [{ rowId: 1, colId: 'name', format: { bold: true } }] });
    grid.setSelectedRange({ startRow: 0, endRow: 0, startCol: 0, endCol: 0 });
    grid.root.focus();
    const set: Record<string, string> = {};
    const copy = new Event('copy', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(copy, 'clipboardData', {
      value: { setData: (t: string, v: string) => void (set[t] = v) },
    });
    document.dispatchEvent(copy);
    expect(set['text/plain']).toBe('n1');
    expect(set['text/html']).toContain('<td style="font-weight:700">n1</td>');

    const written: Record<string, string> = {};
    class FakeItem {
      constructor(readonly parts: Record<string, Blob>) {}
    }
    vi.stubGlobal('ClipboardItem', FakeItem);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        write: async (items: FakeItem[]) => {
          for (const [t, b] of Object.entries(items[0].parts)) written[t] = await blobText(b);
        },
        writeText: async () => {
          throw new Error('not used');
        },
      },
    });
    await grid.copySelection();
    expect(written['text/plain']).toBe('n1');
    expect(written['text/html']).toContain('font-weight:700');
    vi.unstubAllGlobals();
    delete (navigator as { clipboard?: unknown }).clipboard;
  });

  it('pastes the HTML read through the clipboard API', async () => {
    grid = make({ pasteFormats: true });
    const html = '<table><tr><td style="color:#00f">Blue</td></tr></table>';
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        read: async () => [
          {
            types: ['text/plain', 'text/html'],
            getType: async (t: string) => ({
              text: async () => (t === 'text/html' ? html : 'Blue'),
            }),
          },
        ],
      },
    });
    at(0);
    expect(await grid.pasteFromClipboard()).toBe(true);
    expect(grid.getValue(1, 'name')).toBe('Blue');
    expect(grid.getCellFormat(1, 'name')).toEqual({ color: '#0000ff' });
    delete (navigator as { clipboard?: unknown }).clipboard;
  });
});
