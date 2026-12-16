/**
 * TrueType subsetting: a new font file holding only the glyphs a document draws, renumbered
 * from 0 in the order given, plus the glyphs that composite glyphs are built from. The tables
 * a PDF viewer needs are kept (outlines, metrics, hinting programs); names and the character
 * map are not, because a PDF addresses the glyphs by id and carries its own ToUnicode map.
 */
import type { TrueTypeFont } from './ttf';

/** Tables copied unchanged when the font has them: hinting programs and OS/2 metrics. */
const COPIED = ['OS/2', 'cvt ', 'fpgm', 'prep'];

// composite glyph flags
const ARG_WORDS = 0x0001;
const HAS_SCALE = 0x0008;
const MORE_COMPONENTS = 0x0020;
const XY_SCALE = 0x0040;
const TWO_BY_TWO = 0x0080;

/**
 * The subset font of `glyphs` (original glyph ids; the position in the list is the new id,
 * so `glyphs[0]` should be 0, `.notdef`). `undefined` when the font has no `glyf` outlines
 * to copy, and the whole file has to be embedded instead.
 */
export function subsetTrueType(ttf: TrueTypeFont, glyphs: number[]): Uint8Array | undefined {
  const t = ttf.tables;
  if (!t.glyf || !t.loca || !t.head || !t.hhea || !t.maxp || !t.hmtx) return undefined;
  const src = ttf.data;
  const view = new DataView(src.buffer, src.byteOffset, src.byteLength);
  const u16 = (p: number) => view.getUint16(p);
  const i16 = (p: number) => view.getInt16(p);
  const u32 = (p: number) => view.getUint32(p);

  const longLoca = i16(t.head.offset + 50) === 1;
  const loca = t.loca.offset;
  const glyf = t.glyf.offset;
  const at = (g: number) => (longLoca ? u32(loca + g * 4) : u16(loca + g * 2) * 2);
  /** Byte range of a glyph's outline; empty for missing ids and blank glyphs. */
  const range = (g: number): [number, number] => {
    if (g < 0 || g >= ttf.numGlyphs) return [0, 0];
    const start = at(g);
    const end = at(g + 1);
    return end > start ? [glyf + start, glyf + end] : [0, 0];
  };
  /** Positions of the component glyph ids inside a composite glyph. */
  const components = (start: number, end: number): number[] => {
    const out: number[] = [];
    if (end - start < 10 || i16(start) >= 0) return out;
    let p = start + 10;
    for (;;) {
      const flags = u16(p);
      out.push(p + 2);
      p += 4 + (flags & ARG_WORDS ? 4 : 2);
      if (flags & HAS_SCALE) p += 2;
      else if (flags & XY_SCALE) p += 4;
      else if (flags & TWO_BY_TWO) p += 8;
      if (!(flags & MORE_COMPONENTS) || p >= end) return out;
    }
  };

  // the glyphs asked for, then the components they need, each once
  const order = [...glyphs];
  const newId = new Map<number, number>();
  order.forEach((g, i) => {
    if (!newId.has(g)) newId.set(g, i);
  });
  for (let i = 0; i < order.length; i++) {
    const [s, e] = range(order[i]);
    for (const p of components(s, e)) {
      const g = u16(p);
      if (!newId.has(g)) {
        newId.set(g, order.length);
        order.push(g);
      }
    }
  }
  const n = order.length;

  // glyf and a long loca
  const parts: Uint8Array[] = [];
  const offsets = new Uint32Array(n + 1);
  let size = 0;
  order.forEach((g, i) => {
    offsets[i] = size;
    const [s, e] = range(g);
    if (e <= s) return;
    const copy = src.slice(s, e);
    const cv = new DataView(copy.buffer);
    for (const p of components(s, e)) cv.setUint16(p - s, newId.get(u16(p))!);
    const padded = (copy.length + 3) & ~3;
    const out = new Uint8Array(padded);
    out.set(copy);
    parts.push(out);
    size += padded;
  });
  offsets[n] = size;
  const glyfOut = concat(parts, size);
  const locaOut = new Uint8Array((n + 1) * 4);
  const lv = new DataView(locaOut.buffer);
  offsets.forEach((o, i) => lv.setUint32(i * 4, o));

  // hmtx: an advance and a left side bearing for every glyph
  const hhea = t.hhea.offset;
  const metrics = u16(hhea + 34);
  const hmtx = t.hmtx.offset;
  const hmtxOut = new Uint8Array(n * 4);
  const hv = new DataView(hmtxOut.buffer);
  order.forEach((g, i) => {
    const inRange = g < ttf.numGlyphs;
    const advance = metrics ? u16(hmtx + Math.min(g, metrics - 1) * 4) : 0;
    const lsb = !inRange
      ? 0
      : g < metrics
        ? i16(hmtx + g * 4 + 2)
        : i16(hmtx + metrics * 4 + (g - metrics) * 2);
    hv.setUint16(i * 4, advance);
    hv.setInt16(i * 4 + 2, lsb);
  });

  const table = (tag: string) => src.slice(t[tag].offset, t[tag].offset + t[tag].length);
  const head = table('head');
  const headView = new DataView(head.buffer);
  headView.setUint32(8, 0); // checkSumAdjustment, set below
  headView.setInt16(50, 1); // long loca
  const hheaOut = table('hhea');
  new DataView(hheaOut.buffer).setUint16(34, n);
  const maxp = table('maxp');
  new DataView(maxp.buffer).setUint16(4, n);

  const out: Record<string, Uint8Array> = {
    cmap: EMPTY_CMAP,
    glyf: glyfOut,
    head,
    hhea: hheaOut,
    hmtx: hmtxOut,
    loca: locaOut,
    maxp,
  };
  if (t.post && t.post.length >= 32) {
    // version 3: no glyph names
    const post = table('post').slice(0, 32);
    new DataView(post.buffer).setUint32(0, 0x00030000);
    out.post = post;
  }
  for (const tag of COPIED) if (t[tag]) out[tag] = table(tag);

  const file = writeFont(out);
  // checkSumAdjustment makes the whole file sum to 0xB1B0AFBA
  const headAt = tableOffset(file, 'head');
  new DataView(file.buffer).setUint32(headAt + 8, (0xb1b0afba - checksum(file)) >>> 0);
  return file;
}

/** A cmap with one format 4 subtable that maps nothing: some tools want the table present. */
const EMPTY_CMAP = new Uint8Array([
  0, 0, 0, 1, 0, 3, 0, 1, 0, 0, 0, 12,
  // format 4, length 24, language 0, segCountX2 2, searchRange 2, entrySelector 0, rangeShift 0
  0, 4, 0, 24, 0, 0, 0, 2, 0, 2, 0, 0, 0, 0,
  // endCode 0xFFFF, reserved, startCode 0xFFFF, idDelta 1, idRangeOffset 0
  0xff, 0xff, 0, 0, 0xff, 0xff, 0, 1, 0, 0,
]);

function concat(parts: Uint8Array[], size: number): Uint8Array {
  const out = new Uint8Array(size);
  let p = 0;
  for (const b of parts) {
    out.set(b, p);
    p += b.length;
  }
  return out;
}

/** Sum of the big-endian 32-bit words, the last one padded with zeros. */
function checksum(data: Uint8Array, start = 0, length = data.length - start): number {
  let sum = 0;
  for (let i = 0; i < length; i += 4) {
    const b = (k: number) => (i + k < length ? data[start + i + k] : 0);
    sum = (sum + ((b(0) << 24) | (b(1) << 16) | (b(2) << 8) | b(3))) >>> 0;
  }
  return sum;
}

/** Writes a TrueType file with its table directory, tags sorted, tables 4-byte aligned. */
function writeFont(tables: Record<string, Uint8Array>): Uint8Array {
  const tags = Object.keys(tables).sort();
  const count = tags.length;
  let size = 12 + count * 16;
  for (const tag of tags) size += (tables[tag].length + 3) & ~3;
  const out = new Uint8Array(size);
  const v = new DataView(out.buffer);
  const pow = 2 ** Math.floor(Math.log2(count));
  v.setUint32(0, 0x00010000);
  v.setUint16(4, count);
  v.setUint16(6, pow * 16);
  v.setUint16(8, Math.log2(pow));
  v.setUint16(10, count * 16 - pow * 16);
  let offset = 12 + count * 16;
  tags.forEach((tag, i) => {
    const data = tables[tag];
    const d = 12 + i * 16;
    for (let k = 0; k < 4; k++) out[d + k] = tag.charCodeAt(k);
    v.setUint32(d + 4, checksum(data));
    v.setUint32(d + 8, offset);
    v.setUint32(d + 12, data.length);
    out.set(data, offset);
    offset += (data.length + 3) & ~3;
  });
  return out;
}

function tableOffset(file: Uint8Array, tag: string): number {
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const count = v.getUint16(4);
  for (let i = 0; i < count; i++) {
    const d = 12 + i * 16;
    if (String.fromCharCode(file[d], file[d + 1], file[d + 2], file[d + 3]) === tag)
      return v.getUint32(d + 8);
  }
  return -1;
}
