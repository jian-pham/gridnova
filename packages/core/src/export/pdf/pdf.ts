/**
 * A small PDF 1.4 writer for tables, with no dependencies. Streams can be Flate-compressed
 * with the own deflate (`../deflate`) and embedded TrueType fonts subset to the glyphs
 * drawn (`./subset`); text is cut with an ellipsis to fit its cell rather than wrapped.
 */
import type { CellFormat, PdfFontData, RichTextRun } from '../../types';
import { toArgb } from '../xlsx';
import { zlib } from '../deflate';
import { helveticaWidth, toWinAnsi } from './helvetica';
import { cssBorder, type PrintTable } from './table';
import { TIMELINE_COLOR, type TimelineBar } from '../timelineCells';
import { subsetTrueType } from './subset';
import { parseTrueType, type TrueTypeFont } from './ttf';

/** A font as the layout sees it: measures text and encodes it for a `Tj` operator. */
export interface PdfFont {
  hasChar(ch: string): boolean;
  /** Width of `text` in points at `size`. */
  width(text: string, size: number): number;
  /** The text as a PDF string operand, delimiters included. */
  encode(text: string): string;
}

/** The fonts of a document, parsed once. */
export interface PdfFonts {
  /** The text's font; Helvetica when absent. */
  regular?: PdfFont;
  bold?: PdfFont;
  /** Fonts of cells whose format names them, by lower-case family name. */
  families?: Map<string, { regular: PdfFont; bold?: PdfFont }>;
}

/** The first family of a CSS font list, unquoted and in lower case: the key of `families`. */
export function familyKey(css: string | undefined): string {
  return (css ?? '')
    .split(',')[0]
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .trim()
    .toLowerCase();
}

/** Layout of `buildPdf`. Sizes in points. */
export interface PdfLayout {
  title?: string;
  pageSize?: 'a4' | 'letter';
  orientation?: 'portrait' | 'landscape';
  fontSize?: number;
  margin?: number;
  /** TrueType fonts; Helvetica when absent. */
  fonts?: PdfFonts;
  /** Footer text of a page, e.g. "Page 1 of 3". */
  pageLabel?: (page: number, pages: number) => string;
  /** Flate-compress the page contents and the font streams. Default false here. */
  compress?: boolean;
  /** Pictures (charts) on pages after the table, one under the other, each as wide as fits. */
  images?: PdfImage[];
}

/** A picture for `buildPdf`: its pixels as RGB, 8 bits each, row by row from the top. */
export interface PdfImage {
  /** Pixels. */
  width: number;
  height: number;
  rgb: Uint8Array;
  /** Size on the page in CSS pixels (the pixels may be more, for sharpness). */
  displayWidth: number;
  displayHeight: number;
}

const PAGE_SIZES = { a4: [595.28, 841.89], letter: [612, 792] } as const;
const PX_TO_PT = 0.75;

/** Text as code points, NFC so precomposed letters (Vietnamese) map to single glyphs. */
const codePoints = (text: string): number[] =>
  Array.from(text.normalize('NFC'), (c) => {
    const cp = c.codePointAt(0)!;
    return cp < 32 || cp === 127 ? 32 : cp; // tabs and line breaks: one line per cell
  });

/** The standard Helvetica, WinAnsi encoded; other characters become '?'. */
export class StandardFont implements PdfFont {
  constructor(readonly bold: boolean) {}

  get baseFont(): string {
    return this.bold ? 'Helvetica-Bold' : 'Helvetica';
  }

  hasChar(ch: string): boolean {
    return toWinAnsi(ch.codePointAt(0) ?? 0) !== undefined;
  }

  private codes(text: string): number[] {
    return codePoints(text).map((cp) => toWinAnsi(cp) ?? 63);
  }

  width(text: string, size: number): number {
    let w = 0;
    for (const c of this.codes(text)) w += helveticaWidth(c, this.bold);
    return (w * size) / 1000;
  }

  encode(text: string): string {
    let s = '(';
    for (const c of this.codes(text)) {
      if (c === 40 || c === 41 || c === 92) s += '\\' + String.fromCharCode(c);
      else if (c < 32 || c > 126) s += '\\' + c.toString(8).padStart(3, '0');
      else s += String.fromCharCode(c);
    }
    return s + ')';
  }

  object(): string {
    return `<< /Type /Font /Subtype /Type1 /BaseFont /${this.baseFont} /Encoding /WinAnsiEncoding >>`;
  }
}

/**
 * An embedded TrueType font, written as character ids (Identity-H); records the glyphs used.
 * Whole, a character id is the glyph id of the font. Subset, ids are handed out from 1 in the
 * order glyphs are first drawn, and the subset font is built with its glyphs in that order.
 */
export class EmbeddedFont implements PdfFont {
  /** Character id → the code point first drawn with it, for ToUnicode. */
  readonly used = new Map<number, number>();
  /** Subset only: character id → glyph id in the original font; 0 is .notdef. */
  readonly glyphOf: number[] = [0];
  private readonly cidOf = new Map<number, number>();
  private readonly fallback: number;
  /** Whether only the glyphs used are embedded; false when the font has no glyf outlines. */
  readonly subset: boolean;

  constructor(
    readonly ttf: TrueTypeFont,
    subset = false,
  ) {
    this.fallback = ttf.glyphId(63); // '?'
    this.subset = subset && !!ttf.tables.glyf && !!ttf.tables.loca;
  }

  /** The character id written for a glyph. */
  private cid(g: number): number {
    if (!this.subset) return g;
    let c = this.cidOf.get(g);
    if (c === undefined) {
      c = this.glyphOf.length;
      this.glyphOf.push(g);
      this.cidOf.set(g, c);
    }
    return c;
  }

  /** Advance of a character id, in font units. */
  advanceOf(cid: number): number {
    return this.ttf.advance(this.subset ? (this.glyphOf[cid] ?? 0) : cid);
  }

  hasChar(ch: string): boolean {
    return this.ttf.glyphId(ch.codePointAt(0) ?? 0) !== 0;
  }

  private glyphs(text: string): Array<[number, number]> {
    return codePoints(text).map((cp) => {
      const g = this.ttf.glyphId(cp);
      return g === 0 ? [this.fallback, 63] : [g, cp];
    });
  }

  width(text: string, size: number): number {
    let w = 0;
    for (const [g] of this.glyphs(text)) w += this.ttf.advance(g);
    return (w * size) / this.ttf.unitsPerEm;
  }

  encode(text: string): string {
    let s = '<';
    for (const [g, cp] of this.glyphs(text)) {
      const c = this.cid(g);
      if (!this.used.has(c)) this.used.set(c, cp);
      s += c.toString(16).padStart(4, '0');
    }
    return s + '>';
  }
}

/** Parses the TrueType fonts of `PdfOptions.fonts`; `subset` embeds only the glyphs used. */
export function loadFonts(
  fonts: {
    regular?: PdfFontData;
    bold?: PdfFontData;
    families?: Record<string, PdfFontData | { regular: PdfFontData; bold?: PdfFontData }>;
  },
  subset = false,
): PdfFonts {
  const load = (data: PdfFontData) => new EmbeddedFont(parseTrueType(data), subset);
  const out: PdfFonts = {
    regular: fonts.regular ? load(fonts.regular) : undefined,
    bold: fonts.bold ? load(fonts.bold) : undefined,
  };
  const names = Object.entries(fonts.families ?? {});
  if (names.length) {
    out.families = new Map();
    for (const [name, data] of names) {
      const pair =
        data instanceof ArrayBuffer || ArrayBuffer.isView(data) ? { regular: data } : data;
      const key = familyKey(name);
      if (key && pair.regular)
        out.families.set(key, {
          regular: load(pair.regular),
          bold: pair.bold ? load(pair.bold) : undefined,
        });
    }
  }
  return out;
}

/** Number for a content stream: at most 2 decimals, no trailing zeros. */
const num = (n: number) => String(Math.round(n * 100) / 100);

/** Cuts `text` and adds an ellipsis so it fits `max` points. */
export function fitText(font: PdfFont, text: string, size: number, max: number): string {
  if (font.width(text, size) <= max) return text;
  const dots = font.hasChar('…') ? '…' : '...';
  const room = max - font.width(dots, size);
  if (room <= 0) return '';
  const chars = Array.from(text.normalize('NFC'));
  let w = 0;
  let n = 0;
  while (n < chars.length) {
    const cw = font.width(chars[n], size);
    if (w + cw > room) break;
    w += cw;
    n++;
  }
  return chars.slice(0, n).join('').trimEnd() + dots;
}

/** Hex string with a byte-order mark: how PDF text strings hold Unicode. */
function textString(s: string): string {
  let hex = '<FEFF';
  for (let i = 0; i < s.length; i++) hex += s.charCodeAt(i).toString(16).padStart(4, '0');
  return hex + '>';
}

/** How a link cell looks without a format of its own. */
const LINK_LOOK: CellFormat = { color: '#0563c1', underline: true };

/**
 * A URI action's address as a PDF string: ASCII only (`URL` encodes the rest), with the
 * characters that end or escape a string escaped.
 */
function uriString(url: string): string {
  let href = url;
  try {
    href = new URL(url).href;
  } catch {
    // checked as safe before: keep it as it is
  }
  href = href.replace(/[^\x20-\x7e]/gu, (c) => {
    try {
      return encodeURIComponent(c);
    } catch {
      return ''; // half of a surrogate pair
    }
  });
  return `(${href.replace(/[\\()]/g, (c) => `\\${c}`)})`;
}

/** Collects numbered objects and writes the file with its cross-reference table. */
class PdfDocument {
  private readonly objects: Array<Array<string | Uint8Array> | undefined> = [];

  /** `compress`: streams are written with /FlateDecode. */
  constructor(private readonly compress = false) {}

  alloc(): number {
    this.objects.push(undefined);
    return this.objects.length;
  }

  set(id: number, ...parts: Array<string | Uint8Array>): void {
    this.objects[id - 1] = parts;
  }

  add(...parts: Array<string | Uint8Array>): number {
    const id = this.alloc();
    this.set(id, ...parts);
    return id;
  }

  stream(dict: string, data: string | Uint8Array): number {
    if (this.compress) {
      const packed = zlib(typeof data === 'string' ? ascii(data) : data);
      dict = `${dict ? dict + ' ' : ''}/Filter /FlateDecode`;
      data = packed;
    }
    const length = data.length; // strings here are ASCII: one byte per char
    return this.add(
      `<< ${dict ? dict + ' ' : ''}/Length ${length} >>\nstream\n`,
      data,
      '\nendstream',
    );
  }

  bytes(root: number, info: number): Uint8Array {
    const chunks: Uint8Array[] = [];
    let size = 0;
    const push = (part: string | Uint8Array) => {
      const b = typeof part === 'string' ? ascii(part) : part;
      chunks.push(b);
      size += b.length;
    };
    // the binary comment tells transfer tools the file is not text
    push('%PDF-1.4\n');
    push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
    const offsets: number[] = [];
    this.objects.forEach((parts, i) => {
      offsets.push(size);
      push(`${i + 1} 0 obj\n`);
      for (const p of parts ?? ['null']) push(p);
      push('\nendobj\n');
    });
    const xref = size;
    let table = `xref\n0 ${this.objects.length + 1}\n0000000000 65535 f \n`;
    for (const o of offsets) table += `${String(o).padStart(10, '0')} 00000 n \n`;
    push(table);
    push(
      `trailer\n<< /Size ${this.objects.length + 1} /Root ${root} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`,
    );
    const out = new Uint8Array(size);
    let p = 0;
    for (const c of chunks) {
      out.set(c, p);
      p += c.length;
    }
    return out;
  }
}

function ascii(s: string): Uint8Array {
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff;
  return b;
}

/** Lays `table` out on pages and returns the PDF file. */
/** A CSS color as a PDF color operand (`r g b`), or null when it is not hex or `rgb()`. */
function pdfColor(css: string | undefined): string | null {
  const argb = toArgb(css);
  if (!argb) return null;
  return [2, 4, 6].map((i) => num(parseInt(argb.slice(i, i + 2), 16) / 255)).join(' ');
}

export function buildPdf(table: PrintTable, layout: PdfLayout = {}): Uint8Array {
  const fs = layout.fontSize ?? 9;
  const margin = layout.margin ?? 34;
  const rowH = fs * 1.8;
  const padX = fs * 0.5;
  const titleSize = fs + 5;
  const titleH = layout.title ? titleSize * 2 : 0;
  const footerH = fs * 2.5;

  const totalPx = table.columns.reduce((s, c) => s + c.width, 0);
  const [shortSide, longSide] = PAGE_SIZES[layout.pageSize ?? 'a4'];
  const orientation =
    layout.orientation ?? (totalPx * PX_TO_PT > shortSide - 2 * margin ? 'landscape' : 'portrait');
  const [pageW, pageH] =
    orientation === 'landscape' ? [longSide, shortSide] : [shortSide, longSide];
  const contentW = pageW - 2 * margin;
  const scale = totalPx > 0 ? contentW / totalPx : 0;
  const colW = table.columns.map((c) => c.width * scale);
  const colX: number[] = [];
  colW.reduce((x, w) => (colX.push(x), x + w), margin);

  const regular: PdfFont = layout.fonts?.regular ?? new StandardFont(false);
  const boldFont: PdfFont = layout.fonts?.bold ?? layout.fonts?.regular ?? new StandardFont(true);
  // a TrueType regular without a bold file: thicken it by stroking the outline too
  const fakeBold = !!layout.fonts?.regular && !layout.fonts?.bold;
  // the fonts of named families, as resources F3, F4, … in the order first drawn
  const extra: PdfFont[] = [];
  const resource = (font: PdfFont) => {
    let i = extra.indexOf(font);
    if (i < 0) i = extra.push(font) - 1;
    return `F${i + 3}`;
  };
  /** The font a cell's text is drawn in: its format's family when the app gave that font. */
  const face = (f: CellFormat | undefined, bold: boolean) => {
    const family = f?.fontFamily ? layout.fonts?.families?.get(familyKey(f.fontFamily)) : undefined;
    if (!family)
      return { font: bold ? boldFont : regular, name: bold ? 'F2' : 'F1', fake: bold && fakeBold };
    const font = bold ? (family.bold ?? family.regular) : family.regular;
    return { font, name: resource(font), fake: bold && !family.bold };
  };

  // ---- paginate: the header repeats, the title takes room on the first page only
  const top = pageH - margin;
  const bottom = margin + footerH;
  const headH = table.header.length * rowH;
  const pages: number[][] = [];
  let current: number[] = [];
  let room = top - bottom - titleH - headH;
  table.rows.forEach((_, i) => {
    if (room < rowH && current.length) {
      pages.push(current);
      current = [];
      room = top - bottom - headH;
    }
    current.push(i);
    room -= rowH;
  });
  pages.push(current);

  // ---- draw
  const text = (
    font: PdfFont,
    name: string,
    fake: boolean,
    size: number,
    s: string,
    x: number,
    y: number,
    italic = false,
  ) => {
    // italic: the text slanted by its matrix, as no oblique font is embedded
    const at = italic ? `1 0 0.21 1 ${num(x)} ${num(y)} Tm` : `${num(x)} ${num(y)} Td`;
    const t = `BT /${name} ${num(size)} Tf ${at} ${font.encode(s)} Tj ET\n`;
    return fake ? `q 0 G ${num(size * 0.04)} w 2 Tr ${t}Q\n` : t;
  };
  const cellText = (
    s: string,
    bold: boolean,
    x: number,
    w: number,
    yBottom: number,
    align: 'left' | 'right' | 'center',
    indent = 0,
    f?: CellFormat,
  ) => {
    if (!s) return '';
    const { font, name, fake } = face(f, bold);
    // a cell's own size, at most what the row holds
    const size = f?.fontSize ? Math.min(f.fontSize, rowH * 0.8) : fs;
    const inner = w - 2 * padX - indent;
    const fitted = fitText(font, s, size, inner);
    if (!fitted) return '';
    const tw = font.width(fitted, size);
    const tx =
      align === 'right'
        ? x + w - padX - tw
        : align === 'center'
          ? x + (w - tw) / 2
          : x + padX + indent;
    // baseline so that capitals sit in the middle of the row
    const ty = yBottom + rowH / 2 - size * 0.35;
    const color = pdfColor(f?.color);
    let out = text(font, name, fake, size, fitted, tx, ty, !!f?.italic);
    if (f?.underline)
      out += `${num(size * 0.06)} w ${num(tx)} ${num(ty - size * 0.12)} m ${num(tx + tw)} ${num(ty - size * 0.12)} l S\n`;
    return color || f?.underline
      ? `q ${color ? `${color} rg ${color} RG ` : '0 G '}${out}Q\n`
      : out;
  };
  /**
   * The runs of a rich text cell on one line: each in its own font, size, color and lines
   * (its look over the cell's format `f`), cut with an ellipsis in the run that does not fit.
   */
  const cellRuns = (
    list: RichTextRun[],
    bold: boolean,
    x: number,
    w: number,
    yBottom: number,
    align: 'left' | 'right' | 'center',
    indent: number,
    f?: CellFormat,
  ) => {
    const inner = w - 2 * padX - indent;
    const pieces: Array<{
      text: string;
      width: number;
      size: number;
      look: CellFormat;
      strike: boolean;
      face: ReturnType<typeof face>;
    }> = [];
    let used = 0;
    for (const r of list) {
      const look: CellFormat = {
        ...f,
        bold: r.bold || f?.bold,
        italic: r.italic || f?.italic,
        underline: r.underline || f?.underline,
        color: r.color ?? f?.color,
        fontFamily: r.fontFamily ?? f?.fontFamily,
        fontSize: r.fontSize ?? f?.fontSize,
      };
      const fc = face(look, bold || !!look.bold);
      const size = look.fontSize ? Math.min(look.fontSize, rowH * 0.8) : fs;
      const whole = fc.font.width(r.text, size);
      const text = used + whole <= inner ? r.text : fitText(fc.font, r.text, size, inner - used);
      if (text) {
        const width = text === r.text ? whole : fc.font.width(text, size);
        pieces.push({ text, width, size, look, strike: !!r.strike, face: fc });
        used += width;
      }
      if (text !== r.text) break;
    }
    if (!pieces.length) return '';
    let tx =
      align === 'right'
        ? x + w - padX - used
        : align === 'center'
          ? x + (w - used) / 2
          : x + padX + indent;
    const big = Math.max(...pieces.map((p) => p.size));
    // one baseline for the line, set by its largest run
    const ty = yBottom + rowH / 2 - big * 0.35;
    let out = '';
    for (const p of pieces) {
      const { font, name, fake } = p.face;
      const color = pdfColor(p.look.color);
      let s = text(font, name, fake, p.size, p.text, tx, ty, !!p.look.italic);
      const line = (dy: number) =>
        `${num(p.size * 0.06)} w ${num(tx)} ${num(ty + dy)} m ${num(tx + p.width)} ${num(ty + dy)} l S\n`;
      if (p.look.underline) s += line(-p.size * 0.12);
      if (p.strike) s += line(p.size * 0.3);
      out +=
        color || p.look.underline || p.strike
          ? `q ${color ? `${color} rg ${color} RG ` : '0 G '}${s}Q\n`
          : s;
      tx += p.width;
    }
    return out;
  };
  /** A cell's fill and own borders (`setCellFormat`), over its box. */
  const cellLook = (f: CellFormat | undefined, x: number, y: number, w: number, h: number) => {
    if (!f) return '';
    let out = '';
    const fill = pdfColor(f.background);
    if (fill) out += `q ${fill} rg ${num(x)} ${num(y)} ${num(w)} ${num(h)} re f Q\n`;
    const sides = [
      [f.borderTop, x, y + h, x + w, y + h],
      [f.borderRight, x + w, y, x + w, y + h],
      [f.borderBottom, x, y, x + w, y],
      [f.borderLeft, x, y, x, y + h],
      [f.borderDiagonalDown, x, y + h, x + w, y],
      [f.borderDiagonalUp, x, y, x + w, y + h],
    ] as const;
    for (const [css, x0, y0, x1, y1] of sides) {
      const b = cssBorder(css);
      if (!b) continue;
      const dash = b.style === 'dashed' ? '[3 2] 0 d ' : b.style === 'dotted' ? '[1 1] 0 d ' : '';
      out +=
        `q ${pdfColor(b.color ?? '#000') ?? '0 0 0'} RG ${num(b.width * PX_TO_PT)} w ${dash}` +
        `${num(x0)} ${num(y0)} m ${num(x1)} ${num(y1)} l S Q\n`;
    }
    return out;
  };

  /**
   * A timeline cell's bar over its box: a bar half the row high (a summary's thinner and
   * dark), or a diamond for a milestone.
   */
  const barLook = (b: TimelineBar, x: number, y: number, w: number, h: number) => {
    const inner = w - 2 * padX;
    const mid = y + h / 2;
    const fill = b.summary
      ? '0.25 0.25 0.25'
      : (pdfColor(b.color ?? undefined) ?? pdfColor(TIMELINE_COLOR)!);
    const left = x + padX + b.from * inner;
    if (b.milestone) {
      const r = Math.min(h * 0.3, fs * 0.6);
      return (
        `q ${fill} rg ${num(left)} ${num(mid + r)} m ${num(left + r)} ${num(mid)} l ` +
        `${num(left)} ${num(mid - r)} l ${num(left - r)} ${num(mid)} l f Q\n`
      );
    }
    const bh = h * (b.summary ? 0.25 : 0.5);
    const bw = Math.max(0.75, (b.to - b.from) * inner);
    return `q ${fill} rg ${num(left)} ${num(mid - bh / 2)} ${num(bw)} ${num(bh)} re f Q\n`;
  };

  // ---- pictures: on pages of their own after the table, as wide as their size allows
  const gap = fs * 2;
  const placed: Array<Array<{ i: number; x: number; y: number; w: number; h: number }>> = [];
  if (layout.images?.length) {
    let page: (typeof placed)[number] = [];
    let y = top;
    layout.images.forEach((img, i) => {
      let w = Math.min(contentW, img.displayWidth * PX_TO_PT);
      let h = (w / img.displayWidth) * img.displayHeight;
      const room = top - bottom;
      if (h > room) {
        w *= room / h;
        h = room;
      }
      if (y - h < bottom && page.length) {
        placed.push(page);
        page = [];
        y = top;
      }
      page.push({ i, x: margin, y: y - h, w, h });
      y -= h + gap;
    });
    placed.push(page);
  }
  const pageCount = pages.length + placed.length;

  // link cells: the box of each on its page, made a link annotation below
  const links: Array<Array<{ x: number; y: number; w: number; h: number; url: string }>> = [];
  const contents = pages.map((rows, pageIndex) => {
    const pageLinks: (typeof links)[number] = (links[pageIndex] = []);
    let s = '0.6 G 0.5 w\n';
    let y = top;
    if (pageIndex === 0 && layout.title) {
      y -= titleSize;
      s += text(
        boldFont,
        'F2',
        fakeBold,
        titleSize,
        fitText(boldFont, layout.title, titleSize, contentW),
        margin,
        y,
      );
      y = top - titleH;
    }
    // header rows: shaded, bold, group headers spanning their columns
    table.header.forEach((row, level) => {
      y -= rowH;
      const last = level === table.header.length - 1;
      let col = 0;
      for (const h of row) {
        const span = h.span ?? 1;
        const x = colX[col];
        const w = colW.slice(col, col + span).reduce((a, b) => a + b, 0);
        s += `0.93 g ${num(x)} ${num(y)} ${num(w)} ${num(rowH)} re B 0 g\n`;
        const align = last && span === 1 ? table.columns[col].align : 'center';
        s += cellText(h.text, true, x, w, y, align);
        col += span;
      }
    });
    rows.forEach((i, pos) => {
      const r = table.rows[i];
      y -= rowH;
      const bold = r.kind !== 'data';
      if (r.kind === 'group')
        s += `0.96 g ${num(margin)} ${num(y)} ${num(contentW)} ${num(rowH)} re f 0 g\n`;
      r.cells.forEach((cell, k) => {
        // a row span is one box over its rows on this page; a span cut by a page break
        // starts again, with its text, at the top of the next page
        if (cell.spanned && pos > 0) return;
        let c = cell;
        for (let j = i; c.spanned && j > 0;) c = table.rows[--j].cells[k];
        let n = 1;
        if (c.rowSpan || cell.spanned)
          while (pos + n < rows.length && table.rows[rows[pos + n]].cells[k]?.spanned) n++;
        const bottom = y - (n - 1) * rowH;
        // a link without a color of its own is blue and underlined, as in a browser
        const f = c.link ? { ...LINK_LOOK, ...c.format } : c.format;
        if (c.link) pageLinks.push({ x: colX[k], y: bottom, w: colW[k], h: n * rowH, url: c.link });
        if (f?.background)
          s += cellLook({ background: f.background }, colX[k], bottom, colW[k], n * rowH);
        s += `${num(colX[k])} ${num(bottom)} ${num(colW[k])} ${num(n * rowH)} re S\n`;
        if (f) s += cellLook({ ...f, background: undefined }, colX[k], bottom, colW[k], n * rowH);
        // a timeline cell draws its bar, not its dates
        if (c.bar) {
          s += barLook(c.bar, colX[k], bottom, colW[k], n * rowH);
          return;
        }
        const indent = c.indent ? c.indent * PX_TO_PT : 0;
        const mid = y - ((n - 1) * rowH) / 2;
        const align = f?.align ?? table.columns[k].align;
        s += c.runs?.length
          ? cellRuns(c.runs, bold, colX[k], colW[k], mid, align, indent, f)
          : cellText(c.text, bold || !!f?.bold, colX[k], colW[k], mid, align, indent, f);
      });
      if (r.kind === 'total')
        s += `q 0 G 1 w ${num(margin)} ${num(y + rowH)} m ${num(margin + contentW)} ${num(y + rowH)} l S Q\n`;
    });
    if (layout.pageLabel) {
      const label = layout.pageLabel(pageIndex + 1, pageCount);
      const lw = regular.width(label, fs);
      s += text(regular, 'F1', false, fs, label, (pageW - lw) / 2, margin);
    }
    return s;
  });

  // ---- objects
  const doc = new PdfDocument(layout.compress);
  const catalog = doc.alloc();
  const pagesId = doc.alloc();
  const info = doc.add(
    `<< /Producer (gridnova)${layout.title ? ` /Title ${textString(layout.title)}` : ''} >>`,
  );
  const fontIds = writeFonts(doc, regular, boldFont);
  // the named families drawn: on every page's resources, like F1 and F2
  const families = extra
    .map(
      (f, i) =>
        ` /F${i + 3} ${f instanceof EmbeddedFont ? writeEmbedded(doc, f) : doc.add((f as StandardFont).object())} 0 R`,
    )
    .join('');
  const page = (content: string, xobjects = '', annots = '') =>
    doc.add(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${num(pageW)} ${num(pageH)}] ` +
        annots +
        `/Resources << /Font << /F1 ${fontIds[0]} 0 R /F2 ${fontIds[1]} 0 R${families} >>${xobjects} >> ` +
        `/Contents ${doc.stream('', content)} 0 R >>`,
    );
  const kids = contents.map((c, k) => {
    const ids = (links[k] ?? []).map((l) =>
      doc.add(
        `<< /Type /Annot /Subtype /Link /Rect [${[l.x, l.y, l.x + l.w, l.y + l.h].map(num).join(' ')}] ` +
          `/Border [0 0 0] /A << /S /URI /URI ${uriString(l.url)} >> >>`,
      ),
    );
    return page(c, '', ids.length ? `/Annots [${ids.map((id) => `${id} 0 R`).join(' ')}] ` : '');
  });
  // image XObjects, then their pages
  const imageIds = (layout.images ?? []).map((img) =>
    doc.stream(
      `/Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8`,
      img.rgb,
    ),
  );
  placed.forEach((list, k) => {
    let s = '';
    for (const p of list)
      s += `q ${num(p.w)} 0 0 ${num(p.h)} ${num(p.x)} ${num(p.y)} cm /Im${p.i + 1} Do Q\n`;
    if (layout.pageLabel) {
      const label = layout.pageLabel(pages.length + k + 1, pageCount);
      s += text(regular, 'F1', false, fs, label, (pageW - regular.width(label, fs)) / 2, margin);
    }
    const names = list.map((p) => `/Im${p.i + 1} ${imageIds[p.i]} 0 R`).join(' ');
    kids.push(page(s, ` /XObject << ${names} >>`));
  });
  doc.set(catalog, `<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  doc.set(
    pagesId,
    `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`,
  );
  return doc.bytes(catalog, info);
}

/** Font objects for F1 and F2 (the same object when bold has no font of its own). */
function writeFonts(doc: PdfDocument, regular: PdfFont, bold: PdfFont): [number, number] {
  const write = (f: PdfFont) =>
    f instanceof EmbeddedFont ? writeEmbedded(doc, f) : doc.add((f as StandardFont).object());
  const r = write(regular);
  return [r, bold === regular ? r : write(bold)];
}

/**
 * Type0 font over a CIDFontType2 with widths and ToUnicode, and the TrueType file: the subset
 * of the glyphs used, or the whole file.
 */
function writeEmbedded(doc: PdfDocument, font: EmbeddedFont): number {
  const { ttf, used } = font;
  const k = 1000 / ttf.unitsPerEm;
  const subset = font.subset ? subsetTrueType(ttf, font.glyphOf) : undefined;
  // a subset font is named with a tag of six capitals and a plus sign (PDF 1.7, 9.6.4)
  const name = subset ? `${subsetTag(font.glyphOf)}+${ttf.postScriptName}` : ttf.postScriptName;
  const data = subset ?? ttf.data;

  const file = doc.stream(`/Length1 ${data.length}`, data);
  let flags = 4; // symbolic: glyphs are addressed by id, not by a standard encoding
  if (ttf.fixedPitch) flags |= 1;
  if (ttf.italicAngle) flags |= 64;
  const descriptor = doc.add(
    `<< /Type /FontDescriptor /FontName /${name} /Flags ${flags} ` +
      `/FontBBox [${ttf.bbox.map((v) => Math.round(v * k)).join(' ')}] ` +
      `/ItalicAngle ${num(ttf.italicAngle)} /Ascent ${Math.round(ttf.ascent * k)} ` +
      `/Descent ${Math.round(ttf.descent * k)} /CapHeight ${Math.round(ttf.capHeight * k)} ` +
      `/StemV 80 /FontFile2 ${file} 0 R >>`,
  );

  // widths of the glyphs used, consecutive ids grouped: [first [w w w] first [w] ...]
  const gids = [...used.keys()].sort((a, b) => a - b);
  let w = '';
  for (let i = 0; i < gids.length;) {
    let j = i;
    while (j + 1 < gids.length && gids[j + 1] === gids[j] + 1) j++;
    const ws = gids.slice(i, j + 1).map((g) => Math.round(font.advanceOf(g) * k));
    w += `${gids[i]} [${ws.join(' ')}] `;
    i = j + 1;
  }
  const cid = doc.add(
    `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} ` +
      `/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> ` +
      `/FontDescriptor ${descriptor} 0 R /DW 1000 /W [${w.trim()}] /CIDToGIDMap /Identity >>`,
  );
  const toUnicode = doc.stream('', toUnicodeCMap(used));
  return doc.add(
    `<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H ` +
      `/DescendantFonts [${cid} 0 R] /ToUnicode ${toUnicode} 0 R >>`,
  );
}

/** Six capital letters from the glyph list, so different subsets of a font get different names. */
function subsetTag(glyphs: number[]): string {
  let h = 2166136261;
  for (const g of glyphs) h = Math.imul(h ^ g, 16777619) >>> 0;
  let tag = '';
  for (let i = 0; i < 6; i++) {
    tag += String.fromCharCode(65 + (h % 26));
    h = Math.floor(h / 26) + i * 7919;
  }
  return tag;
}

/** CMap from glyph ids back to Unicode, so text copied from the PDF is right. */
export function toUnicodeCMap(used: Map<number, number>): string {
  const hex4 = (n: number) => n.toString(16).padStart(4, '0').toUpperCase();
  const utf16 = (cp: number) => {
    if (cp < 0x10000) return hex4(cp);
    const v = cp - 0x10000;
    return hex4(0xd800 + (v >> 10)) + hex4(0xdc00 + (v & 0x3ff));
  };
  const entries = [...used].sort((a, b) => a[0] - b[0]);
  let body = '';
  // at most 100 entries per bfchar block
  for (let i = 0; i < entries.length; i += 100) {
    const block = entries.slice(i, i + 100);
    body += `${block.length} beginbfchar\n`;
    for (const [g, cp] of block) body += `<${hex4(g)}> <${utf16(cp)}>\n`;
    body += 'endbfchar\n';
  }
  return (
    '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n' +
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n' +
    '/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n' +
    '1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n' +
    body +
    'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend'
  );
}
