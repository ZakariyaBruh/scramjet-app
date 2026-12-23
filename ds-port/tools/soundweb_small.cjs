// decode the small build's sounds in the browser with the page's own worker, checking lengths and for silence.
// usage: node soundweb_small.cjs [every Nth, default 1] (serve the small build on port 8765 first)
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch(), page = await browser.newPage();
  await page.goto('http://127.0.0.1:8765/');
  await page.waitForFunction(() => typeof Assets === 'object' && typeof Sound === 'object');
  console.log(JSON.stringify(await page.evaluate(async step => {
    const t = JSON.parse(new TextDecoder().decode(await Assets.unpack(await fetch('data/sound/events.json'))));
    const files = [...new Set(Object.values(t.defs).flat().map(w => `data/sound/${t.banks[w[0]]}/${w[1]}.opk`))].filter((_, i) => i % step === 0);
    const out = { files: files.length, good: 0, silent: 0, bad: [] };
    let next = 0;
    await Promise.all([0, 1, 2, 3].map(async () => {
      const w = new Worker('opusworker.js' + window.BUILD);
      while (next < files.length) {
        const f = files[next++], file = await (await fetch(f)).arrayBuffer(), want = new DataView(file).getUint32(7, true);
        const r = await new Promise(ok => { w.onmessage = e => ok(e.data); w.postMessage({ id: 1, file }, [file]); });
        if (!r.ok || Math.abs(r.out[0].length - want) > 48) { out.bad.push([f, r.ok && r.out[0].length, want]); continue; }
        out.good++;
        if (!r.out.some(c => c.some(x => Math.abs(x) > 1e-3))) out.silent++;
      }
    }));
    out.badCount = out.bad.length; out.bad = out.bad.slice(0, 8);
    return out;
  }, +process.argv[2] || 1)));
  await browser.close();
})();
