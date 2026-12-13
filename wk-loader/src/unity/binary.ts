// Little/big-endian cursor over an in-memory byte range.

const utf8 = new TextDecoder("utf-8");

export class BinaryReader {
  readonly view: DataView;
  pos = 0;
  littleEndian: boolean;
  /** Absolute file offset of bytes[0]; alignment is relative to the file. */
  readonly base: number;

  constructor(readonly bytes: Uint8Array, littleEndian = true, base = 0) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.littleEndian = littleEndian;
    this.base = base;
  }

  get remaining() { return this.bytes.length - this.pos; }

  u8() { return this.view.getUint8(this.pos++); }
  i8() { return this.view.getInt8(this.pos++); }
  bool() { return this.u8() !== 0; }
  u16() { const v = this.view.getUint16(this.pos, this.littleEndian); this.pos += 2; return v; }
  i16() { const v = this.view.getInt16(this.pos, this.littleEndian); this.pos += 2; return v; }
  u32() { const v = this.view.getUint32(this.pos, this.littleEndian); this.pos += 4; return v; }
  i32() { const v = this.view.getInt32(this.pos, this.littleEndian); this.pos += 4; return v; }
  f32() { const v = this.view.getFloat32(this.pos, this.littleEndian); this.pos += 4; return v; }
  f64() { const v = this.view.getFloat64(this.pos, this.littleEndian); this.pos += 8; return v; }
  i64() { const v = this.view.getBigInt64(this.pos, this.littleEndian); this.pos += 8; return v; }
  u64() { const v = this.view.getBigUint64(this.pos, this.littleEndian); this.pos += 8; return v; }

  bytesView(n: number) {
    if (n < 0 || this.pos + n > this.bytes.length) throw new RangeError(`read of ${n} bytes past end`);
    const b = this.bytes.subarray(this.pos, this.pos + n);
    this.pos += n;
    return b;
  }

  cstring() {
    const start = this.pos;
    while (this.bytes[this.pos] !== 0) this.pos++;
    const s = utf8.decode(this.bytes.subarray(start, this.pos));
    this.pos++;
    return s;
  }

  stringOfLength(n: number) { return utf8.decode(this.bytesView(n)); }

  align(n = 4) {
    const abs = this.base + this.pos;
    const pad = (n - (abs % n)) % n;
    this.pos += pad;
  }
}

export async function readRange(blob: Blob, offset: number, length: number): Promise<Uint8Array> {
  return new Uint8Array(await blob.slice(offset, offset + length).arrayBuffer());
}
