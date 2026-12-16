/**
 * The parts of a TrueType font a PDF needs: the character to glyph map (cmap formats 4 and
 * 12), glyph advances (hmtx) and the metrics of the font descriptor. Outlines are not read
 * here: `subsetTrueType` (subset.ts) copies the glyphs a document uses into a smaller font.
 */
export interface TrueTypeFont {
  /** The font file as given. */
  data: Uint8Array;
  /** PostScript name (name id 6), or a fallback. Safe to use as a PDF name. */
  postScriptName: string;
  unitsPerEm: number;
  ascent: number;
  descent: number;
  capHeight: number;
  bbox: [number, number, number, number];
  italicAngle: number;
  fixedPitch: boolean;
  numGlyphs: number;
  /** Where each table of the file is: tag → byte offset and length. */
  tables: Record<string, { offset: number; length: number }>;
  /** Glyph id of a Unicode code point; 0 (.notdef) when the font has none. */
  glyphId(cp: number): number;
  /** Advance width of a glyph in font units. */
  advance(gid: number): number;
}

export function parseTrueType(input: ArrayBuffer | Uint8Array): TrueTypeFont {
  const data = input instanceof Uint8Array ? input : new Uint8Array(input);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const u16 = (p: number) => view.getUint16(p);
  const i16 = (p: number) => view.getInt16(p);
  const u32 = (p: number) => view.getUint32(p);
  if (data.length < 12) throw new Error('Not a TrueType font: file too short');

  const tag = String.fromCharCode(data[0], data[1], data[2], data[3]);
  if (tag === 'OTTO')
    throw new Error(
      'CFF-based OpenType fonts (.otf) are not supported; use a TrueType (.ttf) font',
    );
  if (tag === 'ttcf') throw new Error('Font collections (.ttc) are not supported');
  if (u32(0) !== 0x00010000 && tag !== 'true') throw new Error('Not a TrueType font');

  const tables: Record<string, number> = {};
  const directory: Record<string, { offset: number; length: number }> = {};
  const numTables = u16(4);
  for (let i = 0; i < numTables; i++) {
    const p = 12 + i * 16;
    const name = String.fromCharCode(data[p], data[p + 1], data[p + 2], data[p + 3]);
    tables[name] = u32(p + 8);
    directory[name] = { offset: u32(p + 8), length: u32(p + 12) };
  }
  const need = (name: string) => {
    const at = tables[name];
    if (at === undefined) throw new Error(`TrueType font has no '${name}' table`);
    return at;
  };

  const head = need('head');
  const unitsPerEm = u16(head + 18) || 1000;
  const bbox: [number, number, number, number] = [
    i16(head + 36),
    i16(head + 38),
    i16(head + 40),
    i16(head + 42),
  ];
  const hhea = need('hhea');
  let ascent = i16(hhea + 4);
  let descent = i16(hhea + 6);
  const numberOfHMetrics = u16(hhea + 34);
  const numGlyphs = u16(need('maxp') + 4);
  const hmtx = need('hmtx');

  let capHeight = ascent;
  const os2 = tables['OS/2'];
  if (os2 !== undefined) {
    // typo metrics are what the font designer meant for line layout, when present
    const typoAscender = i16(os2 + 68);
    const typoDescender = i16(os2 + 70);
    if (typoAscender > 0) {
      ascent = typoAscender;
      descent = typoDescender;
    }
    if (u16(os2) >= 2) capHeight = i16(os2 + 88) || capHeight;
  }

  let italicAngle = 0;
  let fixedPitch = false;
  const post = tables.post;
  if (post !== undefined) {
    italicAngle = i16(post + 4) + u16(post + 6) / 65536;
    fixedPitch = u32(post + 12) !== 0;
  }

  const glyphId = readCmap(view, need('cmap'));
  const cache = new Map<number, number>();

  return {
    data,
    postScriptName: readPostScriptName(view, tables.name) ?? 'EmbeddedFont',
    unitsPerEm,
    ascent,
    descent,
    capHeight,
    bbox,
    italicAngle,
    fixedPitch,
    numGlyphs,
    tables: directory,
    glyphId(cp) {
      let g = cache.get(cp);
      if (g === undefined) {
        g = glyphId(cp);
        if (g >= numGlyphs) g = 0;
        cache.set(cp, g);
      }
      return g;
    },
    advance(gid) {
      if (numberOfHMetrics === 0) return 0;
      const i = Math.min(gid, numberOfHMetrics - 1);
      return u16(hmtx + i * 4);
    },
  };
}

/** Picks the best Unicode subtable: format 12 (full Unicode), else format 4 (BMP). */
function readCmap(view: DataView, cmap: number): (cp: number) => number {
  const u16 = (p: number) => view.getUint16(p);
  const u32 = (p: number) => view.getUint32(p);
  let best: { offset: number; format: number; score: number } | undefined;
  const n = u16(cmap + 2);
  for (let i = 0; i < n; i++) {
    const p = cmap + 4 + i * 8;
    const platform = u16(p);
    const encoding = u16(p + 2);
    const offset = cmap + u32(p + 4);
    const format = u16(offset);
    const unicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));
    if (!unicode) continue;
    const score = format === 12 ? 2 : format === 4 ? 1 : 0;
    if (score && (!best || score > best.score)) best = { offset, format, score };
  }
  if (!best) throw new Error('TrueType font has no Unicode cmap (format 4 or 12)');
  const o = best.offset;

  if (best.format === 12) {
    const groups = u32(o + 12);
    return (cp) => {
      let lo = 0;
      let hi = groups - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const g = o + 16 + mid * 12;
        if (cp < u32(g)) hi = mid - 1;
        else if (cp > u32(g + 4)) lo = mid + 1;
        else return u32(g + 8) + cp - u32(g);
      }
      return 0;
    };
  }

  const segX2 = u16(o + 6);
  const ends = o + 14;
  const starts = ends + segX2 + 2;
  const deltas = starts + segX2;
  const ranges = deltas + segX2;
  return (cp) => {
    if (cp > 0xffff) return 0;
    for (let i = 0; i < segX2; i += 2) {
      if (u16(ends + i) < cp) continue;
      const start = u16(starts + i);
      if (start > cp) return 0;
      const delta = u16(deltas + i);
      const range = u16(ranges + i);
      if (range === 0) return (cp + delta) & 0xffff;
      const g = u16(ranges + i + range + 2 * (cp - start));
      return g === 0 ? 0 : (g + delta) & 0xffff;
    }
    return 0;
  };
}

/** Name id 6, as stored for Windows (UTF-16BE) or Mac (Roman, read as ASCII). */
function readPostScriptName(view: DataView, name: number | undefined): string | undefined {
  if (name === undefined) return undefined;
  const u16 = (p: number) => view.getUint16(p);
  const count = u16(name + 2);
  const strings = name + u16(name + 4);
  for (let i = 0; i < count; i++) {
    const r = name + 6 + i * 12;
    if (u16(r + 6) !== 6) continue;
    const platform = u16(r);
    const length = u16(r + 8);
    const at = strings + u16(r + 10);
    let s = '';
    if (platform === 3 || platform === 0) {
      for (let k = 0; k + 1 < length; k += 2) s += String.fromCharCode(u16(at + k));
    } else {
      for (let k = 0; k < length; k++) s += String.fromCharCode(view.getUint8(at + k));
    }
    // PDF names may not hold spaces or delimiters
    s = s.replace(/[^\x21-\x7e]|[()<>[\]{}/%#]/g, '');
    if (s) return s;
  }
  return undefined;
}
