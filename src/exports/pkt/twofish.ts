/**
 * Twofish (128-bit key, encrypt direction only) and EAX mode on top of it.
 *
 * Packet Tracer's .pkt container needs exactly this: Twofish-EAX with one fixed key. EAX only
 * uses the cipher's encrypt direction, so no decrypt direction exists here.
 *
 * Written as a TypeScript port of the structure of pktlib's `_twofish.py`
 * (https://github.com/conor-sometimes/pktlib, MIT licence, (c) its authors), following the
 * Twofish paper and the EAX paper (Bellare, Rogaway, Wagner). Checked in tests against the
 * official Twofish test vector and against pktlib's output.
 */

const Q0_T = [
  [0x8, 0x1, 0x7, 0xd, 0x6, 0xf, 0x3, 0x2, 0x0, 0xb, 0x5, 0x9, 0xe, 0xc, 0xa, 0x4],
  [0xe, 0xc, 0xb, 0x8, 0x1, 0x2, 0x3, 0x5, 0xf, 0x4, 0xa, 0x6, 0x7, 0x0, 0x9, 0xd],
  [0xb, 0xa, 0x5, 0xe, 0x6, 0xd, 0x9, 0x0, 0xc, 0x8, 0xf, 0x3, 0x2, 0x4, 0x7, 0x1],
  [0xd, 0x7, 0xf, 0x4, 0x1, 0x2, 0x6, 0xe, 0x9, 0xb, 0x3, 0x0, 0x8, 0x5, 0xc, 0xa],
];
const Q1_T = [
  [0x2, 0x8, 0xb, 0xd, 0xf, 0x7, 0x6, 0xe, 0x3, 0x1, 0x9, 0x4, 0x0, 0xa, 0xc, 0x5],
  [0x1, 0xe, 0x2, 0xb, 0x4, 0xc, 0x3, 0x7, 0x6, 0xd, 0xa, 0x5, 0xf, 0x9, 0x0, 0x8],
  [0x4, 0xc, 0x7, 0x5, 0x1, 0x6, 0x9, 0xa, 0x0, 0xe, 0xd, 0x8, 0x2, 0xb, 0x3, 0xf],
  [0xb, 0x9, 0x5, 0x1, 0xc, 0x3, 0xd, 0xe, 0x6, 0x4, 0x7, 0xf, 0x2, 0x0, 0x8, 0xa],
];
const MDS = [
  [0x01, 0xef, 0x5b, 0x5b],
  [0x5b, 0xef, 0xef, 0x01],
  [0xef, 0x5b, 0x01, 0xef],
  [0xef, 0x01, 0xef, 0x5b],
];
const RS = [
  [0x01, 0xa4, 0x55, 0x87, 0x5a, 0x58, 0xdb, 0x9e],
  [0xa4, 0x56, 0x82, 0xf3, 0x1e, 0xc6, 0x68, 0xe5],
  [0x02, 0xa1, 0xfc, 0xc1, 0x47, 0xae, 0x3d, 0x19],
  [0xa4, 0x55, 0x87, 0x5a, 0x58, 0xdb, 0x9e, 0x03],
];

function ror4(x: number, n: number): number {
  return ((x >> n) | (x << (4 - n))) & 0xf;
}

function makeQ(t: number[][]): number[] {
  const out: number[] = [];
  for (let x = 0; x < 256; x += 1) {
    let a = x >> 4;
    let b = x & 0xf;
    [a, b] = [a ^ b, (a ^ ror4(b, 1) ^ (8 * a)) & 0xf];
    [a, b] = [t[0][a], t[1][b]];
    [a, b] = [a ^ b, (a ^ ror4(b, 1) ^ (8 * a)) & 0xf];
    [a, b] = [t[2][a], t[3][b]];
    out.push((b << 4) | a);
  }
  return out;
}

const Q0 = makeQ(Q0_T);
const Q1 = makeQ(Q1_T);

function gfMul(a: number, b: number, poly: number): number {
  let r = 0;
  while (b) {
    if (b & 1) r ^= a;
    a <<= 1;
    if (a & 0x100) a ^= poly;
    b >>= 1;
  }
  return r;
}

const rol = (x: number, n: number): number => ((x << n) | (x >>> (32 - n))) >>> 0;
const ror = (x: number, n: number): number => ((x >>> n) | (x << (32 - n))) >>> 0;
const u32 = (x: number): number => x >>> 0;

function sboxBytes(y: number[], l0: number, l1: number): number[] {
  const b0 = [0, 1, 2, 3].map((i) => (l0 >>> (8 * i)) & 0xff);
  const b1 = [0, 1, 2, 3].map((i) => (l1 >>> (8 * i)) & 0xff);
  return [
    Q1[Q0[Q0[y[0]] ^ b1[0]] ^ b0[0]],
    Q0[Q0[Q1[y[1]] ^ b1[1]] ^ b0[1]],
    Q1[Q1[Q0[y[2]] ^ b1[2]] ^ b0[2]],
    Q0[Q1[Q1[y[3]] ^ b1[3]] ^ b0[3]],
  ];
}

function mds(y: number[]): number {
  let z = 0;
  for (let i = 0; i < 4; i += 1) {
    let v = 0;
    for (let j = 0; j < 4; j += 1) v ^= gfMul(MDS[i][j], y[j], 0x169);
    z |= v << (8 * i);
  }
  return z >>> 0;
}

function h(x: number, l0: number, l1: number): number {
  return mds(sboxBytes([0, 1, 2, 3].map((i) => (x >>> (8 * i)) & 0xff), l0, l1));
}

function le32(b: Uint8Array, o: number): number {
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
}

export class Twofish {
  private readonly k: number[] = [];
  private readonly t: number[][] = [];

  constructor(key: Uint8Array) {
    if (key.length !== 16) throw new Error('Only 128-bit Twofish keys are supported');
    const m = [0, 1, 2, 3].map((i) => le32(key, 4 * i));
    const me = [m[0], m[2]];
    const mo = [m[1], m[3]];
    const s: number[] = [];
    for (let i = 0; i < 2; i += 1) {
      const chunk = key.subarray(8 * i, 8 * i + 8);
      let word = 0;
      for (let r = 0; r < 4; r += 1) {
        let v = 0;
        for (let c = 0; c < 8; c += 1) v ^= gfMul(RS[r][c], chunk[c], 0x14d);
        word |= v << (8 * r);
      }
      s.push(word >>> 0);
    }
    const sl0 = s[1];
    const sl1 = s[0];
    const rho = 0x01010101;
    for (let i = 0; i < 20; i += 1) {
      const a = h(u32(2 * i * rho), me[0], me[1]);
      const b = rol(h(u32((2 * i + 1) * rho), mo[0], mo[1]), 8);
      this.k.push(u32(a + b));
      this.k.push(rol(u32(a + 2 * b), 9));
    }
    for (let j = 0; j < 4; j += 1) {
      const col: number[] = [];
      for (let x = 0; x < 256; x += 1) {
        const y = [0, 0, 0, 0];
        y[j] = x;
        const sb = sboxBytes(y, sl0, sl1)[j];
        let v = 0;
        for (let i = 0; i < 4; i += 1) v |= gfMul(MDS[i][j], sb, 0x169) << (8 * i);
        col.push(v >>> 0);
      }
      this.t.push(col);
    }
  }

  private g(x: number): number {
    const [t0, t1, t2, t3] = this.t;
    return (t0[x & 0xff] ^ t1[(x >>> 8) & 0xff] ^ t2[(x >>> 16) & 0xff] ^ t3[x >>> 24]) >>> 0;
  }

  /** Encrypt one 16-byte block. */
  encryptBlock(block: Uint8Array): Uint8Array {
    const k = this.k;
    let r0 = (le32(block, 0) ^ k[0]) >>> 0;
    let r1 = (le32(block, 4) ^ k[1]) >>> 0;
    let r2 = (le32(block, 8) ^ k[2]) >>> 0;
    let r3 = (le32(block, 12) ^ k[3]) >>> 0;
    for (let rnd = 0; rnd < 16; rnd += 1) {
      const t0 = this.g(r0);
      const t1 = this.g(rol(r1, 8));
      const f0 = u32(t0 + t1 + k[2 * rnd + 8]);
      const f1 = u32(t0 + 2 * t1 + k[2 * rnd + 9]);
      const n2 = ror((r2 ^ f0) >>> 0, 1);
      const n3 = (rol(r3, 1) ^ f1) >>> 0;
      [r0, r1, r2, r3] = [n2, n3, r0, r1];
    }
    const out = [(r2 ^ k[4]) >>> 0, (r3 ^ k[5]) >>> 0, (r0 ^ k[6]) >>> 0, (r1 ^ k[7]) >>> 0];
    const res = new Uint8Array(16);
    out.forEach((w, i) => {
      res[4 * i] = w & 0xff;
      res[4 * i + 1] = (w >>> 8) & 0xff;
      res[4 * i + 2] = (w >>> 16) & 0xff;
      res[4 * i + 3] = (w >>> 24) & 0xff;
    });
    return res;
  }
}

// --- EAX mode, as Crypto++ implements it -------------------------------------------------

function xor16(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(16);
  for (let i = 0; i < 16; i += 1) out[i] = a[i] ^ b[i];
  return out;
}

function dbl(block: Uint8Array): Uint8Array {
  const out = new Uint8Array(16);
  let carry = 0;
  for (let i = 15; i >= 0; i -= 1) {
    out[i] = ((block[i] << 1) | carry) & 0xff;
    carry = block[i] >> 7;
  }
  if (block[0] & 0x80) out[15] ^= 0x87;
  return out;
}

function cmac(c: Twofish, msg: Uint8Array): Uint8Array {
  const k1 = dbl(c.encryptBlock(new Uint8Array(16)));
  const k2 = dbl(k1);
  let last: Uint8Array;
  let bodyLen: number;
  if (msg.length > 0 && msg.length % 16 === 0) {
    last = xor16(msg.subarray(msg.length - 16), k1);
    bodyLen = msg.length - 16;
  } else {
    const rem = msg.length % 16;
    const pad = new Uint8Array(16);
    pad.set(msg.subarray(msg.length - rem));
    pad[rem] = 0x80;
    last = xor16(pad, k2);
    bodyLen = msg.length - rem;
  }
  let x: Uint8Array = new Uint8Array(16);
  for (let i = 0; i < bodyLen; i += 16) x = c.encryptBlock(xor16(x, msg.subarray(i, i + 16)));
  return c.encryptBlock(xor16(x, last));
}

function omac(c: Twofish, t: number, msg: Uint8Array): Uint8Array {
  const buf = new Uint8Array(16 + msg.length);
  buf[15] = t;
  buf.set(msg, 16);
  return cmac(c, buf);
}

function ctr(c: Twofish, counter: Uint8Array, data: Uint8Array): Uint8Array {
  const ctrBlock = Uint8Array.from(counter);
  const out = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i += 16) {
    const ks = c.encryptBlock(ctrBlock);
    const n = Math.min(16, data.length - i);
    for (let j = 0; j < n; j += 1) out[i + j] = data[i + j] ^ ks[j];
    for (let p = 15; p >= 0; p -= 1) {
      ctrBlock[p] = (ctrBlock[p] + 1) & 0xff;
      if (ctrBlock[p] !== 0) break;
    }
  }
  return out;
}

/** Returns ciphertext followed by the 16-byte tag. */
export function eaxEncrypt(key: Uint8Array, nonce: Uint8Array, plaintext: Uint8Array): Uint8Array {
  const c = new Twofish(key);
  const n = omac(c, 0, nonce);
  const hd = omac(c, 1, new Uint8Array(0));
  const ct = ctr(c, n, plaintext);
  const tag = xor16(xor16(n, hd), omac(c, 2, ct));
  const out = new Uint8Array(ct.length + 16);
  out.set(ct);
  out.set(tag, ct.length);
  return out;
}

/** `data` is ciphertext followed by the 16-byte tag. Throws when the tag does not match. */
export function eaxDecrypt(key: Uint8Array, nonce: Uint8Array, data: Uint8Array): Uint8Array {
  if (data.length < 16) throw new Error('Too short to be a .pkt file');
  const c = new Twofish(key);
  const ct = data.subarray(0, data.length - 16);
  const tag = data.subarray(data.length - 16);
  const n = omac(c, 0, nonce);
  const hd = omac(c, 1, new Uint8Array(0));
  const want = xor16(xor16(n, hd), omac(c, 2, ct));
  for (let i = 0; i < 16; i += 1) {
    if (want[i] !== tag[i]) throw new Error('Checksum mismatch: not a Packet Tracer file, or damaged');
  }
  return ctr(c, n, ct);
}
