/**
 * A small DEFLATE compressor (RFC 1951) with no dependencies: LZ77 over a 32 KB window with
 * hash chains and one step of lazy matching, then one dynamic Huffman block per 32K symbols.
 * Used for PDF streams (`zlib()`, FlateDecode) and the parts of a `.docx` (`deflateRaw()`).
 * Compresses about as well as zlib level 6 on text and font files; it is not a decoder.
 */

const LEN_BASE = [
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131,
  163, 195, 227, 258,
];
const LEN_EXTRA = [
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
];
const DIST_BASE = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049,
  3073, 4097, 6145, 8193, 12289, 16385, 24577,
];
const DIST_EXTRA = [
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13,
];
/** Order in which the code length code lengths are sent. */
const CL_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

const WINDOW = 32768;
const MIN_MATCH = 3;
const MAX_MATCH = 258;
const HASH_BITS = 15;
const MAX_CHAIN = 128;
const NICE_MATCH = 128;
const BLOCK_SYMBOLS = 32768;

let lenCode: Uint8Array | undefined; // length 3..258 → index into LEN_BASE
let distCode: Uint8Array | undefined; // distance 1..32768 → index into DIST_BASE

function tables(): void {
  if (lenCode) return;
  lenCode = new Uint8Array(MAX_MATCH + 1);
  for (let i = 0; i < LEN_BASE.length; i++) {
    const end = i + 1 < LEN_BASE.length ? LEN_BASE[i + 1] : MAX_MATCH + 1;
    for (let l = LEN_BASE[i]; l < end; l++) lenCode[l] = i;
  }
  lenCode[MAX_MATCH] = 28;
  distCode = new Uint8Array(WINDOW + 1);
  for (let i = 0; i < DIST_BASE.length; i++) {
    const end = i + 1 < DIST_BASE.length ? DIST_BASE[i + 1] : WINDOW + 1;
    for (let d = DIST_BASE[i]; d < end; d++) distCode[d] = i;
  }
}

/** Writes bits least significant first, as DEFLATE wants. */
class BitWriter {
  private buf = new Uint8Array(1 << 16);
  private len = 0;
  private acc = 0;
  private n = 0;

  private byte(b: number): void {
    if (this.len === this.buf.length) {
      const next = new Uint8Array(this.buf.length * 2);
      next.set(this.buf);
      this.buf = next;
    }
    this.buf[this.len++] = b;
  }

  bits(value: number, count: number): void {
    this.acc |= value << this.n;
    this.n += count;
    while (this.n >= 8) {
      this.byte(this.acc & 0xff);
      this.acc >>>= 8;
      this.n -= 8;
    }
  }

  align(): void {
    if (this.n > 0) this.bits(0, 8 - this.n);
  }

  bytes(data: Uint8Array): void {
    for (let i = 0; i < data.length; i++) this.byte(data[i]);
  }

  result(): Uint8Array {
    this.align();
    return this.buf.slice(0, this.len);
  }
}

/**
 * Huffman code lengths for `freq`, none longer than `limit`. Two symbols at least get a code,
 * so the code is complete (some decoders reject a one-code tree).
 */
export function codeLengths(freq: ArrayLike<number>, limit: number): number[] {
  const n = freq.length;
  const f = Array.from(freq);
  let used = f.reduce((c, v) => c + (v > 0 ? 1 : 0), 0);
  for (let i = 0; used < 2 && i < n; i++)
    if (!f[i]) {
      f[i] = 1;
      used++;
    }
  for (;;) {
    const lengths = huffman(f);
    if (Math.max(...lengths) <= limit) return lengths;
    // too deep: flatten the frequencies and try again
    for (let i = 0; i < n; i++) if (f[i]) f[i] = Math.max(1, f[i] >> 1);
  }
}

/** Plain Huffman code lengths (unlimited depth). */
function huffman(freq: number[]): number[] {
  type Node = { w: number; sym: number; left?: Node; right?: Node };
  const leaves: Node[] = [];
  freq.forEach((w, sym) => {
    if (w > 0) leaves.push({ w, sym });
  });
  leaves.sort((a, b) => a.w - b.w || a.sym - b.sym);
  // two queues: sorted leaves and the merged nodes, which come out in order too
  const merged: Node[] = [];
  let li = 0;
  let mi = 0;
  const take = (): Node =>
    mi >= merged.length || (li < leaves.length && leaves[li].w <= merged[mi].w)
      ? leaves[li++]
      : merged[mi++];
  while (leaves.length - li + merged.length - mi > 1) {
    const a = take();
    const b = take();
    merged.push({ w: a.w + b.w, sym: -1, left: a, right: b });
  }
  const lengths = new Array<number>(freq.length).fill(0);
  const root = merged.length ? merged[merged.length - 1] : leaves[0];
  const walk = (node: Node, depth: number) => {
    if (node.sym >= 0) lengths[node.sym] = Math.max(1, depth);
    else {
      walk(node.left!, depth + 1);
      walk(node.right!, depth + 1);
    }
  };
  if (root) walk(root, 0);
  return lengths;
}

/** Canonical codes for the lengths (RFC 1951, 3.2.2), bit-reversed for `BitWriter.bits`. */
function canonical(lengths: number[]): number[] {
  const max = Math.max(0, ...lengths);
  const count = new Array<number>(max + 1).fill(0);
  for (const l of lengths) if (l) count[l]++;
  const next = new Array<number>(max + 2).fill(0);
  let code = 0;
  for (let bits = 1; bits <= max; bits++) {
    code = (code + count[bits - 1]) << 1;
    next[bits] = code;
  }
  return lengths.map((l) => {
    if (!l) return 0;
    const code = next[l]++;
    let rev = 0;
    for (let i = 0; i < l; i++) rev = (rev << 1) | ((code >> i) & 1);
    return rev;
  });
}

/** The code length sequence run-length encoded with symbols 16, 17 and 18. */
function runLengths(lengths: number[]): Array<[number, number]> {
  const out: Array<[sym: number, extra: number]> = [];
  for (let i = 0; i < lengths.length;) {
    const l = lengths[i];
    let run = 1;
    while (i + run < lengths.length && lengths[i + run] === l) run++;
    i += run;
    if (l === 0) {
      while (run >= 11) {
        const r = Math.min(run, 138);
        out.push([18, r - 11]);
        run -= r;
      }
      if (run >= 3) {
        out.push([17, run - 3]);
        run = 0;
      }
      while (run-- > 0) out.push([0, 0]);
    } else {
      out.push([l, 0]);
      run--;
      while (run >= 3) {
        const r = Math.min(run, 6);
        out.push([16, r - 3]);
        run -= r;
      }
      while (run-- > 0) out.push([l, 0]);
    }
  }
  return out;
}

/** Writes one dynamic Huffman block of the symbols `lens[0..n)` / `vals[0..n)`. */
function writeBlock(
  w: BitWriter,
  lens: Uint16Array,
  vals: Uint16Array,
  n: number,
  final: boolean,
): void {
  const lc = lenCode!;
  const dc = distCode!;
  const litFreq = new Uint32Array(286);
  const distFreq = new Uint32Array(30);
  for (let i = 0; i < n; i++) {
    if (lens[i] === 0) litFreq[vals[i]]++;
    else {
      litFreq[257 + lc[lens[i]]]++;
      distFreq[dc[vals[i]]]++;
    }
  }
  litFreq[256] = 1;
  const litLen = codeLengths(litFreq, 15);
  const distLen = codeLengths(distFreq, 15);
  let hlit = 286;
  while (hlit > 257 && !litLen[hlit - 1]) hlit--;
  let hdist = 30;
  while (hdist > 1 && !distLen[hdist - 1]) hdist--;

  const rle = runLengths([...litLen.slice(0, hlit), ...distLen.slice(0, hdist)]);
  const clFreq = new Array<number>(19).fill(0);
  for (const [s] of rle) clFreq[s]++;
  const clLen = codeLengths(clFreq, 7);
  let hclen = 19;
  while (hclen > 4 && !clLen[CL_ORDER[hclen - 1]]) hclen--;

  const litCode = canonical(litLen);
  const distCodes = canonical(distLen);
  const clCode = canonical(clLen);

  w.bits(final ? 1 : 0, 1);
  w.bits(2, 2); // dynamic Huffman
  w.bits(hlit - 257, 5);
  w.bits(hdist - 1, 5);
  w.bits(hclen - 4, 4);
  for (let i = 0; i < hclen; i++) w.bits(clLen[CL_ORDER[i]], 3);
  for (const [s, extra] of rle) {
    w.bits(clCode[s], clLen[s]);
    if (s === 16) w.bits(extra, 2);
    else if (s === 17) w.bits(extra, 3);
    else if (s === 18) w.bits(extra, 7);
  }
  for (let i = 0; i < n; i++) {
    const len = lens[i];
    if (len === 0) {
      w.bits(litCode[vals[i]], litLen[vals[i]]);
      continue;
    }
    const li = lc[len];
    w.bits(litCode[257 + li], litLen[257 + li]);
    if (LEN_EXTRA[li]) w.bits(len - LEN_BASE[li], LEN_EXTRA[li]);
    const di = dc[vals[i]];
    w.bits(distCodes[di], distLen[di]);
    if (DIST_EXTRA[di]) w.bits(vals[i] - DIST_BASE[di], DIST_EXTRA[di]);
  }
  w.bits(litCode[256], litLen[256]);
}

/** Raw DEFLATE data (no header), as a ZIP entry with method 8 holds it. */
export function deflateRaw(data: Uint8Array): Uint8Array {
  tables();
  const w = new BitWriter();
  if (data.length === 0) {
    // one final fixed-Huffman block holding only the end code
    w.bits(1, 1);
    w.bits(1, 2);
    w.bits(0, 7);
    return w.result();
  }
  const head = new Int32Array(1 << HASH_BITS).fill(-1);
  const prev = new Int32Array(WINDOW);
  const lens = new Uint16Array(BLOCK_SYMBOLS);
  const vals = new Uint16Array(BLOCK_SYMBOLS);
  let n = 0;
  const end = data.length;
  const hash = (p: number) =>
    (((data[p] << 10) ^ (data[p + 1] << 5) ^ data[p + 2]) * 0x9e3779b1) >>> (32 - HASH_BITS);
  const insert = (p: number) => {
    if (p + MIN_MATCH > end) return;
    const h = hash(p);
    prev[p & (WINDOW - 1)] = head[h];
    head[h] = p;
  };
  /** Longest earlier match at `p`, as [length, distance]; length 0 when none. */
  const longest = (p: number): [number, number] => {
    if (p + MIN_MATCH > end) return [0, 0];
    let cand = head[hash(p)];
    const max = Math.min(MAX_MATCH, end - p);
    let best = 0;
    let dist = 0;
    for (let chain = 0; cand >= 0 && p - cand <= WINDOW && chain < MAX_CHAIN; chain++) {
      if (data[cand + best] === data[p + best]) {
        let l = 0;
        while (l < max && data[cand + l] === data[p + l]) l++;
        if (l > best) {
          best = l;
          dist = p - cand;
          if (l >= NICE_MATCH || l === max) break;
        }
      }
      const next = prev[cand & (WINDOW - 1)];
      if (next >= cand) break; // a slot reused by a newer position
      cand = next;
    }
    return best >= MIN_MATCH ? [best, dist] : [0, 0];
  };
  const flush = (final: boolean) => {
    writeBlock(w, lens, vals, n, final);
    n = 0;
  };
  const emit = (len: number, val: number) => {
    lens[n] = len;
    vals[n] = val;
    if (++n === BLOCK_SYMBOLS) flush(false);
  };

  let p = 0;
  let pending: [number, number] | undefined;
  while (p < end) {
    const match = pending ?? longest(p);
    pending = undefined;
    if (match[0] && p + 1 < end) {
      // lazy: a longer match one byte later wins over this one
      insert(p);
      const next = longest(p + 1);
      if (next[0] > match[0]) {
        emit(0, data[p]);
        p++;
        pending = next;
        continue;
      }
      emit(match[0], match[1]);
      for (let k = 1; k < match[0]; k++) insert(p + k);
      p += match[0];
      continue;
    }
    if (match[0]) {
      emit(match[0], match[1]);
      for (let k = 0; k < match[0]; k++) insert(p + k);
      p += match[0];
      continue;
    }
    insert(p);
    emit(0, data[p]);
    p++;
  }
  flush(true);
  return w.result();
}

/** Adler-32 checksum, the zlib trailer. */
export function adler32(data: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < data.length;) {
    const stop = Math.min(i + 5552, data.length);
    for (; i < stop; i++) {
      a += data[i];
      b += a;
    }
    a %= 65521;
    b %= 65521;
  }
  return ((b << 16) | a) >>> 0;
}

/** zlib format (RFC 1950): what a PDF `/FlateDecode` stream holds. */
export function zlib(data: Uint8Array): Uint8Array {
  const body = deflateRaw(data);
  const out = new Uint8Array(body.length + 6);
  out[0] = 0x78; // deflate, 32K window
  out[1] = 0x9c; // default level, header check bits
  out.set(body, 2);
  const sum = adler32(data);
  out[out.length - 4] = sum >>> 24;
  out[out.length - 3] = (sum >>> 16) & 0xff;
  out[out.length - 2] = (sum >>> 8) & 0xff;
  out[out.length - 1] = sum & 0xff;
  return out;
}
