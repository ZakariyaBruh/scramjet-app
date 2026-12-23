"""Compare a small build (shrink.py) with the full one it came from.
Usage: checksmall.py <build dir> <small dir> [every Nth file, default 1]
Exact files must match byte for byte, animations up to the rounding of positions (needs node, for the page's own unpacker); sounds are compared for
length, loudness and likeness, pictures for size and error."""
import ctypes, ctypes.util, io, json, os, struct, subprocess, sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
full, small = sys.argv[1:3]
step = int(sys.argv[3]) if len(sys.argv) > 3 else 1
sys.argv = ['x', full, small]
import shrink
from pictures import pixels

op = ctypes.CDLL(ctypes.util.find_library('opus'))
op.opus_decoder_create.restype = ctypes.c_void_p


def opus(b):
    channels, skip, frames = struct.unpack_from('<BHI', b, 4)
    loop, channels = channels >> 7, channels & 127
    toc, start = (b[11:12], 12) if b[3:4] == b'2' else (b'', 11)
    e = ctypes.c_int()
    d = ctypes.c_void_p(op.opus_decoder_create(48000, channels, ctypes.byref(e)))
    buf, out, at = (ctypes.c_float * (5760 * channels))(), [], start
    while at < len(b):
        n = b[at]
        at += 1
        if n >= 252:
            n += 4 * b[at]
            at += 1
        r = op.opus_decode_float(d, toc + b[at:at + n], n + len(toc), buf, 5760, 0)
        if r < 0:
            return None, channels
        out.append(np.frombuffer(buf, np.float32, r * channels).copy())
        at += n
    op.opus_decoder_destroy(d)
    x = np.concatenate(out).reshape(-1, channels)[skip:]
    if loop:      # as opusdec.c does
        w = np.arange(480)[:, None] / 480
        x[:480] = x[:480] * w + x[frames:frames + 480] * (1 - w)
    return x[:frames], channels


setups = json.load(open(os.path.join(full, 'data/sound/events.json')))['setups']


def sound(rel):
    o, channels, rate, total = shrink.ogg(open(os.path.join(full, rel[:-4] + '.vpk'), 'rb').read(), setups)
    a = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', '-', '-ar', '48000', '-f', 'f32le', '-'], input=o, capture_output=True).stdout
    a = np.frombuffer(a, np.float32).reshape(-1, channels)
    b, _ = opus(open(os.path.join(small, rel), 'rb').read())
    if b is None:
        return rel, None
    if len(b) == shrink.LOOP * 48000 and len(a) > len(b) + 48000:      # a shortened loop: find the piece, and compare it past the fade
        import scipy.signal as sig
        k, w = shrink.FADE * 48000, 96000
        m, at = a.mean(1), b[k:k + w].mean(1)
        a = a[max(0, int(np.argmax(sig.fftconvolve(m, at[::-1], 'valid'))) - k):][:len(b)]
        total = len(b) / 48000 * rate
        a, b = a[k:], b[k:]
        total -= k / 48000 * rate
    n = min(len(a), len(b))
    ra, rb = float(np.sqrt((a[:n] ** 2).mean())) if n else 0, float(np.sqrt((b[:n] ** 2).mean())) if n else 0
    like = float((a[:n] * b[:n]).mean() / max(ra * rb, 1e-12))
    return rel, abs(len(b) / 48000 - total / rate) * 1000, 20 * np.log10(max(rb, 1e-6) / max(ra, 1e-6)), like, ra


def picture(rel):
    from PIL import Image
    b = open(os.path.join(small, rel), 'rb').read()
    if b[4:8] != b'ftyp':
        return rel, None
    a = pixels(shrink.raw(os.path.join(full, rel))).astype(int)
    c = np.asarray(Image.open(io.BytesIO(b)).convert('RGBA')).astype(int)
    if a.shape != c.shape:
        return rel, -1
    seen = a.max(2) > 8
    e = float(((a - c) ** 2)[seen].mean()) if seen.any() else 0
    return rel, 10 * np.log10(65025 / max(e, 1e-3))


UNPACK = r'''
// anim.bin: everything the same but the positions, and those within the rounding
function near(a, r) {
  let p = 24;
  const same = (s, e) => a.compare(r, s, e, s, e) === 0;
  if (!same(0, p)) return false;
  for (let i = 0, n = r.readUInt32LE(20); i < n; i++) {
    let q = p; p += 4 + r.readUInt32LE(p) + 9;
    const frames = r.readUInt32LE(p); p += 4;
    if (!same(q, p)) return false;
    for (let f = 0; f < frames; f++) {
      q = p; p += 16; p += 4 + 4 * r.readUInt32LE(p);
      const parts = r.readUInt32LE(p); p += 4;
      if (!same(q, p)) return false;
      for (let e = 0; e < parts; e++, p += 40) {
        if (!same(p, p + 12) || !same(p + 36, p + 40)) return false;
        for (let c = 0; c < 6; c++) if (Math.abs(a.readFloatLE(p + 12 + 4 * c) - r.readFloatLE(p + 12 + 4 * c)) > (c < 4 ? 0.00196 : 0.126)) return false;
      }
    }
  }
  return same(p, r.length);
}
const fs = require('fs'), [,, wasm] = process.argv, list = JSON.parse(fs.readFileSync(0));
WebAssembly.compile(fs.readFileSync(wasm)).then(m => WebAssembly.instantiate(m, {})).then(vm => {
  let bad = 0, n = 0, moved = 0;
  for (const [p, q] of list) {
    let b = new Uint8Array(fs.readFileSync(q)), raw = fs.readFileSync(p);
    if (raw[0] === 31 && raw[1] === 139) raw = require('zlib').gunzipSync(raw);
    if (b[0] === 76 && b[1] === 90 && b[2] === 1) {
      const size = new DataView(b.buffer, b.byteOffset).getUint32(4, true), { memory, base, run } = vm.exports;
      const at = (base() + 15) & ~15, tmp = (at + b.length + 15) & ~15, out = (tmp + size + 19) & ~15, end = b[3] ? out + size : out;
      if (end > memory.buffer.byteLength) memory.grow(Math.ceil((end - memory.buffer.byteLength) / 65536));
      new Uint8Array(memory.buffer).set(b, at);
      const r = run(at, b.length, tmp, out);
      b = r ? Buffer.from(memory.buffer, r, size) : Buffer.alloc(0);
    }
    n++;
    if (fs.readFileSync(q)[3] === 2 && b.length === raw.length) { moved++; if (near(Buffer.from(b), raw)) continue; }
    if (Buffer.compare(Buffer.from(b), raw)) { bad++; console.log('DIFFERENT', p); }
  }
  console.log('exact files', n - moved, 'animations with rounded positions', moved, 'wrong', bad);
});'''

if __name__ == '__main__':
    files = [os.path.relpath(os.path.join(r, f), small) for r, _, fs in os.walk(small) for f in sorted(fs)]
    head = lambda f: open(os.path.join(small, f), 'rb').read(8)
    pics = [f for f in files if f.endswith('.tex')]
    lossy = {f for f in pics if head(f)[4:8] == b'ftyp'}
    exact = [f for f in files if (f.startswith('data') or f.startswith('scripts')) and not f.endswith(('.opk', 'events.json')) and f not in lossy]
    print(subprocess.run(['node', '-e', UNPACK, 'x', os.path.join(small, 'unpack.wasm')], input=json.dumps([[os.path.join(full, f), os.path.join(small, f)] for f in exact]).encode(), capture_output=True).stdout.decode()[-2000:])
    with ProcessPoolExecutor(os.cpu_count()) as pool:
        r = [x for x in pool.map(picture, sorted(lossy)[::step], chunksize=8)]
        v = sorted((x[1], x[0]) for x in r)
        print('pictures', len(v), 'wrong size', sum(x[0] == -1 for x in v), 'error dB: worst', [(round(a, 1), b) for a, b in v[:8]], 'middle %.1f' % v[len(v) // 2][0])
        r = list(pool.map(sound, [f for f in files if f.endswith('.opk')][::step], chunksize=16))
    bad = [x for x in r if x[1] is None]
    r = [x for x in r if x[1] is not None]
    print('sounds', len(r), 'unreadable', len(bad), 'length off by >2 ms', sum(x[1] > 2 for x in r), 'max %.1f ms' % max(x[1] for x in r))
    loud = [x for x in r if x[4] > 1e-3]
    print('loudness changed by >1 dB', sum(abs(x[2]) > 1 for x in loud), 'of', len(loud), 'worst', sorted(((round(float(x[2]), 1), x[0]) for x in loud), key=lambda x: -abs(x[0]))[:6])
    k = sorted((round(x[3], 3), x[0]) for x in loud)
    print('likeness to the original (1 = same wave): worst', k[:6], 'lowest tenth', k[len(k) // 10][0], 'middle', k[len(k) // 2][0])
