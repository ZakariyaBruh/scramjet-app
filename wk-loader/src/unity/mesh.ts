// Decode a Unity Mesh object into a three.js BufferGeometry.
// Unity is left-handed; we mirror X and flip triangle winding to go right-handed.

import * as THREE from "three";
import type { GameLibrary } from "./library";
import type { UObj } from "./typetree";

// VertexFormat (Unity 2019+): byte size per component.
const FORMAT_SIZE = [4, 2, 1, 1, 2, 2, 1, 1, 2, 2, 4, 4];

const CH_POSITION = 0, CH_NORMAL = 1, CH_COLOR = 3, CH_UV0 = 4, CH_UV1 = 5;

function halfToFloat(h: number) {
  const s = (h & 0x8000) ? -1 : 1, e = (h >> 10) & 0x1f, f = h & 0x3ff;
  if (e === 0) return s * 2 ** -14 * (f / 1024);
  if (e === 31) return f ? NaN : s * Infinity;
  return s * 2 ** (e - 15) * (1 + f / 1024);
}

function readComponent(dv: DataView, off: number, format: number): number {
  switch (format) {
    case 0: return dv.getFloat32(off, true);
    case 1: return halfToFloat(dv.getUint16(off, true));
    case 2: return dv.getUint8(off) / 255;
    case 3: return Math.max(dv.getInt8(off) / 127, -1);
    case 4: return dv.getUint16(off, true) / 65535;
    case 5: return Math.max(dv.getInt16(off, true) / 32767, -1);
    case 6: return dv.getUint8(off);
    case 7: return dv.getInt8(off);
    case 8: return dv.getUint16(off, true);
    case 9: return dv.getInt16(off, true);
    case 10: return dv.getUint32(off, true);
    case 11: return dv.getInt32(off, true);
    default: return 0;
  }
}

export interface DecodedMesh {
  geometry: THREE.BufferGeometry;
  /** Index range per Unity submesh, in the geometry's index buffer. */
  submeshes: { start: number; count: number }[];
}

export async function decodeMesh(lib: GameLibrary, mesh: UObj): Promise<DecodedMesh | undefined> {
  const vd = mesh.m_VertexData;
  const vertexCount: number = vd.m_VertexCount;
  if (!vertexCount) return undefined;
  if (mesh.m_CompressedMesh?.m_Vertices?.m_NumItems > 0) {
    console.warn(`mesh ${mesh.m_Name}: compressed meshes not supported`);
    return undefined;
  }

  let data: Uint8Array | undefined = vd.m_DataSize;
  if (!data || data.length === 0) data = await lib.readStream(mesh.m_StreamData);
  if (!data) return undefined;

  const channels: { stream: number; offset: number; format: number; dimension: number }[] =
    vd.m_Channels.map((c: UObj) => ({ stream: c.stream, offset: c.offset, format: c.format, dimension: c.dimension & 0xf }));

  // Streams are laid out back to back, each aligned to 16 bytes.
  const streamCount = Math.max(0, ...channels.map((c) => c.stream + 1));
  const strides: number[] = [], offsets: number[] = [];
  let off = 0;
  for (let s = 0; s < streamCount; s++) {
    let stride = 0;
    for (const c of channels) if (c.stream === s && c.dimension) stride += FORMAT_SIZE[c.format] * c.dimension;
    strides.push(stride); offsets.push(off);
    off += vertexCount * stride;
    off = (off + 15) & ~15;
  }

  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const readChannel = (idx: number, want: number) => {
    const c = channels[idx];
    if (!c || !c.dimension) return undefined;
    const out = new Float32Array(vertexCount * want);
    const size = FORMAT_SIZE[c.format];
    const n = Math.min(want, c.dimension);
    for (let v = 0; v < vertexCount; v++) {
      const base = offsets[c.stream] + v * strides[c.stream] + c.offset;
      for (let k = 0; k < n; k++) out[v * want + k] = readComponent(dv, base + k * size, c.format);
    }
    return out;
  };

  const geometry = new THREE.BufferGeometry();
  const pos = readChannel(CH_POSITION, 3);
  if (!pos) return undefined;
  for (let i = 0; i < pos.length; i += 3) pos[i] = -pos[i];
  geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3));

  const nrm = readChannel(CH_NORMAL, 3);
  if (nrm) {
    for (let i = 0; i < nrm.length; i += 3) nrm[i] = -nrm[i];
    geometry.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
  }
  const uv = readChannel(CH_UV0, 2);
  if (uv) geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  const uv1 = readChannel(CH_UV1, 2);
  if (uv1) geometry.setAttribute("uv1", new THREE.BufferAttribute(uv1, 2));
  const col = readChannel(CH_COLOR, 4);
  if (col) geometry.setAttribute("color", new THREE.BufferAttribute(col, 4));

  // Indices: add each submesh's base vertex, flip winding.
  const ib: Uint8Array = mesh.m_IndexBuffer;
  const wide = mesh.m_IndexFormat === 1;
  const idv = new DataView(ib.buffer, ib.byteOffset, ib.byteLength);
  const total = ib.length / (wide ? 4 : 2);
  const indices = new Uint32Array(total);
  const submeshes: DecodedMesh["submeshes"] = [];
  for (const sm of mesh.m_SubMeshes) {
    const start = sm.firstByte / (wide ? 4 : 2);
    const count = sm.topology === 0 ? sm.indexCount - (sm.indexCount % 3) : 0; // triangles only
    for (let i = 0; i < count; i++) {
      const raw = wide ? idv.getUint32((start + i) * 4, true) : idv.getUint16((start + i) * 2, true);
      indices[start + i] = raw + sm.baseVertex;
    }
    for (let i = 0; i < count; i += 3) {
      const t = indices[start + i + 1];
      indices[start + i + 1] = indices[start + i + 2];
      indices[start + i + 2] = t;
    }
    submeshes.push({ start, count });
  }
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  if (!nrm) geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  geometry.name = mesh.m_Name;
  return { geometry, submeshes };
}

/** Stand-ins for Unity's built-in primitive meshes, by path ID in "unity default resources". */
export function builtinMesh(pathID: bigint): DecodedMesh | undefined {
  let g: THREE.BufferGeometry | undefined;
  switch (pathID) {
    case 10202n: g = new THREE.BoxGeometry(1, 1, 1); break;
    case 10206n: g = new THREE.CylinderGeometry(0.5, 0.5, 2, 24); break;
    case 10207n: g = new THREE.SphereGeometry(0.5, 24, 16); break;
    case 10208n: g = new THREE.CapsuleGeometry(0.5, 1, 8, 16); break;
    case 10209n: g = new THREE.PlaneGeometry(10, 10).rotateX(-Math.PI / 2); break;
    case 10210n: g = new THREE.PlaneGeometry(1, 1).rotateY(Math.PI); break;
  }
  if (!g) return undefined;
  return { geometry: g, submeshes: [{ start: 0, count: g.index!.count }] };
}
