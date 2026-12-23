// Puts the Ogg headers FMOD stripped back around a sample's Vorbis packets.
// The audio data itself is not touched.
'use strict';
(root => {
  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let r = i << 24;
    for (let j = 0; j < 8; j++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
    crcTable[i] = r >>> 0;
  }
  const bytes = s => Uint8Array.from(s, c => c.charCodeAt(0));
  const fromBase64 = s => typeof atob === 'function' ? bytes(atob(s)) : new Uint8Array(Buffer.from(s, 'base64'));

  function headers(channels, rate) {
    const id = new Uint8Array(30), view = new DataView(id.buffer);
    id.set(bytes('\x01vorbis'));
    id[11] = channels;
    view.setUint32(12, rate, true);
    id[28] = 0xB8;                 // block sizes 256 and 2048
    id[29] = 1;
    const comment = new Uint8Array(16);
    comment.set(bytes('\x03vorbis'));
    comment[15] = 1;
    return [id, comment];
  }

  // setups: {id: [base64 setup packet, [block size of mode 0, of mode 1]]}
  function toOgg(buffer, setups) {
    const data = new Uint8Array(buffer), view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    if (String.fromCharCode(data[0], data[1], data[2], data[3]) !== 'VPK1') return null;
    const [setup64, sizes] = setups[view.getUint32(4, true)];
    const channels = data[8], rate = view.getUint32(9, true), total = view.getUint32(13, true);
    const packets = [];
    let at = 17, granule = 0, previous = 0;
    while (at + 2 <= data.length) {
      const n = view.getUint16(at, true);
      at += 2;
      if (!n || n === 0xFFFF || at + n > data.length) break;
      const size = sizes[(data[at] >> 1) & 1];
      if (previous) granule += (previous + size) / 4;
      previous = size;
      packets.push([data.subarray(at, at + n), granule]);
      at += n;
    }
    if (packets.length && total < granule) packets[packets.length - 1][1] = total;

    const pages = [];
    let sequence = 0, lacing = [], body = [], pageGranule = 0, length = 0;
    function flush(flags) {
      if (!lacing.length) return;
      const page = new Uint8Array(27 + lacing.length + length), v = new DataView(page.buffer);
      page.set(bytes('OggS'));
      page[5] = flags;
      v.setUint32(6, pageGranule >>> 0, true);
      v.setUint32(10, Math.floor(pageGranule / 4294967296), true);
      v.setUint32(14, 1, true);
      v.setUint32(18, sequence++, true);
      page[26] = lacing.length;
      page.set(lacing, 27);
      let o = 27 + lacing.length;
      for (const p of body) { page.set(p, o); o += p.length; }
      let crc = 0;
      for (let i = 0; i < page.length; i++) crc = ((crc << 8) ^ crcTable[(crc >>> 24) ^ page[i]]) >>> 0;
      v.setUint32(22, crc, true);
      pages.push(page);
      lacing = []; body = []; length = 0;
    }
    function add(packet, g) {
      const segments = Math.floor(packet.length / 255) + 1;
      if (lacing.length + segments > 255) flush(0);
      for (let i = 1; i < segments; i++) lacing.push(255);
      lacing.push(packet.length % 255);
      body.push(packet); length += packet.length; pageGranule = g;
    }
    const [id, comment] = headers(channels, rate);
    add(id, 0); flush(2);
    add(comment, 0); add(fromBase64(setup64), 0); flush(0);
    for (let i = 0; i < packets.length; i++) {
      add(packets[i][0], packets[i][1]);
      if (i === packets.length - 1) flush(4);
      else if (length > 4000) flush(0);
    }
    const out = new Uint8Array(pages.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of pages) { out.set(p, o); o += p.length; }
    return out;
  }
  root.Ogg = { fromPackets: toOgg };
})(typeof window !== 'undefined' ? window : module.exports);
