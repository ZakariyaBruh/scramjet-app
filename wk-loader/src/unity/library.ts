// The set of game files the user picked, indexed by file name, with PPtr resolution.

import { readRange } from "./binary";
import { SerializedFile, type PPtr } from "./serialized";
import type { UObj } from "./typetree";

export const basename = (p: string) => p.replace(/\\/g, "/").split("/").pop()!.toLowerCase();

export class GameLibrary {
  private files = new Map<string, Blob>();
  private opened = new Map<string, Promise<SerializedFile | undefined>>();

  constructor(files: Iterable<{ name: string; blob: Blob }>) {
    for (const f of files) this.files.set(basename(f.name), f.blob);
  }

  has(name: string) { return this.files.has(basename(name)); }

  /** Scene files level0, level1, ... in build order. */
  sceneNames(): string[] {
    return [...this.files.keys()]
      .filter((n) => /^level\d+$/.test(n))
      .sort((a, b) => Number(a.slice(5)) - Number(b.slice(5)));
  }

  assetFileNames(): string[] {
    return [...this.files.keys()].filter((n) => /^(sharedassets\d+|resources)\.assets$/.test(n)).sort();
  }

  open(name: string): Promise<SerializedFile | undefined> {
    const key = basename(name);
    let p = this.opened.get(key);
    if (!p) {
      const blob = this.files.get(key);
      p = blob ? SerializedFile.open(key, blob) : Promise.resolve(undefined);
      this.opened.set(key, p);
    }
    return p;
  }

  /** Free parsed-object caches in every opened file. */
  async trim() {
    for (const p of this.opened.values()) (await p)?.trim();
  }

  /** Follow a PPtr from `from` to the object it points at, if that file was provided. */
  async deref(from: SerializedFile, ptr: PPtr | undefined): Promise<UObj | undefined> {
    if (!ptr || ptr.m_PathID === 0n) return undefined;
    let file: SerializedFile | undefined = from;
    if (ptr.m_FileID !== 0) {
      const ext = from.externals[ptr.m_FileID - 1];
      if (!ext) return undefined;
      file = await this.open(ext);
    }
    return file?.read(ptr.m_PathID);
  }

  /** Read bytes stored outside the serialized file (.resS / .resource). */
  async readStream(info: { offset: bigint; size: number; path: string }): Promise<Uint8Array | undefined> {
    if (!info || !info.path || info.size === 0) return undefined;
    const blob = this.files.get(basename(info.path));
    if (!blob) return undefined;
    return readRange(blob, Number(info.offset), info.size);
  }
}
