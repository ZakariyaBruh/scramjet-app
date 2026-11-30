// Accessibility audit, automated tier (axe-core, WCAG 2.2 A and AA rules) over the pages and
// states that matter. Needs the dev server running (`whop apps dev`) and Playwright.
//   node scripts/a11y.mjs [baseUrl]
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire('/opt/node-tools/node_modules/');
const { chromium } = require('playwright');
const axeSource = readFileSync(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const base = process.argv[2] || 'http://localhost:3000';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
const browser = await chromium.launch();
let total = 0;

async function audit(page, label) {
  await page.evaluate(axeSource);
  const result = await page.evaluate(async (tags) => await window.axe.run(document, { runOnly: { type: 'tag', values: tags } }), TAGS);
  console.log(`\n## ${label}: ${result.violations.length} violations, ${result.passes.length} rules passed, ${result.incomplete.length} need a human`);
  for (const v of result.violations) {
    total += v.nodes.length;
    console.log(`  [${v.impact}] ${v.id}: ${v.help} (${v.nodes.length})`);
    for (const n of v.nodes.slice(0, 3)) console.log(`      ${n.target.join(' ')}  ${(n.failureSummary || '').split('\n')[1] || ''}`.slice(0, 220));
  }
  for (const i of result.incomplete) console.log(`  (needs a human) ${i.id}: ${i.help} (${i.nodes.length})`);
}

for (const [w, h] of [[1440, 900], [390, 844]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  const page = await ctx.newPage();
  for (const path of ['/', '/collections/all', '/products/moon-phases-sweatshirt', '/products/moon-calendar-desk-mat-2027', '/policies/refund-policy', '/refer', '/follow', '/contact', '/moon', '/moon/1996-03-10', '/moon/2027', '/no-such-page']) {
    await page.goto(base + path, { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);
    await audit(page, `${path} @${w}`);
  }
  if (w === 1440) {
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Nov|Dec|date/i }).first().click();
    await page.waitForTimeout(500);
    await audit(page, 'home, date picker open');
    await page.keyboard.press('Escape');
    await page.goto(base + '/products/moon-phases-sweatshirt', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Details/ }).click();
    await page.waitForTimeout(500);
    await audit(page, 'product, details open');
    // Stock stays at zero until launch, so nothing can be bought: save one line in the cart and open it.
    await page.evaluate(() => localStorage.setItem('storefront-cart', JSON.stringify({ state: { lines: [{ planId: 'plan_test', title: 'Moon phases sweatshirt, Sand / M', quantity: 1 }] }, version: 2 })));
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(800);
    await page.getByRole('button', { name: /^Cart/ }).click();
    await page.waitForTimeout(1000);
    await audit(page, 'product, cart sheet open');
  }
  await ctx.close();
}
await browser.close();
console.log(`\nTOTAL violating nodes: ${total}`);
