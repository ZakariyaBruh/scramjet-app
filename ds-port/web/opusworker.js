// Decodes the small build's sounds away from the page's own thread.
'use strict';
const q = self.location.search;
importScripts('opusdec.js' + q);
const ready = OpusModule({ locateFile: f => f + q });
onmessage = ({ data: { id, file } }) => ready.then(m => {
  const b = new Uint8Array(file), v = new DataView(file);          // 'OPK1', channels, pre-skip, length, packets
  const channels = b[4], skip = v.getUint16(5, true), frames = v.getUint32(7, true), n = b.length - 11;
  const at = m._malloc(n + 4), got = m._malloc(4);
  m.HEAPU8.set(b.subarray(11), at);
  const p = m._opus_all(at, n, channels, skip, frames, got);
  const count = m.HEAP32[got >> 2], out = [];
  for (let c = 0; c < channels && p; c++) {
    const to = new Float32Array(count);
    for (let i = 0, j = (p >> 2) + c; i < count; i++, j += channels) to[i] = m.HEAPF32[j];
    out.push(to);
  }
  m._free(at); m._free(got); if (p) m._free(p);
  postMessage({ id, out, ok: !!p && count > 0 }, out.map(a => a.buffer));
}).catch(e => postMessage({ id, ok: false, error: String(e) }));
