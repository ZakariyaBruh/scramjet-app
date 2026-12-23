// decode every built sound in the browser (its own decoder, then the fallback) and compare lengths
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto('http://127.0.0.1:8765/');
  await page.waitForFunction(() => window.Ogg && window.Sound);
  const r = await page.evaluate(async () => {
    const t = await (await fetch('data/sound/events.json')).json();
    const files = [...new Set(Object.values(t.defs).flat().map(w => `data/sound/${t.banks[w[0]]}/${w[1]}.vpk`))];
    const ctx = new OfflineAudioContext(1, 1, 48000);
    const out = { files: files.length, native: 0, wasm: 0, bad: [] };
    const tag = document.createElement('script'); tag.src = 'vorbis.js';
    await new Promise(ok => { tag.onload = ok; document.head.appendChild(tag); });
    const m = await VorbisModule();
    for (const f of files) {
      const a = await (await fetch(f)).arrayBuffer(), v = new DataView(a);
      const want = v.getUint32(13, true) / v.getUint32(9, true);
      const ogg = Ogg.fromPackets(a, t.setups);
      try {
        const b = await ctx.decodeAudioData(ogg.slice().buffer);
        if (Math.abs(b.duration - want) < 0.03) out.native++; else out.bad.push([f, 'native', b.duration, want]);
      } catch (e) { out.bad.push([f, 'native', String(e)]); }
      const input = m._malloc(ogg.length), head = m._malloc(12);
      m.HEAPU8.set(ogg, input);
      const n = m._vorbis_decode(input, ogg.length, head, head + 4, head + 8);
      const rate = m.HEAP32[(head + 4) >> 2], pcm = m.HEAP32[(head + 8) >> 2];
      if (n > 0 && Math.abs(n / rate - want) < 0.05) out.wasm++; else out.bad.push([f, 'wasm', n / rate, want]);
      m._free(input); if (n > 0) m._free(pcm); m._free(head);
    }
    out.badCount = out.bad.length; out.bad = out.bad.slice(0, 8);
    return out;
  });
  console.log(JSON.stringify(r));
  await browser.close();
})();
