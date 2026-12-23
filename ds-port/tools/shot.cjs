// drive the port in headless Chromium. usage: node shot.cjs script.json
const { chromium } = require('playwright');
const fs = require('fs');
const S = (process.env.DSPORT_WORK || '.') + '/';
(async () => {
  const ctx = await chromium.launchPersistentContext(S + 'build/' + (process.env.DSPROFILE || 'profile'), {
    viewport: { width: 1080, height: 810 }, deviceScaleFactor: 1,
    args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
  });
  const page = await ctx.newPage();
  const msgs = [];
  page.on('console', m => msgs.push(m.type() + ': ' + m.text().slice(0, 900)));
  page.on('pageerror', e => msgs.push('pageerror: ' + e.stack));
  await page.goto('http://127.0.0.1:8765/');
  const steps = JSON.parse(fs.readFileSync(process.argv[2]));
  for (const [op, a, b] of steps) {
    if (op === 'wait') await page.waitForTimeout(a);
    else if (op === 'shot') await page.screenshot({ path: S + 'shots/' + a + '.png' });
    else if (op === 'click') { await page.mouse.move(a, b); await page.waitForTimeout(400); await page.mouse.down(); await page.waitForTimeout(150); await page.mouse.up(); }
    else if (op === 'key') { await page.keyboard.down(a); await page.waitForTimeout(b || 120); await page.keyboard.up(a); }
    else if (op === 'info') console.log('info', await page.evaluate(() => JSON.stringify({ info: __ds.info, errors: __ds.errors.slice(0, 3), stats: __ds.stats })));
    else if (op === 'eval') console.log(await page.evaluate(a));
    else if (op === 'dump') { await page.evaluate(() => __ds.capture = true); await page.waitForFunction(() => __ds.dump, null, { timeout: 20000 }); console.log(await page.evaluate(() => { const d = __ds.dump; __ds.dump = null; return d; })); }
    else if (op === 'log') console.log(await page.evaluate(n => __ds.log.slice(-n).join('\n'), a));
    else if (op === 'until') { try { await page.waitForFunction(x => window.__ds && __ds.info.includes(x), a, { timeout: b || 60000 }); } catch (e) { console.log('timeout waiting for', a); } }
  }
  console.log(msgs.slice(0, 30).join('\n'));
  await ctx.close();
})();
