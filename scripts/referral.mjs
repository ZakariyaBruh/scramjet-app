// Exercises the referral page against the running dev server and Whop itself: a bad email is refused,
// an email with no paid order gets no link, a test customer gets a link, asking again gives the same link,
// and Whop holds a promo code with the right percentage and first-order-only settings. The throwaway code
// is archived afterwards. Start the dev server with REFERRAL_TEST_MODE=1 so `@referral.test` addresses
// count as customers (production never sets it).   node scripts/referral.mjs [baseUrl]
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const require = createRequire('/opt/node-tools/node_modules/');
const { chromium } = require('playwright');
const base = process.argv[2] || 'http://localhost:3000';
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); };
const email = `test-${Date.now()}@referral.test`;
const friendPercent = JSON.parse(readFileSync('catalog/referral.json', 'utf8')).friend_percent;

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
await page.goto(base + '/refer', { waitUntil: 'networkidle' });
await page.waitForFunction(() => { const el = document.querySelector('#refer-email'); return !!el && Object.keys(el).some((k) => k.startsWith('__reactFiber')); });

await page.fill('#refer-email', 'not an email');
await page.getByRole('button', { name: 'Get my link' }).click();
await page.waitForSelector('[role="alert"]');
check('a bad email is refused', /doesn't look like an email/.test(await page.locator('[role="alert"]').textContent()));

await page.fill('#refer-email', 'someone-who-never-ordered@example.com');
await page.getByRole('button', { name: /Get my link/ }).click();
await page.waitForFunction(() => /can't find a paid order/.test(document.querySelector('[role="alert"]')?.textContent ?? ''), null, { timeout: 30000 }).catch(() => {});
check('an email with no paid order gets no link', /can't find a paid order/.test((await page.locator('[role="alert"]').textContent()) ?? '') && (await page.locator('input[readonly]').count()) === 0);

const ask = async () => {
  await page.fill('#refer-email', email);
  await page.getByRole('button', { name: /Get my link/ }).click();
  await page.waitForSelector('input[readonly]', { timeout: 30000 });
  return page.locator('input[readonly]').first().inputValue();
};
const first = await ask();
check('a link comes back', /\/\?promoCode=MOON-[A-Z0-9]{6}$/.test(first), first);
const again = await ask();
check('asking again gives the same link', again === first);
check('no lifetime code before a friend has ordered', (await page.getByText('Your lifetime code').count()) === 0);

const code = decodeURIComponent(first.split('promoCode=')[1]);
const list = JSON.parse(execFileSync('whop', ['promo-codes', 'list', '--account_id', JSON.parse(execFileSync('cat', ['catalog/catalog.json'])).whop_account_id, '--status', 'active', '--first', '100', '--format', 'json'], { encoding: 'utf8' }));
const promo = (list.data || []).find((p) => (p.code || '').toLowerCase() === code.toLowerCase());
check('Whop holds the code', !!promo);
if (promo) {
  check(`it is ${friendPercent}% off, first orders only, once per customer`, promo.promo_type === 'percentage' && Math.abs(promo.amount_off - friendPercent / 100) < 1e-9 && promo.new_users_only === true && promo.one_per_customer === true && promo.unlimited_stock === true, JSON.stringify({ type: promo.promo_type, off: promo.amount_off, new: promo.new_users_only, once: promo.one_per_customer, uses: promo.uses }));
  execFileSync('whop', ['promo-codes', 'delete', promo.id, '--format', 'json'], { encoding: 'utf8' });
  console.log('archived the test code');
}
await browser.close();
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
