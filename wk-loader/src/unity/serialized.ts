// Unity SerializedFile parser (format version 22, Unity 2022+/6).
// Reads only the header and object table up front; object bodies are read on demand.

import { BinaryReader, readRange } from "./binary";
import { readTypeTree, treeForClass, type UObj } from "./typetree";

export interface ObjectInfo {
  pathID: bigint;
  byteStart: number;
  byteSize: number;
  classID: number;
}

export interface PPtr { m_FileID: number; m_PathID: bigint }

/** Memory budget for reading files; low-memory mode shrinks both. */
export const READ_BUDGET = {
  /** Files fully loaded into memory below this size; larger ones are read per object. */
  inMemoryLimit: 96 * 1024 * 1024,
  /** How many 8 MB windows of a large file to keep. */
  chunks: 6,
};

export class SerializedFile {
  unityVersion = "";
  version = 0;
  objects = new Map<bigint, ObjectInfo>();
  externals: string[] = [];
  private whole?: Uint8Array;
  private cache = new Map<bigint, UObj>();

  private constructor(readonly name: string, readonly blob: Blob) {}

  static async open(name: string, blob: Blob): Promise<SerializedFile> {
    const f = new SerializedFile(name, blob);
    await f.parseHeader();
    return f;
  }

  private async parseHeader() {
    const head = await readRange(this.blob, 0, 48);
    const h = new BinaryReader(head, false);
    let metadataSize = h.u32();
    h.u32(); // file size (legacy)
    this.version = h.u32();
    h.u32(); // data offset (legacy)
    if (this.version < 22) throw new Error(`${this.name}: unsupported serialized file version ${this.version}`);
    const endian = h.u8();
    h.pos += 3;
    metadataSize = h.u32();
    h.i64(); // file size
    const dataOffset = Number(h.i64());
    h.i64();
    const headerSize = h.pos;

    const meta = await readRange(this.blob, headerSize, metadataSize);
    const r = new BinaryReader(meta, endian === 0, headerSize);
    this.unityVersion = r.cstring();
    r.i32(); // target platform
    const enableTypeTree = r.bool();
    if (enableTypeTree) throw new Error(`${this.name}: files with embedded type trees are not supported yet`);

    const typeCount = r.i32();
    const typeClassIDs: number[] = [];
    for (let i = 0; i < typeCount; i++) {
      const classID = r.i32();
      r.u8(); // stripped
      r.i16(); // script type index
      if (classID === 114) r.pos += 16; // script ID
      r.pos += 16; // old type hash
      typeClassIDs.push(classID);
    }

    const objectCount = r.i32();
    for (let i = 0; i < objectCount; i++) {
      r.align();
      const pathID = r.i64();
      const byteStart = Number(r.i64()) + dataOffset;
      const byteSize = r.u32();
      const typeID = r.i32();
      this.objects.set(pathID, { pathID, byteStart, byteSize, classID: typeClassIDs[typeID] });
    }

    const scriptCount = r.i32();
    for (let i = 0; i < scriptCount; i++) { r.i32(); r.align(); r.i64(); }

    const externalsCount = r.i32();
    for (let i = 0; i < externalsCount; i++) {
      r.cstring();
      r.pos += 16; // guid
      r.i32();
      this.externals.push(r.cstring());
    }

    if (this.blob.size <= READ_BUDGET.inMemoryLimit) {
      this.whole = new Uint8Array(await this.blob.arrayBuffer());
    }
  }

  /** Forget parsed objects and cached file windows (the object table stays). */
  trim() {
    this.cache.clear();
    this.chunks.clear();
  }

  *objectsOfClass(classID: number): Iterable<ObjectInfo> {
    for (const o of this.objects.values()) if (o.classID === classID) yield o;
  }

  /** The first `n` bytes of an object's data (a copy), without parsing it. */
  async head(pathID: bigint, n: number): Promise<Uint8Array | undefined> {
    const info = this.objects.get(pathID);
    if (!info) return undefined;
    const size = Math.min(n, info.byteSize);
    return this.whole
      ? this.whole.slice(info.byteStart, info.byteStart + size)
      : (await this.readChunked(info.byteStart, size)).slice();
  }

  /** Read an object. `keep` false skips the object cache (for one-off scans). */
  async read(pathID: bigint, keep = true): Promise<UObj | undefined> {
    const hit = this.cache.get(pathID);
    if (hit !== undefined) return hit;
    const info = this.objects.get(pathID);
    if (!info) return undefined;
    const tree = treeForClass(info.classID);
    if (!tree) throw new Error(`${this.name}: no type layout for class ${info.classID}`);
    const bytes = this.whole
      ? this.whole.subarray(info.byteStart, info.byteStart + info.byteSize)
      // Copy out of the 8 MB window: a view would keep the whole window alive as long
      // as anything parsed from it (strings, script fields) is.
      : (await this.readChunked(info.byteStart, info.byteSize)).slice();
    // Object data starts 8-byte aligned in the file, so alignment relative to the
    // object start matches alignment relative to the file.
    const r = new BinaryReader(bytes, true, 0);
    const obj = readTypeTree(r, tree);
    // MonoBehaviour: only the base fields have a known layout; keep a cursor at the
    // start of the script's own fields for callers that know what follows.
    if (info.classID === 114) obj.__script = r;
    obj.__pathID = pathID;
    obj.__file = this;
    obj.__classID = info.classID;
    // Heavy objects are decoded once by the caller and cached there instead.
    if (keep && info.classID !== 43 && info.classID !== 28) this.cache.set(pathID, obj);
    return obj;
  }

  // Large files: read 8 MB windows and keep a few, so scanning many small objects
  // (transforms, game objects) doesn't cost one file read each.
  private static CHUNK = 8 * 1024 * 1024;
  private chunks = new Map<number, Promise<Uint8Array>>();

  private async readChunked(start: number, size: number): Promise<Uint8Array> {
    const C = SerializedFile.CHUNK;
    const idx = Math.floor(start / C);
    if (start + size > (idx + 1) * C) return readRange(this.blob, start, size);
    let chunk = this.chunks.get(idx);
    if (chunk) {
      this.chunks.delete(idx); // refresh LRU position
    } else {
      chunk = readRange(this.blob, idx * C, C);
      if (this.chunks.size >= READ_BUDGET.chunks) this.chunks.delete(this.chunks.keys().next().value!);
    }
    this.chunks.set(idx, chunk);
    const bytes = await chunk;
    return bytes.subarray(start - idx * C, start - idx * C + size);
  }
}
