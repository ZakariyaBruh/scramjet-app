// Turn a Unity Texture2D into a three.js texture.
// Unity stores rows bottom-up, which matches WebGL's convention, so no flip is needed.

import * as THREE from "three";
import type { GameLibrary } from "./library";
import type { UObj } from "./typetree";
import { decodeBC6H, decodeBC7, packRGB9E5 } from "./bptc";

export interface TextureCaps {
  s3tc: boolean;
  bptc: boolean;
  /** Low-memory mode: halve big software-decoded HDR maps. */
  lowmem?: boolean;
}

/** Drop the CPU copy of a texture's pixels once the GPU has it. */
function freeAfterUpload<T extends THREE.Texture>(tex: T): T {
  tex.onUpdate = () => {
    const t = tex as unknown as { mipmaps?: unknown[]; image?: { data?: unknown } };
    if (t.mipmaps) t.mipmaps = [];
    if (t.image && "data" in t.image) t.image.data = null;
    tex.onUpdate = null;
  };
  return tex;
}

const BLOCK: Record<number, { bytes: number; format: THREE.CompressedPixelFormat; cap: keyof TextureCaps }> = {
  10: { bytes: 8, format: THREE.RGB_S3TC_DXT1_Format, cap: "s3tc" },
  12: { bytes: 16, format: THREE.RGBA_S3TC_DXT5_Format, cap: "s3tc" },
  24: { bytes: 16, format: THREE.RGB_BPTC_UNSIGNED_Format, cap: "bptc" },
  25: { bytes: 16, format: THREE.RGBA_BPTC_Format, cap: "bptc" },
};

/** Formats whose alpha channel can carry cut-outs. */
export const HAS_ALPHA = new Set([1, 4, 5, 12, 13, 17, 25]);

function applySettings(tex: THREE.Texture, t: UObj, mipmapped: boolean) {
  const s = t.m_TextureSettings;
  const point = s.m_FilterMode === 0;
  tex.magFilter = point ? THREE.NearestFilter : THREE.LinearFilter;
  tex.minFilter = mipmapped
    ? (point ? THREE.NearestMipmapNearestFilter : THREE.LinearMipmapLinearFilter)
    : (point ? THREE.NearestFilter : THREE.LinearFilter);
  const wrap = (w: number) => (w === 1 ? THREE.ClampToEdgeWrapping : w === 2 ? THREE.MirroredRepeatWrapping : THREE.RepeatWrapping);
  tex.wrapS = wrap(s.m_WrapU);
  tex.wrapT = wrap(s.m_WrapV);
  tex.flipY = false;
  tex.name = t.m_Name;
  tex.colorSpace = t.m_ColorSpace === 1 ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export async function decodeTexture(lib: GameLibrary, t: UObj, caps: TextureCaps): Promise<THREE.Texture | undefined> {
  if (t.m_TextureDimension !== 2 && t.m_TextureDimension !== undefined && t.m_TextureDimension !== -1) return undefined;
  let data: Uint8Array | undefined = t["image data"];
  if (!data || data.length === 0) data = await lib.readStream(t.m_StreamData);
  if (!data) return undefined;
  const w: number = t.m_Width, h: number = t.m_Height, fmt: number = t.m_TextureFormat;
  const mipCount: number = Math.max(1, t.m_MipCount);

  const block = BLOCK[fmt];
  if (block) {
    if (!caps[block.cap]) {
      if (fmt === 10 || fmt === 12) return freeAfterUpload(softwareDXT(t, data, fmt));
      if (fmt === 25) { // BC7 -> RGBA8
        const tex = new THREE.DataTexture(decodeBC7(data, w, h), w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
        tex.generateMipmaps = mipCount > 1;
        return freeAfterUpload(applySettings(tex, t, mipCount > 1));
      }
      // BC6H (HDR, mostly Bakery lightmaps) -> RGB9E5: HDR at 4 bytes a texel
      const shrink = caps.lowmem && Math.max(w, h) >= 1024 ? 1 : 0;
      const p = packRGB9E5(decodeBC6H(data, w, h), w, h, shrink);
      return freeAfterUpload(hdrTexture(t, p.data, p.width, p.height));
    }
    const mipmaps: { data: Uint8Array; width: number; height: number }[] = [];
    let off = 0;
    for (let i = 0; i < mipCount; i++) {
      const mw = Math.max(1, w >> i), mh = Math.max(1, h >> i);
      const size = Math.ceil(mw / 4) * Math.ceil(mh / 4) * block.bytes;
      if (off + size > data.length) break;
      mipmaps.push({ data: data.subarray(off, off + size), width: mw, height: mh });
      off += size;
    }
    // WebGL needs a complete mip chain or none.
    const full = mipmaps.length === Math.floor(Math.log2(Math.max(w, h))) + 1;
    const tex = new THREE.CompressedTexture(full ? mipmaps : mipmaps.slice(0, 1), w, h, block.format);
    return freeAfterUpload(applySettings(tex, t, full));
  }

  const n = w * h;
  let rgba: Uint8Array | undefined;
  switch (fmt) {
    case 4: rgba = data.slice(0, n * 4); break; // RGBA32
    case 3: { // RGB24
      rgba = new Uint8Array(n * 4);
      for (let i = 0; i < n; i++) { rgba[i * 4] = data[i * 3]; rgba[i * 4 + 1] = data[i * 3 + 1]; rgba[i * 4 + 2] = data[i * 3 + 2]; rgba[i * 4 + 3] = 255; }
      break;
    }
    case 5: { // ARGB32
      rgba = new Uint8Array(n * 4);
      for (let i = 0; i < n; i++) { rgba[i * 4] = data[i * 4 + 1]; rgba[i * 4 + 1] = data[i * 4 + 2]; rgba[i * 4 + 2] = data[i * 4 + 3]; rgba[i * 4 + 3] = data[i * 4]; }
      break;
    }
    case 1: { // Alpha8: white with alpha
      rgba = new Uint8Array(n * 4).fill(255);
      for (let i = 0; i < n; i++) rgba[i * 4 + 3] = data[i];
      break;
    }
    case 63: { // R8: greyscale
      rgba = new Uint8Array(n * 4);
      for (let i = 0; i < n; i++) { rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = data[i]; rgba[i * 4 + 3] = 255; }
      break;
    }
    case 17: { // RGBAHalf
      const half = new Uint16Array(data.buffer.slice(data.byteOffset, data.byteOffset + n * 8));
      const tex = new THREE.DataTexture(half, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
      return freeAfterUpload(applySettings(tex, t, false));
    }
    case 22: { // RGB9e5Float: already packed the way WebGL2 wants it
      const packed = new Uint32Array(data.buffer.slice(data.byteOffset, data.byteOffset + n * 4));
      return freeAfterUpload(hdrTexture(t, packed, w, h));
    }
    default:
      console.warn(`texture ${t.m_Name}: format ${fmt} not supported`);
      return undefined;
  }
  const tex = new THREE.DataTexture(rgba, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.generateMipmaps = mipCount > 1;
  return freeAfterUpload(applySettings(tex, t, mipCount > 1));
}

/** RGB9E5 HDR texture. It can't be rendered to, so no generated mipmaps. */
function hdrTexture(t: UObj, packed: Uint32Array, w: number, h: number) {
  const tex = new THREE.DataTexture(packed, w, h, THREE.RGBFormat as THREE.PixelFormat, THREE.UnsignedInt5999Type);
  tex.generateMipmaps = false;
  applySettings(tex, t, false);
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  return tex;
}

// Software DXT1/DXT5 decode, for GPUs without S3TC (common on tablets and phones).
function softwareDXT(t: UObj, data: Uint8Array, fmt: number): THREE.Texture {
  const w: number = t.m_Width, h: number = t.m_Height;
  const out = new Uint8Array(w * h * 4);
  const bw = Math.ceil(w / 4), bh = Math.ceil(h / 4);
  const blockBytes = fmt === 10 ? 8 : 16;
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const c = new Uint8Array(16), a = new Uint8Array(8);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    let o = (by * bw + bx) * blockBytes;
    let alphaBits = 0n;
    if (fmt === 12) {
      a[0] = data[o]; a[1] = data[o + 1];
      for (let i = 2; i < 8; i++) a[i] = a[0] > a[1] ? ((8 - i) * a[0] + (i - 1) * a[1]) / 7 : i < 6 ? ((6 - i) * a[0] + (i - 1) * a[1]) / 5 : i === 6 ? 0 : 255;
      for (let i = 0; i < 6; i++) alphaBits |= BigInt(data[o + 2 + i]) << BigInt(8 * i);
      o += 8;
    }
    const c0 = dv.getUint16(o, true), c1 = dv.getUint16(o + 2, true);
    const unpack = (v: number, k: number) => { c[k * 4] = ((v >> 11) & 31) * 255 / 31; c[k * 4 + 1] = ((v >> 5) & 63) * 255 / 63; c[k * 4 + 2] = (v & 31) * 255 / 31; c[k * 4 + 3] = 255; };
    unpack(c0, 0); unpack(c1, 1);
    const four = c0 > c1 || fmt === 12;
    for (let k = 0; k < 3; k++) {
      c[8 + k] = four ? (2 * c[k] + c[4 + k]) / 3 : (c[k] + c[4 + k]) / 2;
      c[12 + k] = four ? (c[k] + 2 * c[4 + k]) / 3 : 0;
    }
    c[11] = 255; c[15] = four ? 255 : 0;
    const bits = dv.getUint32(o + 4, true);
    for (let p = 0; p < 16; p++) {
      const x = bx * 4 + (p & 3), y = by * 4 + (p >> 2);
      if (x >= w || y >= h) continue;
      const ci = (bits >> (2 * p)) & 3, d = (y * w + x) * 4;
      out[d] = c[ci * 4]; out[d + 1] = c[ci * 4 + 1]; out[d + 2] = c[ci * 4 + 2];
      out[d + 3] = fmt === 12 ? a[Number((alphaBits >> BigInt(3 * p)) & 7n)] : c[ci * 4 + 3];
    }
  }
  const tex = new THREE.DataTexture(out, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.generateMipmaps = true;
  return applySettings(tex, t, true);
}
