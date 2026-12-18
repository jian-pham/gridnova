import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type Grid } from '../src';
import { helveticaWidth, toWinAnsi } from '../src/export/pdf/helvetica';
import { buildPdf, fitText, StandardFont, toUnicodeCMap } from '../src/export/pdf/pdf';
import type { PrintTable } from '../src/export/pdf/table';
import { subsetTrueType } from '../src/export/pdf/subset';
import { parseTrueType } from '../src/export/pdf/ttf';
import { adler32, codeLengths, deflateRaw, zlib } from '../src/export/deflate';

// ------------------------------------------------------------------ helpers

const latin1 = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('');

/** Checks the cross-reference table and returns the file as text. */
function checkStructure(bytes: Uint8Array): string {
  const s = latin1(bytes);
  expect(s.startsWith('%PDF-1.4\n')).toBe(true);
  expect(s.trimEnd().endsWith('%%EOF')).toBe(true);
  const startxref = Number(/startxref\n(\d+)\n%%EOF/.exec(s)![1]);
  expect(s.slice(startxref, startxref + 4)).toBe('xref');
  const [, first, count] = /^xref\n(\d+) (\d+)\n/.exec(s.slice(startxref))!;
  expect(first).toBe('0');
  const entries = s
    .slice(startxref)
    .split('\n')
    .slice(2, 2 + Number(count));
  entries.slice(1).forEach((e, i) => {
    expect(e).toMatch(/^\d{10} 00000 n $/);
    const at = Number(e.slice(0, 10));
    expect(s.slice(at, at + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`);
  });
  expect(s).toContain(`/Size ${count}`);
  return s;
}

/** Inflates zlib data with the platform's DecompressionStream (an independent decoder). */
async function inflate(
  data: Uint8Array,
  format: CompressionFormat = 'deflate',
): Promise<Uint8Array> {
  const ds = new DecompressionStream(format);
  const writer = ds.writable.getWriter();
  void writer.write(data as BufferSource);
  void writer.close();
  return new Uint8Array(await new Response(ds.readable).arrayBuffer());
}

/**
 * Checks the file like `checkStructure`, then returns it as text with every /FlateDecode
 * stream replaced by its inflated content, so the tests can read the drawing operators.
 */
async function expand(bytes: Uint8Array): Promise<string> {
  const s = checkStructure(bytes);
  let out = '';
  let last = 0;
  for (const m of s.matchAll(/\/Filter \/FlateDecode \/Length (\d+) >>\nstream\n/g)) {
    const start = m.index + m[0].length;
    const end = start + Number(m[1]);
    expect(s.slice(end, end + 10)).toBe('\nendstream');
    out += s.slice(last, m.index) + latin1(await inflate(bytes.slice(start, end)));
    last = end;
  }
  return out + s.slice(last);
}

const pageCount = (s: string) => (s.match(/\/Type \/Page /g) ?? []).length;

/** Text shown by `Tj` in the Helvetica content streams, unescaped. */
function shownText(s: string): string[] {
  const out: string[] = [];
  for (const m of s.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g))
    out.push(
      m[1].replace(/\\([0-7]{3}|.)/g, (_, e: string) =>
        e.length === 3 ? String.fromCharCode(parseInt(e, 8)) : e,
      ),
    );
  return out;
}

function table(rows: number, cols = 2): PrintTable {
  return {
    columns: Array.from({ length: cols }, (_, i) => ({
      width: 100,
      align: i === 1 ? ('right' as const) : ('left' as const),
    })),
    header: [Array.from({ length: cols }, (_, i) => ({ text: `Col ${i}` }))],
    rows: Array.from({ length: rows }, (_, r) => ({
      kind: 'data' as const,
      cells: Array.from({ length: cols }, (_, c) => ({ text: `r${r}c${c}` })),
    })),
  };
}

/**
 * A minimal TrueType file: head, hhea, maxp, hmtx, name and a cmap with a format 4 and,
 * when asked, a format 12 subtable. With `outlines`, glyf and loca too: each glyph a tiny
 * one-point contour whose x is its glyph id, and glyph 4 (à) a composite of glyphs 3 and 1.
 */
function buildTtf(
  chars: Array<[cp: number, advance: number]>,
  format12 = false,
  outlines = false,
): Uint8Array {
  const u16 = (n: number) => [(n >> 8) & 0xff, n & 0xff];
  const u32 = (n: number) => [(n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
  const numGlyphs = chars.length + 1;

  const head = new Array(54).fill(0);
  head.splice(0, 4, ...u32(0x00010000));
  head.splice(18, 2, ...u16(2048)); // unitsPerEm
  head.splice(36, 8, ...u16(0), ...u16(0xfe00), ...u16(2000), ...u16(1900));
  const hhea = new Array(36).fill(0);
  hhea.splice(4, 4, ...u16(1800), ...u16(0xfe00)); // ascender 1800, descender -512
  hhea.splice(34, 2, ...u16(numGlyphs));
  const maxp = [...u32(0x00005000), ...u16(numGlyphs)];
  const hmtx = [...u16(1000), ...u16(0)];
  for (const [, adv] of chars) hmtx.push(...u16(adv), ...u16(0));

  // format 4: even segments map through idDelta, odd ones through glyphIdArray
  const bmp = chars.map(([cp], i) => [cp, i + 1]).filter(([cp]) => cp <= 0xffff);
  const segs = [...bmp, [0xffff, 0]];
  const segCount = segs.length;
  const glyphArray: number[] = [];
  const ends: number[] = [];
  const starts: number[] = [];
  const deltas: number[] = [];
  const ranges: number[] = [];
  segs.forEach(([cp, gid], i) => {
    ends.push(...u16(cp));
    starts.push(...u16(cp));
    if (cp === 0xffff) {
      deltas.push(...u16(1));
      ranges.push(...u16(0));
    } else if (i % 2 === 0) {
      deltas.push(...u16((gid - cp) & 0xffff));
      ranges.push(...u16(0));
    } else {
      deltas.push(...u16(0));
      ranges.push(...u16((segCount - i) * 2 + glyphArray.length * 2));
      glyphArray.push(gid);
    }
  });
  const f4body = [
    ...u16(segCount * 2),
    0,
    0,
    0,
    0,
    0,
    0,
    ...ends,
    0,
    0,
    ...starts,
    ...deltas,
    ...ranges,
    ...glyphArray.flatMap((g) => u16(g)),
  ];
  const f4 = [...u16(4), ...u16(6 + f4body.length), ...u16(0), ...f4body];
  const f12 = [...u16(12), 0, 0, ...u32(16 + chars.length * 12), ...u32(0), ...u32(chars.length)];
  chars.forEach(([cp], i) => f12.push(...u32(cp), ...u32(cp), ...u32(i + 1)));
  const subtables = format12 ? [f4, f12] : [f4];
  const cmap = [...u16(0), ...u16(subtables.length)];
  let at = 4 + subtables.length * 8;
  subtables.forEach((t, i) => {
    cmap.push(...u16(3), ...u16(i === 0 ? 1 : 10), ...u32(at));
    at += t.length;
  });
  subtables.forEach((t) => cmap.push(...t));

  const psName = 'Test Sans-Regular';
  const nameStr = Array.from(psName).flatMap((c) => u16(c.charCodeAt(0)));
  const name = [...u16(0), ...u16(1), ...u16(18), ...u16(3), ...u16(1), ...u16(0x409)];
  name.push(...u16(6), ...u16(nameStr.length), ...u16(0), ...nameStr);

  const glyf: number[] = [];
  const loca: number[] = [];
  if (outlines) {
    for (let g = 0; g < numGlyphs; g++) {
      loca.push(...u16(glyf.length / 2));
      if (g === 4) {
        // composite: glyph 3 then glyph 1, byte offsets, MORE_COMPONENTS on the first
        glyf.push(...u16(0xffff), ...u16(0), ...u16(0), ...u16(10), ...u16(10));
        glyf.push(...u16(0x0020), ...u16(3), 0, 0);
        glyf.push(...u16(0x0000), ...u16(1), 5, 5);
      } else {
        // one contour, one on-curve point at (g, 0) (y "same"), no instructions: 16 bytes
        glyf.push(...u16(1), ...u16(g), ...u16(0), ...u16(g), ...u16(0));
        glyf.push(...u16(0), ...u16(0), 0x01 | 0x02 | 0x10 | 0x20, g);
      }
    }
    loca.push(...u16(glyf.length / 2));
  }

  const tables: Array<[string, number[]]> = [
    ['cmap', cmap],
    ...(outlines
      ? ([
          ['glyf', glyf],
          ['loca', loca],
        ] as Array<[string, number[]]>)
      : []),
    ['head', head],
    ['hhea', hhea],
    ['hmtx', hmtx],
    ['maxp', maxp],
    ['name', name],
  ];
  const out = [...u32(0x00010000), ...u16(tables.length), 0, 0, 0, 0, 0, 0];
  let offset = 12 + tables.length * 16;
  const padded = tables.map(([, t]) => [...t, ...new Array((4 - (t.length % 4)) % 4).fill(0)]);
  tables.forEach(([tag], i) => {
    out.push(...Array.from(tag, (c) => c.charCodeAt(0)), 0, 0, 0, 0);
    out.push(...u32(offset), ...u32(tables[i][1].length));
    offset += padded[i].length;
  });
  padded.forEach((t) => out.push(...t));
  return new Uint8Array(out);
}

// ------------------------------------------------------------------ writer

describe('PDF writer', () => {
  it('writes a valid file whose xref offsets point at the objects', () => {
    const s = checkStructure(buildPdf(table(3), { title: 'Orders' }));
    expect(pageCount(s)).toBe(1);
    expect(s).toContain('/BaseFont /Helvetica ');
    expect(s).toContain('/BaseFont /Helvetica-Bold ');
    expect(s).toContain('/Title <FEFF004f00720064006500720073>');
    expect(shownText(s)).toEqual(expect.arrayContaining(['Orders', 'Col 0', 'r0c0', 'r2c1']));
  });

  it('breaks rows into pages and repeats the header on each', () => {
    const s = checkStructure(buildPdf(table(200), { pageLabel: (p, n) => `Page ${p} of ${n}` }));
    const pages = pageCount(s);
    // A4 portrait, 9pt: 841.89 - 2*34 - 22.5 footer = 751 pt; rows of 16.2 pt, one for the header
    expect(pages).toBe(Math.ceil(200 / 45));
    expect(s).toContain(`/Count ${pages}`);
    const text = shownText(s);
    expect(text.filter((t) => t === 'Col 0')).toHaveLength(pages);
    expect(text).toContain(`Page ${pages} of ${pages}`);
    expect(text.filter((t) => /^r\d+c0$/.test(t))).toHaveLength(200);
  });

  it('escapes parentheses and backslashes, and encodes Latin-1 as octal', () => {
    const t = table(1);
    t.rows[0].cells[0].text = 'a(b)c\\d é';
    const s = checkStructure(buildPdf(t));
    expect(s).toContain('(a\\(b\\)c\\\\d \\351) Tj');
    expect(shownText(s)).toContain('a(b)c\\d é');
  });

  it('prints characters outside WinAnsi as ? with Helvetica', () => {
    const t = table(1);
    t.rows[0].cells[0].text = 'Hà Nội €';
    expect(shownText(latin1(buildPdf(t)))).toContain('Hà N?i \x80');
  });

  it('scales columns to the page width and picks landscape for wide tables', () => {
    const narrow = latin1(buildPdf(table(1, 2)));
    expect(narrow).toContain('/MediaBox [0 0 595.28 841.89]');
    const wide = latin1(buildPdf(table(1, 12)));
    expect(wide).toContain('/MediaBox [0 0 841.89 595.28]');
    const letter = latin1(buildPdf(table(1), { pageSize: 'letter', orientation: 'landscape' }));
    expect(letter).toContain('/MediaBox [0 0 792 612]');
    // two equal columns share the 527.28 pt between the margins
    expect(narrow).toContain('34 775.49 263.64 16.2 re S');
    expect(narrow).toContain('297.64 775.49 263.64 16.2 re S');
  });

  it('right-aligns numbers and cuts long text with an ellipsis', () => {
    const t = table(1);
    t.rows[0].cells[0].text = 'x'.repeat(500);
    t.rows[0].cells[1].text = '1,234';
    const s = latin1(buildPdf(t));
    const cut = shownText(s).find((x) => x.startsWith('xxx'))!;
    expect(cut.endsWith('\x85')).toBe(true); // WinAnsi ellipsis
    const font = new StandardFont(false);
    expect(font.width(cut, 9)).toBeLessThanOrEqual(263.64 - 9);
    // right edge 561.28 minus padding 4.5 minus the text width
    const x = 561.28 - 4.5 - font.width('1,234', 9);
    expect(s).toContain(`${Math.round(x * 100) / 100} 780.44 Td (1,234) Tj`);
  });

  it('draws group and total rows in bold', () => {
    const t = table(0);
    t.rows.push({ kind: 'group', cells: [{ text: 'Hanoi (2)' }, { text: '13' }] });
    t.rows.push({ kind: 'total', cells: [{ text: 'Total' }, { text: '13' }] });
    const s = latin1(buildPdf(t));
    expect(s).toContain('/F2 9 Tf 38.5 780.44 Td (Hanoi \\(2\\)) Tj');
    expect(s).toMatch(/\/F2 9 Tf [\d.]+ [\d.]+ Td \(Total\) Tj/);
  });
});

describe('Helvetica metrics', () => {
  it('has a width for every WinAnsi code', () => {
    for (let c = 32; c <= 255; c++) {
      if ([127, 129, 141, 143, 144, 157].includes(c)) continue;
      expect(helveticaWidth(c, false), `regular ${c}`).toBeGreaterThan(0);
      expect(helveticaWidth(c, true), `bold ${c}`).toBeGreaterThan(0);
    }
    expect(helveticaWidth(256, false)).toBe(0);
  });

  it('measures text with the AFM widths', () => {
    const f = new StandardFont(false);
    // H 722 e 556 l 222 l 222 o 556 = 2278
    expect(f.width('Hello', 10)).toBeCloseTo(22.78);
    expect(new StandardFont(true).width('Hello', 10)).toBeCloseTo(
      (722 + 556 + 278 + 278 + 611) / 100,
    );
    expect(f.width('W', 1000)).toBe(944);
    expect(toWinAnsi(0x20ac)).toBe(128);
    expect(toWinAnsi(0x1ec7)).toBeUndefined();
  });

  it('fits text to a width', () => {
    const f = new StandardFont(false);
    expect(fitText(f, 'short', 9, 100)).toBe('short');
    const cut = fitText(f, 'a fairly long piece of text', 9, 50);
    expect(cut.endsWith('…')).toBe(true);
    expect(f.width(cut, 9)).toBeLessThanOrEqual(50);
    expect(fitText(f, 'anything', 9, 1)).toBe('');
  });
});

// ------------------------------------------------------------------ TrueType

describe('TrueType fonts', () => {
  const chars: Array<[number, number]> = [
    [0x3f, 1100], // ?
    [0x48, 1500], // H
    [0x61, 1200], // a
    [0xe0, 1200], // à
    [0x1ec7, 1150], // ệ
    [0x2026, 2048], // …
    [0x1f600, 2048], // 😀, only in format 12
  ];

  it('parses cmap format 4, hmtx and the font metrics', () => {
    const f = parseTrueType(buildTtf(chars));
    expect(f.unitsPerEm).toBe(2048);
    expect(f.ascent).toBe(1800);
    expect(f.descent).toBe(-512);
    expect(f.numGlyphs).toBe(8);
    expect(f.postScriptName).toBe('TestSans-Regular');
    expect(f.glyphId(0x48)).toBe(2); // through idDelta
    expect(f.glyphId(0x61)).toBe(3); // through glyphIdArray
    expect(f.glyphId(0x1ec7)).toBe(5);
    expect(f.glyphId(0x42)).toBe(0);
    expect(f.glyphId(0x1f600)).toBe(0); // format 4 is BMP only
    expect(f.advance(2)).toBe(1500);
    expect(f.advance(0)).toBe(1000);
    expect(f.advance(99)).toBe(2048); // past numberOfHMetrics: the last advance
  });

  it('prefers cmap format 12 for characters beyond the BMP', () => {
    const f = parseTrueType(buildTtf(chars, true));
    expect(f.glyphId(0x1f600)).toBe(7);
    expect(f.glyphId(0x1ec7)).toBe(5);
    expect(f.glyphId(0x1f601)).toBe(0);
  });

  it('rejects files that are not TrueType', () => {
    expect(() => parseTrueType(new TextEncoder().encode('OTTO and more bytes'))).toThrow(/CFF/);
    expect(() => parseTrueType(new Uint8Array(4))).toThrow(/too short/);
  });

  it('embeds the font as Type0 / CIDFontType2 with widths and ToUnicode', () => {
    const ttf = buildTtf(chars, true);
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid<{ id: number; name: string; ok: boolean }>(host, {
      columns: [{ field: 'name' }, { field: 'ok', type: 'boolean' }],
      rowData: [{ id: 1, name: 'Hà ệ😀', ok: true }],
      getRowId: (r) => r.id,
    });
    const bytes = grid.getPdfBytes({ fonts: { regular: ttf }, compress: false });
    const s = checkStructure(bytes);
    expect(s).toContain('/Subtype /Type0 /BaseFont /TestSans-Regular /Encoding /Identity-H');
    expect(s).toContain('/Subtype /CIDFontType2');
    expect(s).toContain('/CIDToGIDMap /Identity');
    expect(s).toContain(`/Length1 ${ttf.length} /Length ${ttf.length}`);
    // the font file is embedded byte for byte
    expect(s).toContain(latin1(ttf));
    // H à space(missing → ?) ệ 😀 : glyphs 2 4 1 5 7
    expect(s).toContain('<00020004000100050007> Tj');
    // widths of the used glyphs in 1/1000 em, consecutive ids grouped
    expect(s).toMatch(/\/W \[1 \[537 732 586 586 562\] 7 \[1000\]\]/);
    expect(s).toContain('<0005> <1EC7>');
    expect(s).toContain('<0007> <D83DDE00>');
    // no ✓ in the font: the boolean prints localeText.yes, with '?' for the missing glyphs
    expect(s).not.toContain('/Helvetica');
    // bold without a bold file: the regular font, stroked
    expect(s).toContain('2 Tr BT /F2');
  });

  it('subsets a font to the glyphs used, with the components of composite glyphs', () => {
    const ttf = parseTrueType(buildTtf(chars, false, true));
    // keep .notdef, H (2) and à (4, a composite of 3 and 1)
    const sub = subsetTrueType(ttf, [0, 2, 4])!;
    expect(sub.length).toBeLessThan(ttf.data.length);
    const f = parseTrueType(sub);
    // the components come after the glyphs asked for: 3 → 3, 1 → 4
    expect(f.numGlyphs).toBe(5);
    expect([0, 1, 2, 3, 4].map((g) => f.advance(g))).toEqual([1000, 1500, 1200, 1200, 1100]);
    const view = new DataView(sub.buffer);
    const glyf = f.tables.glyf.offset;
    const loca = f.tables.loca.offset;
    const at = (g: number) => glyf + view.getUint32(loca + g * 4);
    expect(view.getInt16(at(1) + 2)).toBe(2); // H, xMin 2 as in the source font
    expect(view.getInt16(at(2))).toBe(-1); // à is still composite ...
    expect(view.getUint16(at(2) + 12)).toBe(3); // ... of the new glyph 3 (was 3)
    expect(view.getUint16(at(2) + 18)).toBe(4); // ... and the new glyph 4 (was 1)
    expect(view.getInt16(f.tables.head.offset + 50)).toBe(1); // long loca
    // every table 4-byte aligned, and the whole file sums to the magic number
    let sum = 0;
    for (let i = 0; i < sub.length; i += 4) sum = (sum + view.getUint32(i)) >>> 0;
    expect(sub.length % 4).toBe(0);
    expect(sum).toBe(0xb1b0afba);
    // a font without outlines cannot be subset
    expect(subsetTrueType(parseTrueType(buildTtf(chars)), [0, 2])).toBeUndefined();
  });

  it('embeds a compressed subset by default, with ids in the order of first use', async () => {
    const ttf = buildTtf(chars, true, true);
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid<{ id: number; name: string }>(host, {
      columns: [{ field: 'name', header: 'aH' }],
      rowData: [{ id: 1, name: 'Hà' }],
      getRowId: (r) => r.id,
    });
    const bytes = grid.getPdfBytes({ fonts: { regular: ttf } });
    const raw = latin1(bytes);
    expect(raw).not.toContain(latin1(ttf));
    expect(raw).toMatch(/\/BaseFont \/[A-Z]{6}\+TestSans-Regular /);
    const s = await expand(bytes);
    // header "aH": a → 1, H → 2; then the cell "Hà": H → 2, à → 3; the page number later
    expect(s).toContain('<00010002> Tj');
    expect(s).toContain('<00020003> Tj');
    expect(s).toContain('<0001> <0061>');
    expect(s).toContain('<0003> <00E0>');
    expect(s).toMatch(/\/W \[1 \[586 732 586/);
    // the embedded subset parses, and holds the glyphs used plus à's component '?'
    const file = /\/Length1 (\d+) \/Filter \/FlateDecode \/Length (\d+) >>\nstream\n/.exec(raw)!;
    const start = file.index + file[0].length;
    const font = await inflate(bytes.slice(start, start + Number(file[2])));
    expect(font.length).toBe(Number(file[1]));
    const sub = parseTrueType(font);
    expect(sub.numGlyphs).toBeLessThan(parseTrueType(ttf).numGlyphs + 1);
    expect(sub.advance(2)).toBe(1500); // H
    // turning both off gives the old output: the whole file, uncompressed
    const whole = latin1(
      grid.getPdfBytes({ fonts: { regular: ttf }, subsetFonts: false, compress: false }),
    );
    expect(whole).toContain(latin1(ttf));
    expect(whole).not.toContain('FlateDecode');
  });

  it('draws cells in the font their format names when the app gives it', () => {
    const face = buildTtf(chars, true);
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid<{ id: number; name: string }>(host, {
      columns: [{ field: 'name' }],
      rowData: [
        { id: 1, name: 'Ha' },
        { id: 2, name: 'aH' },
        { id: 3, name: 'HH' },
      ],
      getRowId: (r) => r.id,
    });
    grid.setCellFormat([{ rowId: 1, colId: 'name' }], { fontFamily: '"Test Face", sans-serif' });
    grid.setCellFormat([{ rowId: 2, colId: 'name' }], { fontFamily: 'test face', bold: true });
    grid.setCellFormat([{ rowId: 3, colId: 'name' }], { fontFamily: 'Arial' });
    const pdf = (o: Parameters<typeof grid.getPdfBytes>[0]) =>
      checkStructure(grid.getPdfBytes({ compress: false, includeCellFormats: true, ...o }));
    const s = pdf({ fonts: { families: { 'Test Face': face } }, subsetFonts: false });
    // Helvetica stays the text's font; the named cells use the given one as F3
    expect(s).toContain('/BaseFont /Helvetica ');
    expect(s).toContain('/Subtype /Type0 /BaseFont /TestSans-Regular');
    expect(s).toMatch(/\/Font << \/F1 \d+ 0 R \/F2 \d+ 0 R \/F3 \d+ 0 R >>/);
    expect(s).toContain('BT /F3 9 Tf');
    // H a: glyphs 2 3; bold without a bold file of the family: stroked
    expect(s).toContain('<00020003> Tj');
    expect(s).toContain('2 Tr BT /F3 9 Tf');
    // a font not given (Arial) falls back to Helvetica
    expect(s).toContain('(HH) Tj');
    // a bold file of the family is used as it is
    const both = pdf({
      fonts: { families: { 'test face': { regular: face, bold: buildTtf(chars) } } },
      subsetFonts: false,
    });
    expect(both).toMatch(/BT \/F4 9 Tf [^\n]* <00030002> Tj/);
    expect(both).not.toContain('2 Tr BT /F4');
    // without the cell formats, or without the family, nothing changes
    expect(
      pdf({ includeCellFormats: false, fonts: { families: { 'Test Face': face } } }),
    ).not.toContain('/F3');
    expect(pdf({})).not.toContain('/F3');
  });

  it('writes the ToUnicode CMap in blocks of at most 100', () => {
    const used = new Map(
      Array.from({ length: 150 }, (_, i) => [i + 1, 0x41 + i] as [number, number]),
    );
    const cmap = toUnicodeCMap(used);
    expect(cmap).toContain('100 beginbfchar');
    expect(cmap).toContain('50 beginbfchar');
    expect(cmap).toContain('<0001> <0041>');
  });
});

// ------------------------------------------------------------------ deflate

describe('deflate', () => {
  // copied into this realm's Uint8Array (jsdom's TextEncoder returns its own)
  const text = new Uint8Array(
    new TextEncoder().encode(
      Array.from({ length: 400 }, (_, i) => `row ${i}: Nguyễn Văn An, Hà Nội, ${i * 37}\n`).join(
        '',
      ),
    ),
  );
  let seed = 1;
  const noise = Uint8Array.from(
    { length: 70_000 },
    () => (seed = (seed * 16807) % 2147483647) & 0xff,
  );
  const cases: Array<[string, Uint8Array]> = [
    ['empty', new Uint8Array(0)],
    ['one byte', new Uint8Array([42])],
    ['a long run', new Uint8Array(100_000).fill(7)],
    ['text', text],
    ['random bytes, several blocks', noise],
  ];

  it.each(cases)('round-trips %s through an independent inflater', async (_, data) => {
    // compared by hand: a deep equality over 100k elements takes seconds
    const firstDiff = (a: Uint8Array) => {
      if (a.length !== data.length) return -2;
      for (let i = 0; i < a.length; i++) if (a[i] !== data[i]) return i;
      return -1;
    };
    expect(firstDiff(await inflate(zlib(data)))).toBe(-1);
    expect(firstDiff(await inflate(deflateRaw(data), 'deflate-raw'))).toBe(-1);
  });

  it('compresses repetitive text well', () => {
    expect(zlib(text).length).toBeLessThan(text.length / 4);
    expect(zlib(new Uint8Array(100_000)).length).toBeLessThan(300);
  });

  it('limits code lengths and keeps at least two codes', () => {
    // Fibonacci frequencies make the deepest plain Huffman tree
    const fib = [1, 1];
    while (fib.length < 30) fib.push(fib[fib.length - 1] + fib[fib.length - 2]);
    const lengths = codeLengths(fib, 15);
    expect(Math.max(...lengths)).toBeLessThanOrEqual(15);
    expect(Math.max(...codeLengths(fib, 7))).toBeLessThanOrEqual(7);
    // Kraft sum of a complete code is exactly 1
    expect(lengths.reduce((s, l) => s + 2 ** -l, 0)).toBe(1);
    expect(codeLengths([0, 0, 5], 7).filter(Boolean)).toHaveLength(2);
  });

  it('computes Adler-32', () => {
    expect(adler32(new TextEncoder().encode('Wikipedia'))).toBe(0x11e60398);
  });
});

// ------------------------------------------------------------------ grid API

interface Row {
  id: number;
  name: string;
  city: string;
  qty: number;
}

let host: HTMLElement;
let grid: Grid<any>;

afterEach(() => {
  grid?.destroy();
  host?.remove();
  vi.restoreAllMocks();
});

function make(rows = 3): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  const data = Array.from({ length: rows }, (_, i) => ({
    id: i + 1,
    name: `Name ${i + 1}`,
    city: i % 2 ? 'Hue' : 'Hanoi',
    qty: (i + 1) * 1000,
  }));
  return createGrid<Row>(host, {
    columns: [
      { field: 'name', header: 'Name', width: 200 },
      { field: 'city' },
      { field: 'qty', type: 'number', aggregate: 'sum' },
    ],
    rowData: data,
    getRowId: (r) => r.id,
    pagination: true,
    pageSize: 2,
  });
}

describe('grid.getPdfBytes', () => {
  it('prints every page of rows, formatted, with the total row and page numbers', async () => {
    grid = make(3);
    const s = await expand(grid.getPdfBytes({ title: 'Orders' }));
    const text = shownText(s);
    expect(text).toEqual(
      expect.arrayContaining([
        'Orders',
        'Name',
        'city',
        'qty',
        'Name 1',
        'Name 3',
        '3,000',
        'Total',
        '6,000',
      ]),
    );
    expect(text).toContain('Page 1 of 1');
  });

  it('uses localeText for the page numbers and follows the print options', async () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid<Row>(host, {
      columns: [{ field: 'name' }, { field: 'city' }, { field: 'qty', type: 'number' }],
      rowData: [
        { id: 1, name: 'Ann', city: 'Hanoi', qty: 1 },
        { id: 2, name: 'Bob', city: 'Hue', qty: 2 },
      ],
      getRowId: (r) => r.id,
      groupBy: ['city'],
      localeText: { pdfPageNumber: 'Trang {page}/{pages}' },
    });
    const text = shownText(await expand(grid.getPdfBytes({ columns: ['name', 'qty'] })));
    expect(text).toContain('Trang 1/1');
    expect(text).not.toContain('city');
    const groups = shownText(await expand(grid.getPdfBytes({ includeGroupRows: false })));
    expect(groups.some((t) => t.startsWith('Hanoi ('))).toBe(false);
  });

  it('matches the rows print() shows', async () => {
    grid = make(5);
    const html = grid.getPrintHtml();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const cells = [...doc.querySelectorAll('tbody td')].map((td) => td.textContent ?? '');
    const text = shownText(await expand(grid.getPdfBytes()));
    for (const c of cells.filter(Boolean)) expect(text).toContain(c);
  });

  it('downloads export.pdf', () => {
    grid = make(1);
    const create = vi.fn(() => 'blob:x');
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    let name = '';
    click.mockImplementation(function (this: HTMLAnchorElement) {
      name = this.download;
    });
    grid.exportPdf({ fileName: 'orders' });
    expect(name).toBe('orders.pdf');
    const blob = (create.mock.calls[0] as unknown[])[0] as Blob;
    expect(blob.type).toBe('application/pdf');
  });
});
