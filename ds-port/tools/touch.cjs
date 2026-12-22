// drive the port like an iPad, with real touch events
const { chromium } = require('playwright');
const fs = require('fs');
const S = (process.env.DSPORT_WORK || '.') + '/';
(async () => {
  const ctx = await chromium.launchPersistentContext(S + 'build/profile', {
    viewport: { width: 1080, height: 810 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true,
    args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
  });
  const page = await ctx.newPage();
  const msgs = [];
  page.on('console', m => m.type() === 'error' && msgs.push(m.text().slice(0, 900)));
  page.on('pageerror', e => msgs.push('pageerror: ' + e.stack));
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await page.goto('http://127.0.0.1:8765/');
  for (const [op, a, b, c] of JSON.parse(fs.readFileSync(process.argv[2]))) {
    if (op === 'wait') await page.waitForTimeout(a);
    else if (op === 'shot') await page.screenshot({ path: S + 'shots/' + a + '.png' });
    else if (op === 'tap') { await touch('touchStart', a, b); await page.waitForTimeout(c || 120); await touch('touchEnd'); }
    else if (op === 'hold') { await touch('touchStart', a, b); await page.waitForTimeout(c); await touch('touchEnd'); }
    else if (op === 'drag') { await touch('touchStart', a[0], a[1]); for (let i = 1; i <= 6; i++) { await touch('touchMove', a[0] + (b[0] - a[0]) * i / 6, a[1] + (b[1] - a[1]) * i / 6); await page.waitForTimeout(60); } await page.waitForTimeout(c || 500); await touch('touchEnd'); }
    else if (op === 'info') console.log('info', await page.evaluate(() => __ds.info));
    else if (op === 'eval') console.log(await page.evaluate(a));
    else if (op === 'until') { try { await page.waitForFunction(x => window.__ds && __ds.info.includes(x), a, { timeout: b || 60000 }); } catch (e) { console.log('timeout waiting for', a); } }
  }
  console.log(msgs.slice(0, 10).join('\n'));
  await ctx.close();
})();
