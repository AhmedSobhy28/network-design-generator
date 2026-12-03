/**
 * The .pkt container: XML text <-> the bytes Packet Tracer saves.
 *
 * Layers (Packet Tracer 5.3.3 onwards, worked out by the pka2xml project and documented at
 * https://aacanadaa.github.io/packet-tracer-pkt-format/):
 *  1. the whole file is byte-reversed and XORed with (L - i*L) & 0xFF, L = file length
 *  2. Twofish-EAX, key sixteen 0x89 bytes, nonce sixteen 0x10 bytes, 16-byte tag at the end
 *  3. the plaintext is XORed with (n - i) & 0xFF, n = plaintext length
 *  4. what is left is Qt's qCompress: 4-byte big-endian length, then a zlib stream
 */
import { eaxDecrypt, eaxEncrypt } from './twofish';

const KEY = new Uint8Array(16).fill(0x89);
const NONCE = new Uint8Array(16).fill(0x10);

async function pump(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

/** zlib (RFC 1950) compress with the platform's CompressionStream. */
export async function zlibCompress(data: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream('deflate');
  const w = cs.writable.getWriter();
  void w.write(data as BufferSource);
  void w.close();
  return pump(cs.readable);
}

export async function zlibDecompress(data: Uint8Array, format: 'deflate' | 'gzip' = 'deflate'): Promise<Uint8Array> {
  const ds = new DecompressionStream(format);
  const w = ds.writable.getWriter();
  void w.write(data as BufferSource);
  void w.close();
  return pump(ds.readable);
}

function xorInner(data: Uint8Array): Uint8Array {
  const n = data.length;
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) out[i] = data[i] ^ ((n - i) & 0xff);
  return out;
}

/** XML text -> .pkt file bytes. */
export async function encodePkt(xml: string): Promise<Uint8Array> {
  const raw = new TextEncoder().encode(xml);
  const z = await zlibCompress(raw);
  const packed = new Uint8Array(4 + z.length);
  new DataView(packed.buffer).setUint32(0, raw.length, false);
  packed.set(z, 4);
  const enc = eaxEncrypt(KEY, NONCE, xorInner(packed));
  const n = enc.length;
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) out[n - 1 - i] = enc[i] ^ ((n - i * n) & 0xff);
  return out;
}

/** .pkt file bytes -> XML text. */
export async function decodePkt(data: Uint8Array): Promise<string> {
  const n = data.length;
  const un = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) un[i] = data[n - 1 - i] ^ ((n - i * n) & 0xff);
  const plain = eaxDecrypt(KEY, NONCE, un);
  const packed = xorInner(plain);
  if (packed.length < 6) throw new Error('Too short to be a .pkt file');
  const size = new DataView(packed.buffer, packed.byteOffset).getUint32(0, false);
  const xml = await zlibDecompress(packed.subarray(4));
  if (xml.length !== size) throw new Error(`Header says ${size} bytes, zlib gave ${xml.length}`);
  return new TextDecoder().decode(xml);
}
