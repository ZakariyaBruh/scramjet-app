// A date and size that were added before. Whop allows one variant for a set of attribute values on a product, so the
// first add of a date is made with the plain date and a repeat of it (the same buyer again, someone with the same date,
// the same date with another message, two adds at the same moment) with a short reference after the date. Every add is
// a variant of its own: the cart holds them all and each prices at the shelf price. It makes eight variants on Whop and
// deletes them afterwards. A visitor may make twelve an hour, so on the dev server the shoppers are told apart by the
// address they come from (cf-connecting-ip). On the live site Cloudflare refuses a call that brings that header itself
// (error 1000, a 403 that never reaches the shop, which the page shows as "We couldn't make that just now"), so there the
// shoppers share the one limit of the address this runs from.
//   node scripts/repeat-date.mjs [baseUrl]
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const require = createRequire('/opt/node-tools/node_modules/');
const { chromium } = require('playwright');
const base = process.argv[2] || 'http://localhost:3000';
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); };
const whop = (...args) => JSON.parse(execFileSync('whop', [...args, '--format', 'json'], { encoding: 'utf8' }));
const accountId = JSON.parse(readFileSync('catalog/catalog.json', 'utf8')).whop_account_id;

// A date nobody has added: the first add of it must be the plain date.
const pad = (n) => String(n).padStart(2, '0');
const randomDay = () => `${1950 + Math.floor(Math.random() * 60)}-${pad(1 + Math.floor(Math.random() * 12))}-${pad(1 + Math.floor(Math.random() * 28))}`;
// The date and four letters or digits that are not easily misread (src/personalise.server.ts).
const referenced = (value, day) => new RegExp(`^${day} [A-HJ-NP-Z2-9]{4}$`).test(value ?? '');
const quoteOf = (planId) => whop('payment-quotes', 'create', '--account_id', accountId, '--line_items', JSON.stringify([{ variant_id: planId, quantity: 1 }]), '--shipping_address', JSON.stringify({ country: 'US', state: 'TX', postal_code: '78701', city: 'Austin', line1: '1 Test St', name: 'T B' }));

const browser = await chromium.launch();
const made = [];
const linesOf = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('storefront-cart') ?? '{"state":{"lines":[]}}').state.lines);

// A shopper with an address of their own as far as the dev server can tell. Only the calls that make a variant carry it,
// and only on the dev server: Cloudflare refuses the header on the live site.
const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(base);
async function shopper(ip) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  if (local) await context.route('**/_serverFn/**', (route) => route.continue({ headers: { ...route.request().headers(), 'cf-connecting-ip': ip } }));
  return context.newPage();
}

// The poster with the date picked, as the home page sends it, and a message typed if there is one.
async function open(page, day, message = null) {
  await page.goto(`${base}/products/birthday-moon-poster?date=${day}`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => { const b = [...document.querySelectorAll('button')].find((x) => (x.textContent || '').trim() === 'Add to cart'); return !!b && Object.keys(b).some((k) => k.startsWith('__reactFiber')); });
  if (message) await page.locator('#birthday-message').fill(message);
}

// Presses Add to cart and returns the line the cart got, or what the page said instead.
async function press(page) {
  const before = (await linesOf(page)).length;
  await page.getByRole('button', { name: 'Add to cart' }).click();
  try {
    await page.waitForFunction((n) => JSON.parse(localStorage.getItem('storefront-cart') ?? '{"state":{"lines":[]}}').state.lines.length > n, before, { timeout: 30000 });
  } catch {
    return { failed: (await page.getByText(/couldn.t make that|too many|busy/i).first().textContent().catch(() => null)) ?? 'no cart line and no message' };
  }
  const line = (await linesOf(page)).at(-1);
  made.push(line.planId);
  return line;
}

try {
  // 1. One buyer adds the same date and size again and again, then with messages.
  const day = randomDay();
  const buyer = await shopper('198.51.100.11');
  const adds = [];
  for (const message of [null, null, null, 'Happy birthday, Sam', 'Happy birthday, Sam', 'Love, Alex']) {
    await open(buyer, day, message);
    adds.push(await press(buyer));
  }
  check('six adds of one date and size: the cart takes every one', adds.every((line) => line.planId), adds.map((line) => line.failed ?? 'ok').join(', '));
  if (adds.every((line) => line.planId)) {
    const variants = adds.map((line) => whop('variants', 'get', line.planId));
    const dates = variants.map((v) => v.attributes?.date);
    check('each add is a variant of its own', new Set(adds.map((line) => line.planId)).size === 6);
    check('the first add of a date is made with the plain date', dates[0] === day, dates[0]);
    check('a repeat is made with a short reference after the date, a different one each time', dates.slice(1).every((value) => referenced(value, day)) && new Set(dates).size === 6, dates.join(' | '));
    check('every one carries the date, the shelf price, the Printify ids and a title the cart can show',
      variants.every((v) => v.metadata?.birthday === day && Number(v.initial_price) === 32 && v.visibility === 'hidden' && !!v.metadata?.printify_variant_id && v.title.length <= 30 && v.product?.id === variants[0].product?.id),
      variants.map((v) => v.title).join(' | '));
    check('a message stays with its own add and the others have none', [0, 1, 2].every((i) => !variants[i].metadata?.message) && variants[3].metadata?.message === 'Happy birthday, Sam' && variants[4].metadata?.message === 'Happy birthday, Sam' && variants[5].metadata?.message === 'Love, Alex', variants.map((v) => v.metadata?.message ?? '-').join(' | '));
    check('the sku tells with a message from without', variants[0].sku === `birthday-moon-poster-${day}` && variants[3].sku === `birthday-moon-poster-${day}-msg`, `${variants[0].sku} / ${variants[3].sku}`);
    check('the cart holds all six lines', (await linesOf(buyer)).length === 6);
    check('a repeat can be quoted at the shelf price', quoteOf(adds[1].planId).subtotal?.amount === '32.00');
    check('so can one with a message', quoteOf(adds[3].planId).subtotal?.amount === '32.00');

    // The cart's Check out reaches a checkout that prices all six.
    await buyer.getByRole('dialog').getByText(/^Check out$/).click();
    await buyer.waitForURL(/checkout/, { timeout: 30000 });
    await buyer.getByText(/\$192\.00/).first().waitFor({ timeout: 40000 }).catch(() => {});
    check('checkout prices the six lines together', (await buyer.getByText(/\$192\.00/).count()) > 0, buyer.url().slice(0, 90));
  }

  // 2. Two buyers with the same date press Add to cart at the same moment: both get a variant.
  const day2 = randomDay();
  const [one, two] = [await shopper('198.51.100.12'), await shopper('198.51.100.13')];
  await Promise.all([open(one, day2), open(two, day2)]);
  const both = await Promise.all([press(one), press(two)]);
  check('two adds of a new date at the same moment: both are made', both.every((line) => line.planId) && both[0].planId !== both[1]?.planId, both.map((line) => line.failed ?? 'ok').join(', '));
  if (both.every((line) => line.planId)) {
    const dates = both.map((line) => whop('variants', 'get', line.planId).attributes?.date);
    check('one has the plain date and the other a reference', dates.filter((value) => value === day2).length === 1 && dates.filter((value) => referenced(value, day2)).length === 1, dates.join(' | '));
  }
} finally {
  for (const id of made) { try { whop('variants', 'delete', id); } catch {} }
  await browser.close();
}
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
