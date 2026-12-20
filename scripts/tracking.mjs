// Started-checkout tracking, as the Whop pixel receives it: one initiate_checkout for each press of the cart's
// Check out, with the cart's value and currency and the product and plan, and none for a refresh or a cold
// visit; add_to_cart still goes out from the product page. The pixel is replaced by a recorder in the page, so
// no test event reaches Whop's ad data. The birthday step makes one personalised variant on Whop, which the
// nightly cleanup removes once it is a week old. Needs the dev server running, or pass the live address.
//   node scripts/tracking.mjs [baseUrl]
import { createRequire } from 'node:module';
const require = createRequire('/opt/node-tools/node_modules/');
const { chromium } = require('playwright');
const base = process.argv[2] || 'http://localhost:3000';
const browser = await chromium.launch();
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); };

// src/lib/checkout/pixel.ts keeps the mark of a press under this key.
const START_KEY = 'moonday:checkout-start';

async function visitor() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'en-US', timezoneId: 'America/New_York' });
  const page = await context.newPage();
  const events = [];
  await page.exposeFunction('__pixel', (name, data) => { events.push({ name, data }); });
  // The page's `whop` is a recorder. The hosting's snippet leaves an existing `whop` alone, so on the live
  // site this keeps the real pixel from loading at all.
  await page.addInitScript(() => {
    window.whop = { track: (name, data) => window.__pixel(name, data), setScope() {}, scope: () => ({ track() {} }) };
  });
  return { context, page, events };
}

const named = (events, name) => events.filter((e) => e.name === name);
// The checkout page sends once its opening quote has come. It never goes network-idle (quotes, the payment frame), so wait on load and then a fixed while.
const settle = async (page) => { await page.waitForLoadState('load').catch(() => {}); await page.waitForTimeout(4000); };
const openCart = async (page) => {
  await page.getByRole('button', { name: /^Cart/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Cart' });
  await dialog.waitFor({ state: 'visible', timeout: 15000 });
  return dialog;
};
const goTo = async (page, path, until = 'networkidle') => { await page.goto(base + path, { waitUntil: until, timeout: 90000 }); await page.waitForTimeout(1000); };
const subtotalOf = async (dialog) => {
  const text = await dialog.locator('p').filter({ hasText: /^Subtotal/ }).first().textContent({ timeout: 4000 }).catch(() => null);
  const m = text?.match(/([\d,]+\.\d\d)/);
  return m ? Number(m[1].replace(/,/g, '')) : null;
};
// Add to cart on a product page; the cart opens by itself after the confirmation.
const addToCart = async (page, path) => {
  await goTo(page, path);
  await page.getByRole('button', { name: 'Add to cart' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Cart' });
  await dialog.waitFor({ state: 'visible', timeout: 20000 });
  return dialog;
};

// 1. One product: the steps of the brief, in order.
{
  const { context, page, events } = await visitor();
  const dialog = await addToCart(page, '/products/moon-phases-candle');
  const add = named(events, 'add_to_cart');
  check('product page: add_to_cart is still sent, once, with the variant, product, value and currency',
    add.length === 1 && /^plan_/.test(add[0].data.variant_id ?? '') && /^prod_/.test(add[0].data.product_id ?? '') && add[0].data.value > 0 && add[0].data.currency === 'USD', JSON.stringify(add.map((e) => e.data)));
  check('opening the cart sends no started checkout', named(events, 'initiate_checkout').length === 0);

  const subtotal = await subtotalOf(dialog);
  await dialog.getByRole('link', { name: 'Check out' }).click();
  await page.waitForURL(/\/checkout\//, { timeout: 30000 });
  await settle(page);
  const first = named(events, 'initiate_checkout');
  check('Check out: one initiate_checkout', first.length === 1, `${first.length} sent`);
  const d = first[0]?.data ?? {};
  // The cart shows a subtotal only when it holds a quote; without one the cart's value is the item's price, which add_to_cart carried.
  const cartValue = subtotal ?? add[0]?.data.value;
  check('  with the cart\'s value and currency', typeof d.value === 'number' && d.value > 0 && d.currency === 'USD' && Math.abs(d.value - cartValue) < 0.005, `${d.value} ${d.currency}; the cart holds ${cartValue}${subtotal === null ? ' (its one item\'s price: no subtotal was shown)' : ''}`);
  check('  with the product and the plan', /^prod_/.test(d.product_id ?? '') && /^plan_/.test(d.variant_id ?? '') && d.variant_id === add[0]?.data.variant_id, `${d.product_id} ${d.variant_id}`);
  check('  with an event id of its own', /^checkout_.{8,}/.test(d.event_id ?? ''), d.event_id);
  const checkoutUrl = page.url();

  await page.goBack({ waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  const again = await openCart(page);
  await again.getByRole('link', { name: 'Check out' }).click();
  await page.waitForURL(/\/checkout\//, { timeout: 30000 });
  await settle(page);
  const second = named(events, 'initiate_checkout');
  check('back, then Check out again: one more', second.length === 2, `${second.length} in all`);
  check('  with a new event id', second.length === 2 && second[1].data.event_id !== second[0].data.event_id);

  await page.reload();
  await settle(page);
  check('refreshing the checkout page sends nothing', named(events, 'initiate_checkout').length === 2, `${named(events, 'initiate_checkout').length} in all`);

  await goTo(page, new URL(checkoutUrl).pathname + new URL(checkoutUrl).search, 'load');
  await settle(page);
  check('opening the checkout link cold sends nothing', named(events, 'initiate_checkout').length === 2);

  // A press whose page reloads on the way (a new build loading) still counts once, with its own id.
  await page.evaluate(([key]) => sessionStorage.setItem(key, JSON.stringify({ id: 'checkout_press_test', at: Date.now() })), [START_KEY]);
  await page.reload();
  await settle(page);
  const carried = named(events, 'initiate_checkout');
  check('a press carried over a reload is sent once, with its id', carried.length === 3 && carried[2].data.event_id === 'checkout_press_test', `${carried.length} in all`);
  await page.reload();
  await settle(page);
  check('  and not again on the next refresh', named(events, 'initiate_checkout').length === 3);

  // A press nobody followed up (older than five minutes) is not this page's start.
  await page.evaluate(([key]) => sessionStorage.setItem(key, JSON.stringify({ id: 'checkout_stale_test', at: Date.now() - 10 * 60 * 1000 })), [START_KEY]);
  await page.reload();
  await settle(page);
  check('a stale mark sends nothing', named(events, 'initiate_checkout').length === 3);

  // The cart is where a press comes from. The checkout page has no cart button, so a press cannot come from inside it;
  // if one is ever added there, a press would leave its mark waiting for the next refresh to send it.
  check('the checkout page has no cart button', (await page.getByRole('button', { name: /^Cart/ }).count()) === 0);
  await context.close();
}

// 2. Two products: the event gives the total and names no single plan.
{
  const { context, page, events } = await visitor();
  await addToCart(page, '/products/moon-phases-candle');
  await page.keyboard.press('Escape');
  const dialog = await addToCart(page, '/products/moon-phases-mug');
  const subtotal = await subtotalOf(dialog);
  await dialog.getByRole('link', { name: 'Check out' }).click();
  await page.waitForURL(/\/checkout\//, { timeout: 30000 });
  await settle(page);
  const sent = named(events, 'initiate_checkout');
  const cartValue = subtotal ?? named(events, 'add_to_cart').reduce((sum, e) => sum + e.data.value, 0);
  check('a cart of two products: one initiate_checkout with the total', sent.length === 1 && sent[0].data.currency === 'USD' && !('variant_id' in sent[0].data) && Math.abs(sent[0].data.value - cartValue) < 0.005, `${JSON.stringify(sent.map((e) => e.data))}; the cart holds ${cartValue}`);
  await context.close();
}

// 3. A birthday product once a date is picked (the page opens with the date, as the home page sends it).
// NO_BIRTHDAY=1 leaves this step out, as it makes a variant on Whop each time it runs. Whop allows one variant
// for an item and a date, so each run picks a date of its own (BIRTHDAY_DATE=YYYY-MM-DD sets one); a fixed
// date would be refused on the second run, and on the live shop whenever a buyer had that date already.
const pad = (n) => String(n).padStart(2, '0');
const testDate = process.env.BIRTHDAY_DATE || `${1950 + Math.floor(Math.random() * 60)}-${pad(1 + Math.floor(Math.random() * 12))}-${pad(1 + Math.floor(Math.random() * 28))}`;
if (process.env.NO_BIRTHDAY) {
  console.log('SKIP  birthday product (NO_BIRTHDAY is set)');
} else {
  console.log(`      birthday product: date ${testDate}`);
  const { context, page, events } = await visitor();
  const dialog = await addToCart(page, `/products/birthday-moon-poster?date=${testDate}`);
  check('birthday product: add_to_cart is sent once', named(events, 'add_to_cart').length === 1);
  await dialog.getByRole('link', { name: 'Check out' }).click();
  await page.waitForURL(/\/checkout\//, { timeout: 30000 });
  await settle(page);
  const sent = named(events, 'initiate_checkout');
  check('birthday product: one initiate_checkout, with its plan, value and currency', sent.length === 1 && /^plan_/.test(sent[0].data.variant_id ?? '') && /^prod_/.test(sent[0].data.product_id ?? '') && sent[0].data.value > 0 && sent[0].data.currency === 'USD' && /^checkout_/.test(sent[0].data.event_id ?? ''), JSON.stringify(sent.map((e) => e.data)));
  await page.reload();
  await settle(page);
  check('  and a refresh sends nothing more', named(events, 'initiate_checkout').length === 1);
  await context.close();
}

await browser.close();
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
