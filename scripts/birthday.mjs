// The birthday products against the running dev server and Whop: the page asks for a date, shows what will be made,
// and adding to the cart makes a variant for that date on Whop that quotes at the shelf price. The variant it makes
// is deleted afterwards.   node scripts/birthday.mjs [baseUrl]
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const require = createRequire('/opt/node-tools/node_modules/');
const { chromium } = require('playwright');
const base = process.argv[2] || 'http://localhost:3000';
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); };
const whop = (...args) => JSON.parse(execFileSync('whop', [...args, '--format', 'json'], { encoding: 'utf8' }));
// A date that was added before is made with a short reference after it (src/personalise.server.ts, scripts/repeat-date.mjs),
// so a variant an earlier run left for this date does not fail this one.
const sameDate = (value) => value === '1996-03-10' || /^1996-03-10 [A-HJ-NP-Z2-9]{4}$/.test(value ?? '');

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
const made = [];
try {
  await page.goto(base + '/products/birthday-moon-poster', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => { const b = [...document.querySelectorAll('button')].find((x) => /Pick a date/.test(x.textContent || '')); return !!b && Object.keys(b).some((k) => k.startsWith('__reactFiber')); });
  check('the button waits for a date', await page.getByRole('button', { name: 'Pick a date first' }).isDisabled());
  check('no ordinary express checkout is offered', (await page.getByText(/Express|Apple Pay|Google Pay/i).count()) === 0);

  await page.getByRole('button', { name: /^Pick a date$/ }).click();
  const selects = page.locator('select');
  await selects.nth(1).selectOption('1996');
  await selects.nth(0).selectOption({ label: 'March' });
  await page.getByRole('button', { name: /March 10, 1996/ }).click();
  await page.waitForSelector('figure img', { timeout: 15000 });
  const alt = await page.locator('figure img').getAttribute('alt');
  check('a preview of the chosen date appears', /1996-03-10/.test(alt ?? ''), alt ?? '');

  await page.getByRole('button', { name: 'Add to cart' }).click();
  await page.waitForFunction(() => /planId/.test(localStorage.getItem('storefront-cart') ?? ''), null, { timeout: 30000 });
  const cart = JSON.parse(await page.evaluate(() => localStorage.getItem('storefront-cart')));
  const line = cart.state.lines.at(-1);
  made.push(line.planId);
  check('the cart holds a variant made for that date', /Mar 10, 1996/.test(line.title), line.title);

  // The cart opens by itself with the line named for its date, and Check out reaches a checkout that prices it.
  await page.getByRole('dialog').getByText(/Mar 10, 1996/).waitFor({ timeout: 20000 });
  await page.getByRole('dialog').getByText(/^Check out$/).click();
  await page.waitForURL(/checkout/, { timeout: 30000 });
  await page.getByText(/\$32\.00/).first().waitFor({ timeout: 40000 }).catch(() => {});
  check('checkout prices the dated item at the shelf price', (await page.getByText(/\$32\.00/).count()) > 0, page.url());

  const variant = whop('variants', 'get', line.planId);
  check('Whop made it on the hidden orders product, at the shelf price, with the date and the Printify ids',
    sameDate(variant.attributes?.date) && Number(variant.initial_price) === 32 && variant.metadata?.birthday === '1996-03-10' && variant.metadata?.printify_variant_id === '43138' && variant.metadata?.layout === 'poster-12x18',
    JSON.stringify({ attributes: variant.attributes, price: variant.initial_price, layout: variant.metadata?.layout }));
  const quote = whop('payment-quotes', 'create', '--account_id', JSON.parse(readFileSync('catalog/catalog.json', 'utf8')).whop_account_id, '--line_items', JSON.stringify([{ variant_id: line.planId, quantity: 1 }]), '--shipping_address', JSON.stringify({ country: 'US', state: 'TX', postal_code: '78701', city: 'Austin', line1: '1 Test St', name: 'T B' }));
  check('the cart can quote it', quote.subtotal?.amount === '32.00', JSON.stringify(quote.subtotal));

  // Every other birthday product: a date can be picked and added, and what Whop makes names the date and a layout.
  const others = JSON.parse(readFileSync('catalog/catalog.json', 'utf8')).products.filter((p) => p.personalise && p.slug !== 'birthday-moon-poster');
  for (const product of others) {
    await page.evaluate(() => localStorage.clear());
    await page.goto(`${base}/products/${product.slug}`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => { const b = [...document.querySelectorAll('button')].find((x) => /Pick a date/.test(x.textContent || '')); return !!b && Object.keys(b).some((k) => k.startsWith('__reactFiber')); });
    if (product.slug === 'birthday-moon-candle') await page.getByText('Coconut Cream + Cardamom').click();
    await page.getByRole('button', { name: /^Pick a date$/ }).click();
    await page.locator('select').nth(1).selectOption('1996');
    await page.locator('select').nth(0).selectOption({ label: 'March' });
    await page.getByRole('button', { name: /March 10, 1996/ }).click();
    await page.waitForSelector('figure img', { timeout: 15000 });
    await page.getByRole('button', { name: 'Add to cart' }).click();
    await page.waitForFunction(() => /planId/.test(localStorage.getItem('storefront-cart') ?? ''), null, { timeout: 30000 });
    const saved = JSON.parse(await page.evaluate(() => localStorage.getItem('storefront-cart')));
    const added = saved.state.lines.at(-1);
    made.push(added.planId);
    const v = whop('variants', 'get', added.planId);
    check(`${product.slug}: a dated variant is made`, sameDate(v.attributes?.date) && v.metadata?.birthday === '1996-03-10' && !!v.metadata?.layout && v.title.length <= 30 && /Mar 10, 1996/.test(added.title) && added.title.includes(Object.values(v.attributes).filter((x) => !sameDate(x)).join(' / ')), `${v.title} | ${v.metadata?.layout} | $${v.initial_price}`);
  }
} finally {
  for (const id of made) { try { whop('variants', 'delete', id); } catch {} }
  await browser.close();
}
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
