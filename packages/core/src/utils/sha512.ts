/**
 * SHA-512, synchronous and without dependencies, for the password hash of a protected sheet
 * (Excel writes SHA-512 with 100 000 rounds). `crypto.subtle` would do it, but only async.
 * Words are kept as two 32-bit halves (high, low).
 */

const PRIMES: number[] = [];
for (let n = 2; PRIMES.length < 80; n++) if (PRIMES.every((p) => n % p)) PRIMES.push(n);

/** The 64 bits after the point of the `k`-th root of `p`, worked out exactly. */
function rootBits(p: number, k: 2 | 3): bigint {
  const big = BigInt(k);
  const n = BigInt(p) << BigInt(64 * k);
  let x = BigInt(Math.floor(Math.pow(p, 1 / k) * 2 ** 32)) << 32n;
  for (let i = 0; i < 64; i++) {
    const next = k === 2 ? (x + n / x) >> 1n : (2n * x + n / (x * x)) / 3n;
    if (next === x) break;
    x = next;
  }
  while (x ** big > n) x--;
  while ((x + 1n) ** big <= n) x++;
  return x & ((1n << 64n) - 1n);
}

function halves(list: bigint[]): Uint32Array {
  const out = new Uint32Array(list.length * 2);
  list.forEach((v, i) => {
    out[i * 2] = Number(v >> 32n);
    out[i * 2 + 1] = Number(v & 0xffffffffn);
  });
  return out;
}

let K: Uint32Array | null = null;
let H0: Uint32Array | null = null;
/** The message schedule, reused by every block. */
const W = new Uint32Array(160);
const TWO32 = 2 ** 32;

/** The carry of a sum of a few 32-bit halves into the next half. */
const carry = (sum: number): number => (sum / TWO32) | 0;

/** Runs one block (its 16 words in `W[0..31]`) into the state `h`. */
function compress(h: Uint32Array): void {
  const k = K!;
  const w = W;
  for (let i = 16; i < 80; i++) {
    const xh = w[(i - 15) * 2];
    const xl = w[(i - 15) * 2 + 1];
    // σ0: rotations by 1 and 8, shift by 7
    const s0h = (((xh >>> 1) | (xl << 31)) ^ ((xh >>> 8) | (xl << 24)) ^ (xh >>> 7)) >>> 0;
    const s0l =
      (((xl >>> 1) | (xh << 31)) ^ ((xl >>> 8) | (xh << 24)) ^ ((xl >>> 7) | (xh << 25))) >>> 0;
    const yh = w[(i - 2) * 2];
    const yl = w[(i - 2) * 2 + 1];
    // σ1: rotations by 19 and 61, shift by 6
    const s1h = (((yh >>> 19) | (yl << 13)) ^ ((yl >>> 29) | (yh << 3)) ^ (yh >>> 6)) >>> 0;
    const s1l =
      (((yl >>> 19) | (yh << 13)) ^ ((yh >>> 29) | (yl << 3)) ^ ((yl >>> 6) | (yh << 26))) >>> 0;
    const lo = w[(i - 16) * 2 + 1] + s0l + w[(i - 7) * 2 + 1] + s1l;
    w[i * 2] = w[(i - 16) * 2] + s0h + w[(i - 7) * 2] + s1h + carry(lo);
    w[i * 2 + 1] = lo;
  }
  let ah = h[0],
    al = h[1],
    bh = h[2],
    bl = h[3],
    ch = h[4],
    cl = h[5],
    dh = h[6],
    dl = h[7],
    eh = h[8],
    el = h[9],
    fh = h[10],
    fl = h[11],
    gh = h[12],
    gl = h[13],
    hh = h[14],
    hl = h[15];
  for (let i = 0; i < 80; i++) {
    // Σ1: rotations by 14, 18 and 41
    const S1h =
      (((eh >>> 14) | (el << 18)) ^ ((eh >>> 18) | (el << 14)) ^ ((el >>> 9) | (eh << 23))) >>> 0;
    const S1l =
      (((el >>> 14) | (eh << 18)) ^ ((el >>> 18) | (eh << 14)) ^ ((eh >>> 9) | (el << 23))) >>> 0;
    const chh = ((eh & fh) ^ (~eh & gh)) >>> 0;
    const chl = ((el & fl) ^ (~el & gl)) >>> 0;
    const t1l = hl + S1l + chl + k[i * 2 + 1] + w[i * 2 + 1];
    const t1h = hh + S1h + chh + k[i * 2] + w[i * 2] + carry(t1l);
    // Σ0: rotations by 28, 34 and 39
    const S0h =
      (((ah >>> 28) | (al << 4)) ^ ((al >>> 2) | (ah << 30)) ^ ((al >>> 7) | (ah << 25))) >>> 0;
    const S0l =
      (((al >>> 28) | (ah << 4)) ^ ((ah >>> 2) | (al << 30)) ^ ((ah >>> 7) | (al << 25))) >>> 0;
    const mjh = ((ah & bh) ^ (ah & ch) ^ (bh & ch)) >>> 0;
    const mjl = ((al & bl) ^ (al & cl) ^ (bl & cl)) >>> 0;
    const t2l = S0l + mjl;
    const t2h = S0h + mjh + carry(t2l);
    hh = gh;
    hl = gl;
    gh = fh;
    gl = fl;
    fh = eh;
    fl = el;
    const nel = dl + (t1l >>> 0);
    eh = (dh + t1h + carry(nel)) >>> 0;
    el = nel >>> 0;
    dh = ch;
    dl = cl;
    ch = bh;
    cl = bl;
    bh = ah;
    bl = al;
    const nal = (t1l >>> 0) + (t2l >>> 0);
    ah = (t1h + t2h + carry(nal)) >>> 0;
    al = nal >>> 0;
  }
  const add = (i: number, hi: number, lo: number) => {
    const sum = h[i + 1] + lo;
    h[i] = h[i] + hi + carry(sum);
    h[i + 1] = sum;
  };
  add(0, ah, al);
  add(2, bh, bl);
  add(4, ch, cl);
  add(6, dh, dl);
  add(8, eh, el);
  add(10, fh, fl);
  add(12, gh, gl);
  add(14, hh, hl);
}

function start(): Uint32Array {
  if (!K || !H0) {
    K = halves(PRIMES.map((p) => rootBits(p, 3)));
    H0 = halves(PRIMES.slice(0, 8).map((p) => rootBits(p, 2)));
  }
  return H0.slice();
}

function bytesOf(h: Uint32Array): Uint8Array {
  const out = new Uint8Array(64);
  const view = new DataView(out.buffer);
  for (let i = 0; i < 16; i++) view.setUint32(i * 4, h[i]);
  return out;
}

/** SHA-512 of `bytes`. */
export function sha512(bytes: Uint8Array): Uint8Array {
  const h = start();
  const len = bytes.length;
  const size = Math.ceil((len + 17) / 128) * 128;
  const buf = new Uint8Array(size);
  buf.set(bytes);
  buf[len] = 0x80;
  const view = new DataView(buf.buffer);
  const bits = len * 8;
  view.setUint32(size - 4, bits >>> 0);
  view.setUint32(size - 8, carry(bits));
  for (let off = 0; off < size; off += 128) {
    for (let i = 0; i < 32; i++) W[i] = view.getUint32(off + i * 4);
    compress(h);
  }
  return bytesOf(h);
}

/**
 * `rounds` more rounds over a hash, as Office's password hashes do: each round is the
 * SHA-512 of the last hash followed by the round number (4 bytes, little-endian).
 */
export function sha512Spin(hash: Uint8Array, rounds: number): Uint8Array {
  start();
  const view = new DataView(hash.buffer, hash.byteOffset, 64);
  const words = new Uint32Array(16);
  const state = new Uint32Array(16);
  for (let i = 0; i < 16; i++) words[i] = view.getUint32(i * 4);
  for (let n = 0; n < rounds; n++) {
    // one block: 64 bytes of hash, 4 of the round number, the end mark and the length
    W.set(words);
    W[16] = (((n & 0xff) << 24) | ((n & 0xff00) << 8) | ((n >>> 8) & 0xff00) | (n >>> 24)) >>> 0;
    W[17] = 0x80000000;
    W.fill(0, 18, 31);
    W[31] = 68 * 8;
    state.set(H0!);
    compress(state);
    words.set(state);
  }
  return bytesOf(words);
}
