// Every item works. Whop's side first: each product of the catalog has variants that are visible, priced, in stock and
// carry the Printify ids an order is made from. Then the shop's side, a product at a time: the page loads with its
// picture, every variant can be picked and shows its own price (the one Whop charges), and the opening choice goes into
// the cart and through Check out to a checkout that prices it, as does the dearest variant when it costs more (a size
// with an upcharge). With BIRTHDAY=1 each birthday item also gets a date, which makes a variant on Whop (deleted
// afterwards; a visitor may make twelve an hour). The Whop pixel is replaced by a stub in every page, so a run on the
// live site sends nothing to the ad data.
//   node scripts/items.mjs [baseUrl]
//   ONLY=slug,slug limits it; CONCURRENCY=3 sets how many products go at once; PHONE=1 uses a phone's screen.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const require = createRequire('/opt/node-tools/node_modules/');
const { chromium, devices } = require('playwright');
const base = process.argv[2] || 'http://localhost:3000';
const catalog = JSON.parse(readFileSync('catalog/catalog.json', 'utf8'));
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const products = catalog.products.filter((p) => !only || only.includes(p.slug));
const concurrency = Number(process.env.CONCURRENCY || 3);
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); };
const whop = (...args) => JSON.parse(execFileSync('whop', [...args, '--format', 'json'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
const money = (value) => `$${Number(value).toFixed(2)}`;
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const pad = (n) => String(n).padStart(2, '0');
const randomDay = () => `${1950 + Math.floor(Math.random() * 60)}-${pad(1 + Math.floor(Math.random() * 12))}-${pad(1 + Math.floor(Math.random() * 28))}`;

// ---- Whop's side -------------------------------------------------------------------------------------------------
const variants = [];
for (let after = null, pages = 0; pages < 30; pages += 1) {
  const answer = whop('variants', 'list', '--account_id', catalog.whop_account_id, '--visibilities', '["visible"]', '--first', '100', ...(after ? ['--after', after] : []));
  variants.push(...answer.data);
  if (!answer.page_info?.has_next_page) break;
  after = answer.page_info.end_cursor;
}
console.log(`Whop holds ${variants.length} visible variants.`);
const ofProduct = (product) => variants.filter((v) => v.product?.title === product.title && v.metadata?.slug === product.slug);
for (const product of products) {
  const mine = ofProduct(product);
  const expected = product.color_options && product.size_options ? product.color_options.length * product.size_options.length : null;
  const bad = [];
  for (const v of mine) {
    const m = v.metadata ?? {};
    if (!(Number(v.initial_price) > 0)) bad.push(`${v.title}: no price`);
    if (!v.unlimited_stock && !(Number(v.stock) > 0)) bad.push(`${v.title}: out of stock`);
    if (!m.printify_variant_id) bad.push(`${v.title}: no Printify variant`);
    if (!product.personalise && !m.printify_product_id) bad.push(`${v.title}: no Printify product`);
    if (product.personalise && (m.personalise !== 'birthday' || !m.engine_product_id || !m.layout || !m.printify_provider_id || !m.printify_blueprint_id)) bad.push(`${v.title}: not set up as a birthday item`);
  }
  check(`${product.slug}: Whop has ${mine.length} variants${expected ? ` (expected ${expected})` : ''}, all priced, in stock and ready for Printify`, mine.length > 0 && (expected === null || mine.length === expected) && bad.length === 0, bad.slice(0, 4).join('; '));
}

// ---- The shop's side ---------------------------------------------------------------------------------------------
const browser = await chromium.launch();
const madeOnWhop = [];

// Each visitor has an address of their own as far as the dev server can tell (the calls that make a dated item carry it), so
// the twelve an hour a visitor may make do not run out. On the live site every visitor here is the one address this runs
// from: Cloudflare refuses a call that brings that header itself (error 1000, a 403 that never reaches the shop).
const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(base);
let visitors = 0;
async function visitor() {
  const context = await browser.newContext(process.env.PHONE ? { ...devices['iPhone 13'], locale: 'en-US', timezoneId: 'America/New_York' } : { viewport: { width: 1280, height: 1000 }, locale: 'en-US', timezoneId: 'America/New_York' });
  await context.addInitScript(() => { window.whop = { track() {}, setScope() {}, scope: () => ({ track() {} }) }; });
  const ip = `198.51.100.${(visitors++ % 250) + 1}`;
  if (local) await context.route('**/_serverFn/**', (route) => route.continue({ headers: { ...route.request().headers(), 'cf-connecting-ip': ip } }));
  return { context, page: await context.newPage() };
}

const shown = (page) => page.locator('section[data-whop-product-id]').evaluate((el) => ({ variant: el.dataset.whopVariantId ?? null, price: el.dataset.whopPrice ?? null }));
const openProduct = async (page, slug, search = '') => {
  const answer = await page.goto(`${base}/products/${slug}${search}`, { waitUntil: 'networkidle', timeout: 90000 }).catch(() => page.goto(`${base}/products/${slug}${search}`, { waitUntil: 'load', timeout: 90000 }));
  await page.locator('section[data-whop-product-id]').waitFor({ timeout: 30000 });
  return answer;
};

// Picks the variant's value in every option the page offers (an option with one value is not shown).
async function pick(page, variant) {
  const groups = page.locator('[role="radiogroup"][aria-labelledby^="option-"]');
  for (let i = 0; i < (await groups.count()); i += 1) {
    const group = groups.nth(i);
    const name = (await group.getAttribute('aria-labelledby')).slice('option-'.length);
    const value = variant.attributes?.[name];
    if (value === undefined) return false;
    await group.getByRole('radio').filter({ hasText: new RegExp(`^${escape(value)}(\\s*\\(unavailable\\))?$`) }).click();
  }
  await page.waitForTimeout(80);
  return true;
}

// The cart, then Check out, then the checkout page with the price of what was added.
async function throughCheckout(page, price, label) {
  const dialog = page.getByRole('dialog', { name: 'Cart' });
  await dialog.waitFor({ state: 'visible', timeout: 20000 });
  await dialog.getByRole('link', { name: 'Check out' }).click();
  await page.waitForURL(/\/checkout\//, { timeout: 30000 });
  // The text a visitor can see: a copy of the price in a part of the page that is not shown must not count.
  const started = Date.now();
  const priced = await page.waitForFunction((text) => document.body.innerText.includes(text), money(price), { timeout: 45000 }).then(() => true).catch(() => false);
  await page.waitForTimeout(2500);
  const seen = await page.locator('body').innerText().catch(() => '');
  const broken = /couldn.t load this checkout|no longer available/i.test(seen);
  const amounts = (seen.match(/\$\s?[\d,]+(\.\d\d)?/g) ?? []).join(' ');
  check(`${label}: Check out reaches a checkout that prices it at ${money(price)}`, priced && !broken, priced && !broken ? page.url().slice(0, 70) : `${page.url().slice(0, 70)} after ${Math.round((Date.now() - started) / 1000)} s the page shows ${amounts || 'no amounts'}${broken ? ' and says it is unavailable' : ''}`);
}

async function checkProduct(product) {
  const mine = ofProduct(product);
  const { context, page } = await visitor();
  const tag = product.slug;
  try {
    const answer = await openProduct(page, product.slug);
    const title = (await page.locator('#product-title').textContent({ timeout: 10000 }).catch(() => ''))?.trim();
    const picture = await page.locator('section[data-whop-product-id] img').first().evaluate((img) => new Promise((done) => { const ok = () => done(img.complete && img.naturalWidth > 0); if (img.complete) ok(); else { img.addEventListener('load', ok); img.addEventListener('error', () => done(false)); setTimeout(ok, 10000); } })).catch(() => false);
    check(`${tag}: the page loads with its name and a picture`, answer?.status() === 200 && title === product.title && picture, `${answer?.status()} "${title}" picture ${picture}`);

    // Every variant can be picked, and the page then shows that variant and the price Whop charges for it.
    const wrong = [];
    for (const v of mine) {
      if (!(await pick(page, v))) { wrong.push(`${v.title}: the page has no choice for ${JSON.stringify(v.attributes)}`); continue; }
      const now = await shown(page);
      if (now.variant !== v.id) wrong.push(`${v.title}: shows ${now.variant}`);
      else if (Math.abs(Number(now.price) - Number(v.initial_price)) > 0.005) wrong.push(`${v.title}: shows ${now.price}, Whop charges ${v.initial_price}`);
    }
    const unavailable = await page.getByText(/This combination is not available|Sold out|^Not available$/).count();
    check(`${tag}: all ${mine.length} variants can be picked and show their own price`, mine.length > 0 && wrong.length === 0 && unavailable === 0, wrong.slice(0, 4).join('; ') || (unavailable ? 'the page says unavailable' : ''));

    // What a visitor does: the page as it opens, Add to cart, the cart, Check out.
    const dearest = [...mine].sort((a, b) => Number(b.initial_price) - Number(a.initial_price))[0];
    const opening = async () => { await openProduct(page, product.slug); await page.evaluate(() => localStorage.clear()); await openProduct(page, product.slug); };
    if (!product.personalise) {
      await opening();
      const first = await shown(page);
      const firstVariant = mine.find((v) => v.id === first.variant);
      await page.getByRole('button', { name: 'Add to cart' }).first().click();
      const line = await page.waitForFunction(() => JSON.parse(localStorage.getItem('storefront-cart') ?? '{"state":{"lines":[]}}').state.lines.at(-1) ?? null, null, { timeout: 20000 }).then((h) => h.jsonValue()).catch(() => null);
      check(`${tag}: Add to cart puts the opening choice in the cart`, !!line && line.planId === first.variant && !!firstVariant, `${line?.planId} / ${first.variant}`);
      if (firstVariant) await throughCheckout(page, firstVariant.initial_price, `${tag} (${firstVariant.title})`);
      if (dearest && firstVariant && Number(dearest.initial_price) !== Number(firstVariant.initial_price)) {
        await opening();
        await pick(page, dearest);
        await page.getByRole('button', { name: 'Add to cart' }).first().click();
        await throughCheckout(page, dearest.initial_price, `${tag} (${dearest.title})`);
      }
    } else if (process.env.BIRTHDAY) {
      // A date picked, as the home page sends it: the item is made for that date, at the shelf price.
      const day = randomDay();
      await openProduct(page, product.slug, `?date=${day}`);
      await page.evaluate(() => localStorage.clear());
      await openProduct(page, product.slug, `?date=${day}`);
      const template = await shown(page);
      const templateVariant = mine.find((v) => v.id === template.variant);
      await page.getByRole('button', { name: 'Add to cart' }).first().click();
      const line = await page.waitForFunction(() => JSON.parse(localStorage.getItem('storefront-cart') ?? '{"state":{"lines":[]}}').state.lines.at(-1) ?? null, null, { timeout: 30000 }).then((h) => h.jsonValue()).catch(() => null);
      if (line) madeOnWhop.push(line.planId);
      check(`${tag}: a date picked makes the item for that date`, !!line && line.planId !== template.variant, line ? line.title : (await page.getByText(/couldn.t make that|too many|busy/i).first().textContent().catch(() => null)) ?? 'nothing was added');
      if (line && templateVariant) await throughCheckout(page, templateVariant.initial_price, `${tag} (dated)`);
    }
  } catch (failure) {
    check(`${tag}: the checks ran to the end`, false, String(failure?.message ?? failure).split('\n')[0].slice(0, 200));
  } finally {
    await context.close();
  }
}

const queue = [...products];
await Promise.all(Array.from({ length: concurrency }, async () => { while (queue.length) await checkProduct(queue.shift()); }));
for (const id of madeOnWhop) { try { whop('variants', 'delete', id); } catch {} }
await browser.close();

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
for (const r of failed) console.log(`  FAILED: ${r.name}  ${r.detail}`);
process.exit(failed.length ? 1 : 0);
