// Software decoders for BC6H (unsigned HDR) and BC7, for GPUs without
// EXT_texture_compression_bptc (iPads, most phones). Bit layouts and partition
// tables follow the BPTC format spec; the tables were cross-checked against
// texture2ddecoder (MIT, (c) K0lb3) / bimg (BSD-2, (c) Branimir Karadzic).

const P2 = [0xcccc,0x8888,0xeeee,0xecc8,0xc880,0xfeec,0xfec8,0xec80,0xc800,0xffec,0xfe80,0xe800,0xffe8,0xff00,0xfff0,0xf000,0xf710,0x8e,0x7100,0x8ce,0x8c,0x7310,0x3100,0x8cce,0x88c,0x3110,0x6666,0x366c,0x17e8,0xff0,0x718e,0x399c,0xaaaa,0xf0f0,0x5a5a,0x33cc,0x3c3c,0x55aa,0x9696,0xa55a,0x73ce,0x13c8,0x324c,0x3bdc,0x6996,0xc33c,0x9966,0x660,0x272,0x4e4,0x4e40,0x2720,0xc936,0x936c,0x39c6,0x639c,0x9336,0x9cc6,0x817e,0xe718,0xccf0,0xfcc,0x7744,0xee22];
const P3 = [0xaa685050,0x6a5a5040,0x5a5a4200,0x5450a0a8,0xa5a50000,0xa0a05050,0x5555a0a0,0x5a5a5050,0xaa550000,0xaa555500,0xaaaa5500,0x90909090,0x94949494,0xa4a4a4a4,0xa9a59450,0x2a0a4250,0xa5945040,0xa425054,0xa5a5a500,0x55a0a0a0,0xa8a85454,0x6a6a4040,0xa4a45000,0x1a1a0500,0x50a4a4,0xaaa59090,0x14696914,0x69691400,0xa08585a0,0xaa821414,0x50a4a450,0x6a5a0200,0xa9a58000,0x5090a0a8,0xa8a09050,0x24242424,0xaa5500,0x24924924,0x24499224,0x50a50a50,0x500aa550,0xaaaa4444,0x66660000,0xa5a0a5a0,0x50a050a0,0x69286928,0x44aaaa44,0x66666600,0xaa444444,0x54a854a8,0x95809580,0x96969600,0xa85454a8,0x80959580,0xaa141414,0x96960000,0xaaaa1414,0xa05050a0,0xa0a5a5a0,0x96000000,0x40804080,0xa9a8a9a8,0xaaaaaa44,0x2a4a5254];
const A2 = [15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,2,8,2,2,8,8,15,2,8,2,2,8,8,2,2,15,15,6,8,2,8,15,15,2,8,2,2,2,15,15,6,6,2,6,8,15,15,2,2,15,15,15,15,15,2,2,15];
const A3 = [3,3,15,15,8,3,15,15,8,8,6,6,6,5,3,3,3,3,8,15,3,3,6,10,5,8,8,6,8,5,15,15,8,15,3,5,6,10,8,15,15,3,15,5,15,15,15,15,3,15,5,5,5,8,5,10,5,10,8,13,15,12,3,3,15,8,8,3,15,15,3,8,15,15,15,15,15,15,15,8,15,8,15,3,15,8,15,8,3,15,6,10,15,15,10,8,15,3,15,10,10,8,9,10,6,15,8,15,3,6,6,8,15,3,15,15,15,15,15,15,15,15,15,15,3,15,15,8]; // [subset 1 anchors x64, subset 2 anchors x64]
const W2 = [0, 21, 43, 64], W3 = [0, 9, 18, 27, 37, 46, 55, 64], W4 = [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64];
const WEIGHTS = [W2, W2, W2, W3, W4];

/** Reads little-endian bit fields from one 16-byte block. */
class Bits {
  w = new Uint32Array(4);
  pos = 0;
  load(src: Uint8Array, o: number) {
    for (let i = 0; i < 4; i++) this.w[i] = (src[o + i * 4] | (src[o + i * 4 + 1] << 8) | (src[o + i * 4 + 2] << 16) | (src[o + i * 4 + 3] << 24)) >>> 0;
    this.pos = 0;
  }
  peekAt(pos: number, n: number) {
    if (n === 0) return 0;
    const i = pos >>> 5, s = pos & 31;
    let v = this.w[i] >>> s;
    if (s + n > 32 && i < 3) v |= this.w[i + 1] << (32 - s);
    return (v & ((1 << n) - 1)) >>> 0;
  }
  read(n: number) { const v = this.peekAt(this.pos, n); this.pos += n; return v; }
}

// ---------------- BC7 ----------------
// [subsets, partitionBits, rotationBits, indexSelBits, colorBits, alphaBits, endpointPBits, sharedPBits, indexBits, indexBits2]
const BC7 = [
  [3, 4, 0, 0, 4, 0, 1, 0, 3, 0], [2, 6, 0, 0, 6, 0, 0, 1, 3, 0], [3, 6, 0, 0, 5, 0, 0, 0, 2, 0], [2, 6, 0, 0, 7, 0, 1, 0, 2, 0],
  [1, 0, 2, 1, 5, 6, 0, 0, 2, 3], [1, 0, 2, 0, 7, 8, 0, 0, 2, 2], [1, 0, 0, 0, 7, 7, 1, 0, 4, 0], [2, 6, 0, 0, 5, 5, 1, 0, 2, 0],
];

function subsetOf(subsets: number, part: number, i: number) {
  return subsets === 2 ? (P2[part] >>> i) & 1 : subsets === 3 ? (P3[part] >>> (2 * i)) & 3 : 0;
}
function isAnchor(subsets: number, part: number, i: number) {
  if (i === 0) return true;
  if (subsets === 2) return A2[part] === i;
  if (subsets === 3) return A3[part] === i || A3[64 + part] === i;
  return false;
}

const bits = new Bits();
const ep = new Uint8Array(24); // [subset*2+end][rgba]

/** Decode one BC7 block into 16 RGBA texels at out[o..] with the given row stride (bytes). */
function bc7Block(src: Uint8Array, so: number, out: Uint8Array, o: number, stride: number, w: number, h: number) {
  const b = bits; b.load(src, so);
  let mode = 0;
  while (mode < 8 && b.read(1) === 0) mode++;
  if (mode === 8) { for (let y = 0; y < h; y++) out.fill(0, o + y * stride, o + y * stride + w * 4); return; }
  const [ns, pb, rb, isb, cb, ab, epb, spb, ib, ib2] = BC7[mode];
  const part = b.read(pb), rot = b.read(rb), isel = b.read(isb);
  const pbits = epb || spb;
  for (let c = 0; c < 3; c++) for (let e = 0; e < ns * 2; e++) ep[e * 4 + c] = b.read(cb) << pbits;
  for (let e = 0; e < ns * 2; e++) ep[e * 4 + 3] = ab ? b.read(ab) << pbits : 255;
  if (pbits) {
    for (let s = 0; s < ns; s++) {
      const pa = b.read(1), pb2 = spb ? pa : b.read(1);
      for (let c = 0; c < 4; c++) { if (c === 3 && !ab) continue; ep[s * 8 + c] |= pa; ep[s * 8 + 4 + c] |= pb2; }
    }
  }
  const cbits = cb + pbits, abits = ab + pbits;
  for (let e = 0; e < ns * 2; e++) {
    for (let c = 0; c < 3; c++) { const v = ep[e * 4 + c] << (8 - cbits); ep[e * 4 + c] = v | (v >> cbits); }
    if (ab) { const v = ep[e * 4 + 3] << (8 - abits); ep[e * 4 + 3] = v | (v >> abits); }
  }
  // index streams
  let p0 = b.pos, p1 = b.pos + ns * 16 * ib - ns; // ns anchors drop one bit each (only 1-subset modes use a 2nd stream)
  const wc = WEIGHTS[isel ? ib2 : ib], wa = WEIGHTS[ib2 ? (isel ? ib : ib2) : ib];
  for (let i = 0; i < 16; i++) {
    const s = subsetOf(ns, part, i), anc = isAnchor(ns, part, i) ? 1 : 0;
    const n0 = ib - anc, i0 = b.peekAt(p0, n0); p0 += n0;
    let i1 = i0;
    if (ib2) { const n1 = ib2 - anc; i1 = b.peekAt(p1, n1); p1 += n1; }
    const fc = wc[isel ? i1 : i0], fa = wa[ib2 ? (isel ? i0 : i1) : i0];
    const e0 = s * 8, e1 = e0 + 4;
    let r = (ep[e0] * (64 - fc) + ep[e1] * fc + 32) >> 6;
    let g = (ep[e0 + 1] * (64 - fc) + ep[e1 + 1] * fc + 32) >> 6;
    let bl = (ep[e0 + 2] * (64 - fc) + ep[e1 + 2] * fc + 32) >> 6;
    let a = (ep[e0 + 3] * (64 - fa) + ep[e1 + 3] * fa + 32) >> 6;
    if (rot === 1) [a, r] = [r, a]; else if (rot === 2) [a, g] = [g, a]; else if (rot === 3) [a, bl] = [bl, a];
    const x = i & 3, y = i >> 2;
    if (x >= w || y >= h) continue;
    const d = o + y * stride + x * 4;
    out[d] = r; out[d + 1] = g; out[d + 2] = bl; out[d + 3] = a;
  }
}

/** BC7 -> RGBA8. */
export function decodeBC7(src: Uint8Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height * 4);
  const bw = (width + 3) >> 2, bh = (height + 3) >> 2;
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    bc7Block(src, (by * bw + bx) * 16, out, (by * 4 * width + bx * 4) * 4, width * 4, Math.min(4, width - bx * 4), Math.min(4, height - by * 4));
  }
  return out;
}

// ---------------- BC6H (unsigned) ----------------
// Per mode: [transformed, partitionBits, endpointBits, deltaR, deltaG, deltaB]
const BC6: Record<number, number[]> = {
  0: [1, 5, 10, 5, 5, 5], 1: [1, 5, 7, 6, 6, 6], 2: [1, 5, 11, 5, 4, 4], 3: [0, 0, 10, 10, 10, 10], 6: [1, 5, 11, 4, 5, 4],
  7: [1, 0, 11, 9, 9, 9], 10: [1, 5, 11, 4, 4, 5], 11: [1, 0, 12, 8, 8, 8], 14: [1, 5, 9, 5, 5, 5], 15: [1, 0, 16, 4, 4, 4],
  18: [1, 5, 8, 6, 5, 5], 22: [1, 5, 8, 5, 6, 5], 26: [1, 5, 8, 5, 5, 6], 30: [0, 5, 6, 6, 6, 6],
};
// Field order per mode: triples of [endpoint slot (channel*4 + endpoint), bit count, shift].
const BC6_LAYOUT: Record<number, number[]> = {
    0: [6,1,4,10,1,4,11,1,4,0,10,0,4,10,0,8,10,0,1,5,0,7,1,4,6,4,0,5,5,0,11,1,0,7,4,0,9,5,0,11,1,1,10,4,0,2,5,0,11,1,2,3,5,0,11,1,3],
    1: [6,1,5,7,1,4,7,1,5,0,7,0,11,1,0,11,1,1,10,1,4,4,7,0,10,1,5,11,1,2,6,1,4,8,7,0,11,1,3,11,1,5,11,1,4,1,6,0,6,4,0,5,6,0,7,4,0,9,6,0,10,4,0,2,6,0,3,6,0],
    2: [0,10,0,4,10,0,8,10,0,1,5,0,0,1,10,6,4,0,5,4,0,4,1,10,11,1,0,7,4,0,9,4,0,8,1,10,11,1,1,10,4,0,2,5,0,11,1,2,3,5,0,11,1,3],
    3: [0,10,0,4,10,0,8,10,0,1,10,0,5,10,0,9,10,0],
    6: [0,10,0,4,10,0,8,10,0,1,4,0,0,1,10,7,1,4,6,4,0,5,5,0,4,1,10,7,4,0,9,4,0,8,1,10,11,1,1,10,4,0,2,4,0,11,1,0,11,1,2,3,4,0,6,1,4,11,1,3],
    7: [0,10,0,4,10,0,8,10,0,1,9,0,0,1,10,5,9,0,4,1,10,9,9,0,8,1,10],
    10: [0,10,0,4,10,0,8,10,0,1,4,0,0,1,10,10,1,4,6,4,0,5,4,0,4,1,10,11,1,0,7,4,0,9,5,0,8,1,10,10,4,0,2,4,0,11,1,1,11,1,2,3,4,0,11,1,4,11,1,3],
    11: [0,10,0,4,10,0,8,10,0,1,8,0,0,1,11,0,1,10,5,8,0,4,1,11,4,1,10,9,8,0,8,1,11,8,1,10],
    14: [0,9,0,10,1,4,4,9,0,6,1,4,8,9,0,11,1,4,1,5,0,7,1,4,6,4,0,5,5,0,11,1,0,7,4,0,9,5,0,11,1,1,10,4,0,2,5,0,11,1,2,3,5,0,11,1,3],
    15: [0,10,0,4,10,0,8,10,0,1,4,0,0,1,15,0,1,14,0,1,13,0,1,12,0,1,11,0,1,10,5,4,0,4,1,15,4,1,14,4,1,13,4,1,12,4,1,11,4,1,10,9,4,0,8,1,15,8,1,14,8,1,13,8,1,12,8,1,11,8,1,10],
    18: [0,8,0,7,1,4,10,1,4,4,8,0,11,1,2,6,1,4,8,8,0,11,1,3,11,1,4,1,6,0,6,4,0,5,5,0,11,1,0,7,4,0,9,5,0,11,1,1,10,4,0,2,6,0,3,6,0],
    22: [0,8,0,11,1,0,10,1,4,4,8,0,6,1,5,6,1,4,8,8,0,7,1,5,11,1,4,1,5,0,7,1,4,6,4,0,5,6,0,7,4,0,9,5,0,11,1,1,10,4,0,2,5,0,11,1,2,3,5,0,11,1,3],
    26: [0,8,0,11,1,1,10,1,4,4,8,0,10,1,5,6,1,4,8,8,0,11,1,5,11,1,4,1,5,0,7,1,4,6,4,0,5,5,0,11,1,0,7,4,0,9,6,0,10,4,0,2,5,0,11,1,2,3,5,0,11,1,3],
    30: [0,6,0,7,1,4,11,1,0,11,1,1,10,1,4,4,6,0,6,1,5,10,1,5,11,1,2,6,1,4,8,6,0,7,1,5,11,1,3,11,1,5,11,1,4,1,6,0,6,4,0,5,6,0,7,4,0,9,6,0,10,4,0,2,6,0,3,6,0],
};

const e6 = new Int32Array(12);
const half = new Float32Array(1), halfBits = new Uint32Array(half.buffer);

function unq6(v: number, bitsN: number) {
  if (bitsN >= 15) return v;
  if (v === 0) return 0;
  if (v === (1 << bitsN) - 1) return 0xffff;
  return ((v << 16) + 0x8000) >> bitsN;
}
const HALF_TO_FLOAT = new Float32Array(0x10000);
for (let hv = 0; hv < 0x10000; hv++) {
  const e = (hv >> 10) & 31, m = hv & 1023, s = hv & 0x8000 ? -1 : 1;
  HALF_TO_FLOAT[hv] = e === 0 ? s * m * 2 ** -24 : e === 31 ? (m ? NaN : s * Infinity) : s * (1 + m / 1024) * 2 ** (e - 15);
}
void half; void halfBits;

function bc6Block(src: Uint8Array, so: number, out: Float32Array, o: number, stride: number, w: number, h: number) {
  const b = bits; b.load(src, so);
  let mode = b.read(2);
  if (mode & 2) mode |= b.read(3) << 2;
  const info = BC6[mode], lay = BC6_LAYOUT[mode];
  if (!info || !lay) { for (let y = 0; y < h; y++) out.fill(0, o + y * stride, o + y * stride + w * 3); return; }
  e6.fill(0);
  for (let i = 0; i < lay.length; i += 3) e6[lay[i]] |= b.read(lay[i + 1]) << lay[i + 2];
  const [tr, pb, eb, dr, dg, db] = info;
  const ns = pb ? 2 : 1, mask = (1 << eb) - 1, deltas = [dr, dg, db];
  for (let c = 0; c < 3; c++) {
    for (let e = 1; e < ns * 2; e++) {
      let v = e6[c * 4 + e];
      if (tr) {
        const db2 = deltas[c], sm = 1 << (db2 - 1);
        v = (v ^ sm) - sm; // sign-extend the delta
        v = (v + e6[c * 4]) & mask;
      }
      e6[c * 4 + e] = v;
    }
    for (let e = 0; e < ns * 2; e++) e6[c * 4 + e] = unq6(e6[c * 4 + e], eb);
  }
  const part = pb ? b.read(5) : 0;
  const ib = pb ? 3 : 4, wts = pb ? W3 : W4;
  for (let i = 0; i < 16; i++) {
    const s = pb ? (P2[part] >>> i) & 1 : 0;
    const anc = i === 0 || (pb && s === 1 && A2[part] === i) ? 1 : 0;
    const f = wts[b.read(ib - anc)];
    const x = i & 3, y = i >> 2;
    if (x >= w || y >= h) continue;
    const d = o + y * stride + x * 3;
    for (let c = 0; c < 3; c++) {
      const v = (e6[c * 4 + s * 2] * (64 - f) + e6[c * 4 + s * 2 + 1] * f + 32) >> 6;
      out[d + c] = HALF_TO_FLOAT[(v * 31) >> 6];
    }
  }
}

/** BC6H (unsigned) -> linear float RGB. */
export function decodeBC6H(src: Uint8Array, width: number, height: number): Float32Array {
  const out = new Float32Array(width * height * 3);
  const bw = (width + 3) >> 2, bh = (height + 3) >> 2;
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    bc6Block(src, (by * bw + bx) * 16, out, (by * 4 * width + bx * 4) * 3, width * 3, Math.min(4, width - bx * 4), Math.min(4, height - by * 4));
  }
  return out;
}

/** Pack linear float RGB into RGB9E5 (WebGL2 RGB9_E5 / UNSIGNED_INT_5_9_9_9_REV), optionally halving the size `shrink` times. */
export function packRGB9E5(rgb: Float32Array, width: number, height: number, shrink = 0): { data: Uint32Array; width: number; height: number } {
  const f = 1 << shrink, ow = Math.max(1, width >> shrink), oh = Math.max(1, height >> shrink);
  const out = new Uint32Array(ow * oh);
  const MAX = (511 / 512) * 65536;
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
    let r = 0, g = 0, bl = 0, n = 0;
    for (let yy = 0; yy < f; yy++) for (let xx = 0; xx < f; xx++) {
      const sx = Math.min(width - 1, x * f + xx), sy = Math.min(height - 1, y * f + yy), i = (sy * width + sx) * 3;
      r += rgb[i]; g += rgb[i + 1]; bl += rgb[i + 2]; n++;
    }
    r = Math.min(Math.max(r / n, 0), MAX) || 0; g = Math.min(Math.max(g / n, 0), MAX) || 0; bl = Math.min(Math.max(bl / n, 0), MAX) || 0;
    const mx = Math.max(r, g, bl);
    let e = Math.max(-16, Math.floor(Math.log2(mx || 1e-30))) + 16;
    let scale = 2 ** (e - 15 - 9);
    if (Math.round(mx / scale) === 512) { e++; scale *= 2; }
    if (e > 31) e = 31;
    out[y * ow + x] = (Math.round(r / scale) | (Math.round(g / scale) << 9) | (Math.round(bl / scale) << 18) | (e << 27)) >>> 0;
  }
  return { data: out, width: ow, height: oh };
}
