// fast-forward the running game in the browser and watch for errors and memory growth
const { chromium } = require('playwright');
const S = (process.env.DSPORT_WORK || '.') + '/';
(async () => {
  const ctx = await chromium.launchPersistentContext(S + 'build/profile', { viewport: { width: 1080, height: 810 }, args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
  const page = await ctx.newPage();
  await page.goto('http://127.0.0.1:8765/');
  const until = x => page.waitForFunction(v => window.__ds && __ds.info.includes(v), x, { timeout: 90000 });
  const click = async (x, y) => { await page.mouse.move(x, y); await page.waitForTimeout(500); await page.mouse.down(); await page.waitForTimeout(150); await page.mouse.up(); await page.waitForTimeout(2500); };
  await until('MainScreen'); await page.waitForTimeout(1500);
  await click(910, 350); await click(540, 295); await click(540, 457); await until('HUD|1');
  await page.evaluate(() => __ds.lua('GetPlayer().components.health:SetInvincible(true)'));
  const days = +process.argv[2] || 2;
  for (let chunk = 1; chunk <= days * 8; chunk++) {
    const r = await page.evaluate(() => {
      const t = performance.now();
      __ds.lua('local p = GetPlayer() p.components.hunger:SetPercent(1) p.components.sanity:SetPercent(1)');
      for (let i = 0; i < 6; i++) __ds.call('web_frame', 300);
      const state = __ds.lua('print("ST day=" .. (GetClock():GetNumCycles() + 1) .. " " .. GetClock():GetPhase() .. " gc=" .. math.floor(collectgarbage("count") / 1024))').split('ST ').pop().trim();
      return { ms: Math.round((performance.now() - t) / 1800 * 100) / 100, state: state.slice(0, 40), mem: __ds.memory(), errors: __ds.errors.length };
    });
    if (chunk % 2 === 0 || r.errors) console.log(chunk, JSON.stringify(r));
    if (r.errors) { console.log(await page.evaluate(() => __ds.errors.slice(0, 3).join('\n'))); break; }
  }
  await page.screenshot({ path: S + 'shots/soak.png' });
  const saved = await page.evaluate(() => { const t = performance.now(); __ds.call('web_save'); __ds.call('web_frame', 3); return { ms: Math.round(performance.now() - t), errors: __ds.errors.length, mem: __ds.memory() }; });
  console.log('save', JSON.stringify(saved));
  console.log('sound unknown', await page.evaluate(() => [...Sound.unknown].join(' ')));
  await ctx.close();
})();
