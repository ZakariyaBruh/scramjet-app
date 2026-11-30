// Loads every key page at two widths and fails on any console error or uncaught exception, which is
// where hydration mismatches show up. The 404 page's own 404 status is expected and ignored.
// Needs the dev server running.   node scripts/console.mjs [baseUrl]
import { createRequire } from 'node:module';
const require = createRequire('/opt/node-tools/node_modules/');
const { chromium } = require('playwright');
const base = process.argv[2] || 'http://localhost:3000';
const pages = ['/', '/collections/all', '/products/moon-phases-poster', '/products/moon-phases-sweatshirt', '/products/triple-moon-tee', '/products/moon-phases-mug', '/policies/refund-policy', '/refer', '/follow', '/contact', '/moon', '/moon/1996-03-10', '/moon/2027', '/no-such-page'];
const browser = await chromium.launch();
let bad = 0;
for (const [w, h] of [[1440, 900], [390, 844]]) {
  for (const path of pages) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      const text = m.text();
      if (path === '/no-such-page' && /status of 404/.test(text)) return;
      // PayPal isn't switched on for the Whop business, so its express button's two lookups fail. The page
      // shows nothing for it. Turn PayPal on in Whop's payment settings and these stop.
      if (m.location().url.includes('payment_method_types/paypal_express')) return;
      errors.push(text.split('\n')[0].slice(0, 200));
    });
    page.on('pageerror', (e) => errors.push('uncaught: ' + String(e).slice(0, 200)));
    await page.goto(base + path, { waitUntil: 'networkidle' });
    await page.waitForTimeout(900);
    console.log(`${errors.length ? 'FAIL' : 'PASS'}  ${path} @${w}${errors.length ? '  ' + errors.join(' | ') : ''}`);
    bad += errors.length;
    await ctx.close();
  }
}
await browser.close();
console.log(bad ? `\n${bad} console errors` : '\nno console errors');
process.exit(bad ? 1 : 0);
