// The animated parts, checked as behaviour: the pinned lunar month's highlighted phase and its text agree at
// several scroll positions, nothing overflows sideways at phone width, and with "reduce motion" on the hero
// words, ticker and month stay still. Needs the dev server.   node scripts/motion.mjs [baseUrl]
import { createRequire } from 'node:module';
const require = createRequire('/opt/node-tools/node_modules/');
const { chromium } = require('playwright');
const base = process.argv[2] || 'http://localhost:3000';
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); };
const browser = await chromium.launch();

// 1. The month follows the scroll.
{
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await page.goto(base + '/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  const geo = await page.locator('#month-title').evaluate((el) => { const s = el.closest('section'); const r = s.getBoundingClientRect(); return { top: r.top + scrollY, height: r.height }; });
  check('the month section is taller than the screen, so it can pin', geo.height > 900 * 2.5, `height ${Math.round(geo.height)}px`);
  let agree = true; const seen = [];
  for (const f of [0.05, 0.2, 0.38, 0.5, 0.62, 0.8, 0.95]) {
    await page.evaluate((y) => window.scrollTo(0, y), geo.top + (geo.height - 900) * f);
    await page.waitForTimeout(450);
    const got = await page.evaluate(() => {
      const sec = document.querySelector('#month-title').closest('section');
      const pill = [...sec.querySelectorAll('ol li')].find((li) => li.style.background.includes('--moon'));
      const text = [...sec.querySelectorAll('p')].map((p) => p.textContent).find((t) => /% lit/.test(t)) ?? '';
      const stuck = sec.querySelector('.sticky').getBoundingClientRect().top;
      return { pill: pill?.textContent, text, stuck: Math.round(stuck) };
    });
    seen.push(`${got.pill}`);
    if (!got.pill || !got.text.startsWith(got.pill) || Math.abs(got.stuck) > 2) agree = false;
  }
  check('the highlighted phase matches the text, and the stage stays pinned', agree, seen.join(' > '));
  await page.close();
}

// 2. Phone width: no sideways scroll with all of it on the page.
{
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await page.goto(base + '/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(3200);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check('no sideways scroll on a phone', over <= 0, `overflow ${over}px`);
  await page.close();
}

// 3. Reduced motion: still.
{
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })).newPage();
  await page.goto(base + '/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const info = await page.evaluate(() => ({
    word: getComputedStyle(document.querySelector('.word > span')).animationName,
    ticker: getComputedStyle(document.querySelector('.ticker')).animationName,
    sticky: !!document.querySelector('#month-title').closest('section').querySelector('.sticky'),
    monthH: document.querySelector('#month-title').closest('section').getBoundingClientRect().height,
  }));
  check('the headline words do not animate', info.word === 'none', info.word);
  check('the ticker does not scroll', info.ticker === 'none', info.ticker);
  check('the month is one still moon, not a pinned scroll', !info.sticky && info.monthH < 1100, `height ${Math.round(info.monthH)}px`);
  await page.close();
}
await browser.close();
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
