// The animated parts, checked as behaviour: nothing overflows sideways at phone width, and with "reduce motion" on the hero
// words and ticker stay still. Needs the dev server.   node scripts/motion.mjs [baseUrl]
import { createRequire } from 'node:module';
const require = createRequire('/opt/node-tools/node_modules/');
const { chromium } = require('playwright');
const base = process.argv[2] || 'http://localhost:3000';
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); };
const browser = await chromium.launch();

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
  }));
  check('the headline words do not animate', info.word === 'none', info.word);
  check('the ticker does not scroll', info.ticker === 'none', info.ticker);
  await page.close();
}
await browser.close();
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
