import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildXlsx, createGrid, readXlsxSheet, type Grid, type GridOptions } from '../src';
import { safeUrl } from '../src/export/links';
import { cellFormulas, zipParts } from './helpers/xlsxParts';

/** The parts of a zip (stored or deflated), as text, by name. */
async function unzip(bytes: Uint8Array): Promise<Map<string, string>> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Map<string, string>();
  let p = 0;
  while (v.getUint32(p, true) === 0x04034b50) {
    const method = v.getUint16(p + 8, true);
    const packed = v.getUint32(p + 18, true);
    const nameLen = v.getUint16(p + 26, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 30, p + 30 + nameLen));
    const start = p + 30 + nameLen + v.getUint16(p + 28, true);
    let data = bytes.slice(start, start + packed);
    if (method === 8) {
      const ds = new DecompressionStream('deflate-raw');
      const w = ds.writable.getWriter();
      void w.write(data as BufferSource);
      void w.close();
      data = new Uint8Array(await new Response(ds.readable).arrayBuffer());
    }
    out.set(name, new TextDecoder().decode(data));
    p = start + packed;
  }
  return out;
}

interface Row {
  id: number;
  name: string;
  site: string;
  f?: string;
}

let host: HTMLElement;
let grid: Grid<Row>;

const ROWS: Row[] = [
  {
    id: 1,
    name: 'Ann',
    site: 'https://example.com/a',
    f: '=HYPERLINK("https://example.com/x","Docs")',
  },
  { id: 2, name: 'Bob', site: 'javascript:alert(1)', f: '=HYPERLINK("javascript:alert(1)","Bad")' },
  { id: 3, name: 'Cy', site: 'mailto:cy@example.com', f: '=1+HYPERLINK("https://example.com")' },
];

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [
      { field: 'name' },
      { field: 'site', renderer: 'link' },
      { field: 'f', formulas: true },
    ],
    rowData: ROWS.map((r) => ({ ...r })),
    getRowId: (r) => r.id,
    ...options,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
  vi.restoreAllMocks();
});

const cellOf = (r: number, colId: string) =>
  host.querySelector<HTMLElement>(
    `.gn-body .gn-row[data-r="${r}"] .gn-cell[data-col-id="${colId}"]`,
  )!;
const key = (k: string, init: KeyboardEventInit = {}) =>
  grid.elements.scroller.dispatchEvent(
    new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }),
  );

describe('safeUrl', () => {
  it('takes http, https and mailto addresses only', () => {
    expect(safeUrl('https://example.com/a?b=1')).toBe('https://example.com/a?b=1');
    expect(safeUrl(' http://example.com ')).toBe('http://example.com');
    expect(safeUrl('mailto:a@example.com')).toBe('mailto:a@example.com');
    expect(safeUrl('javascript:alert(1)')).toBeNull();
    expect(safeUrl('JAVASCRIPT:alert(1)')).toBeNull();
    expect(safeUrl('data:text/html,<b>x</b>')).toBeNull();
    expect(safeUrl('file:///etc/passwd')).toBeNull();
    expect(safeUrl('example.com')).toBeNull();
    expect(safeUrl('/relative')).toBeNull();
    expect(safeUrl('https://exa\nmple.com')).toBeNull();
    expect(safeUrl(42)).toBeNull();
  });
});

describe('link cells', () => {
  it('draws safe addresses as links without a tab stop, unsafe ones as text', () => {
    grid = make();
    const a = cellOf(0, 'site').querySelector('a.gn-link') as HTMLAnchorElement;
    expect(a.getAttribute('href')).toBe('https://example.com/a');
    expect(a.textContent).toBe('https://example.com/a');
    expect(a.tabIndex).toBe(-1);
    expect(a.rel).toBe('noopener noreferrer');
    expect(a.title).toContain('Ctrl+click');
    expect(cellOf(1, 'site').querySelector('a')).toBeNull();
    expect(cellOf(1, 'site').textContent).toBe('javascript:alert(1)');
    expect(cellOf(2, 'site').querySelector('a')?.getAttribute('href')).toBe(
      'mailto:cy@example.com',
    );
  });

  it('shows the label option instead of the address', () => {
    grid = make({
      columns: [{ field: 'site', renderer: 'link', link: { label: (url) => url.split(':')[0] } }],
    });
    expect(cellOf(0, 'site').querySelector('a')?.textContent).toBe('https');
  });

  it('turns a HYPERLINK formula into a link with its label', () => {
    grid = make();
    const a = cellOf(0, 'f').querySelector('a.gn-link') as HTMLAnchorElement;
    expect(a.getAttribute('href')).toBe('https://example.com/x');
    expect(a.textContent).toBe('Docs');
    // an unsafe address: the label as text
    expect(cellOf(1, 'f').querySelector('a')).toBeNull();
    expect(cellOf(1, 'f').textContent).toBe('Bad');
    // HYPERLINK inside a larger formula is only a value
    expect(cellOf(2, 'f').querySelector('a')).toBeNull();
  });

  it('HYPERLINK gives the label, else the address', () => {
    grid = make();
    expect(grid.evaluateFormula('HYPERLINK("https://example.com","Go")', ROWS[0])).toBe('Go');
    expect(grid.evaluateFormula('HYPERLINK("https://example.com")', ROWS[0])).toBe(
      'https://example.com',
    );
  });

  it('a click selects; Ctrl+click and Ctrl+Enter open through beforeLinkOpen', () => {
    grid = make();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const seen: string[] = [];
    grid.on('beforeLinkOpen', (e) => seen.push(`${e.rowId}:${e.colId}:${e.url}`));
    const a = cellOf(0, 'site').querySelector('a')!;
    const plain = new MouseEvent('click', { bubbles: true, cancelable: true });
    a.dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(true);
    expect(open).not.toHaveBeenCalled();

    a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
    expect(open).toHaveBeenCalledWith('https://example.com/a', '_blank', 'noopener,noreferrer');

    grid.setFocusedCell(0, 'f');
    key('Enter', { ctrlKey: true });
    expect(open).toHaveBeenLastCalledWith('https://example.com/x', '_blank', 'noopener,noreferrer');
    expect(seen).toEqual(['1:site:https://example.com/a', '1:f:https://example.com/x']);
  });

  it('cancelling beforeLinkOpen keeps the link closed; no link leaves Ctrl+Enter alone', () => {
    grid = make();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    grid.on('beforeLinkOpen', (e) => e.cancel());
    grid.setFocusedCell(0, 'site');
    key('Enter', { ctrlKey: true });
    expect(open).not.toHaveBeenCalled();
    // an unsafe address never asks
    grid.setFocusedCell(1, 'site');
    const ev = new KeyboardEvent('keydown', {
      key: 'Enter',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    grid.elements.scroller.dispatchEvent(ev);
    expect(open).not.toHaveBeenCalled();
  });

  it('keyBindings can move openLink', () => {
    grid = make({ keyBindings: { openLink: 'Alt+Enter' } });
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    grid.setFocusedCell(0, 'site');
    key('Enter', { ctrlKey: true });
    expect(open).not.toHaveBeenCalled();
    // Ctrl+Enter is a plain Enter again: it moved down
    grid.setFocusedCell(0, 'site');
    key('Enter', { altKey: true });
    expect(open).toHaveBeenCalledTimes(1);
  });
});

describe('link cells in files', () => {
  it('Excel: a link column as hyperlinks with labels, HYPERLINK as its formula', async () => {
    grid = make({
      columns: [
        { field: 'name' },
        { field: 'site', renderer: 'link', link: { label: 'Open' } },
        { field: 'f', formulas: true },
      ],
    });
    const parts = zipParts(grid.getExcelBytes());
    const sheet = parts.get('xl/worksheets/sheet1.xml')!;
    const rels = parts.get('xl/worksheets/_rels/sheet1.xml.rels')!;
    // B2 and B4 link; B3 (javascript:) does not
    expect(sheet).toContain(
      '<hyperlinks><hyperlink ref="B2" r:id="rId4"/><hyperlink ref="B4" r:id="rId5"/></hyperlinks>',
    );
    expect(rels).toContain(
      'Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com/a" TargetMode="External"',
    );
    expect(rels).toContain('Target="mailto:cy@example.com"');
    expect(rels).not.toContain('javascript');
    expect(cellFormulas(sheet).C2).toBe('HYPERLINK("https://example.com/x","Docs")');
    const read = await readXlsxSheet(grid.getExcelBytes(), { hyperlinks: true, formulas: true });
    expect(read.cells[1][1]).toBe('Open');
    expect(read.cells[2][1]).toBe('javascript:alert(1)');
    expect(read.links).toEqual([
      { row: 1, col: 1, url: 'https://example.com/a' },
      { row: 3, col: 1, url: 'mailto:cy@example.com' },
    ]);
    // blue and underlined: the link cells have a style with a font of their own
    expect(parts.get('xl/styles.xml')).toContain('<u/>');
  });

  it('Excel: with formulas as values, a HYPERLINK cell becomes a hyperlink', () => {
    grid = make();
    const parts = zipParts(grid.getExcelBytes({ formulas: 'values' }));
    expect(parts.get('xl/worksheets/sheet1.xml')).toContain('<hyperlink ref="C2"');
    expect(parts.get('xl/worksheets/_rels/sheet1.xml.rels')).toContain('https://example.com/x');
  });

  it('buildXlsx leaves unsafe addresses and links outside the rows out', () => {
    const parts = zipParts(
      buildXlsx({
        name: 'S',
        columns: [{ header: 'A' }],
        rows: [['x']],
        hyperlinks: [
          { row: 0, col: 0, url: 'https://example.com/?a=1&b="2"', tooltip: 'Go' },
          { row: 0, col: 0, url: 'javascript:alert(1)' },
          { row: 5, col: 0, url: 'https://example.com' },
        ],
      }),
    );
    expect(parts.get('xl/worksheets/sheet1.xml')).toContain(
      '<hyperlink ref="A2" r:id="rId4" tooltip="Go"/>',
    );
    expect(parts.get('xl/worksheets/_rels/sheet1.xml.rels')).toContain(
      'Target="https://example.com/?a=1&amp;b=&quot;2&quot;"',
    );
    expect(parts.get('xl/worksheets/sheet1.xml')!.match(/<hyperlink /g)).toHaveLength(1);
  });

  it('import: links go into link columns and as HYPERLINK into formula columns', async () => {
    grid = make({
      columns: [
        { field: 'name' },
        { field: 'site', renderer: 'link', link: { label: 'Open' } },
        { field: 'f', formulas: true },
      ],
    });
    const bytes = grid.getExcelBytes({ formulas: 'values' });
    grid.destroy();
    host.remove();
    grid = make({
      rowData: [],
      columns: [
        { field: 'name' },
        { field: 'site', renderer: 'link' },
        { field: 'f', formulas: true },
      ],
    });
    await grid.importFile(new File([bytes as BlobPart], 'l.xlsx'), { xlsx: 'full' });
    const rows = grid.getRowData();
    expect(rows[0].site).toBe('https://example.com/a');
    expect(rows[0].f).toBe('=HYPERLINK("https://example.com/x","Docs")');
    // an unsafe address stays text
    expect(rows[1].site).toBe('javascript:alert(1)');
    expect(cellOf(0, 'f').querySelector('a')?.getAttribute('href')).toBe('https://example.com/x');
  });

  it('without the option, an import keeps the text only', async () => {
    grid = make();
    const bytes = grid.getExcelBytes({ formulas: 'values' });
    grid.destroy();
    host.remove();
    grid = make({ rowData: [] });
    await grid.importFile(new File([bytes as BlobPart], 'l.xlsx'));
    expect(grid.getRowData()[0].f).toBe('Docs');
  });

  it('PDF: link annotations over the link cells', () => {
    grid = make();
    const pdf = new TextDecoder('latin1').decode(grid.getPdfBytes({ compress: false }));
    const uris = [...pdf.matchAll(/\/URI \(([^)]*)\)/g)].map((m) => m[1]);
    expect(uris).toEqual([
      'https://example.com/a',
      'https://example.com/x',
      'mailto:cy@example.com',
    ]);
    expect(pdf).toContain('/Subtype /Link');
    expect(pdf).toMatch(/\/Annots \[\d+ 0 R \d+ 0 R \d+ 0 R\]/);
  });

  it('Word: hyperlinks with outside relationships', async () => {
    grid = make();
    const parts = await unzip(grid.getWordBytes());
    const doc = parts.get('word/document.xml')!;
    expect(doc.match(/<w:hyperlink r:id="rIdLink\d" w:history="1">/g)).toHaveLength(3);
    const rels = parts.get('word/_rels/document.xml.rels')!;
    expect(rels).toContain(
      'Id="rIdLink1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com/a" TargetMode="External"',
    );
    expect(rels).not.toContain('javascript');
  });

  it('print: links on the printed page', () => {
    grid = make();
    const html = grid.getPrintHtml();
    expect(html).toContain('<a href="https://example.com/a">https://example.com/a</a>');
    expect(html).toContain('<a href="https://example.com/x">Docs</a>');
    expect(html).not.toContain('href="javascript');
  });
});
