// Shipping outside the US, against Printify's real rates and Whop: the extra a cart owes for a country, the items a
// country can't take, that a quote with the extra line prices right, and that profit on every product in Canada,
// the UK, Australia and the EU is at least the floor in catalog/referral.json, even after the biggest promo code.
//   node scripts/shipping.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { extraShipping, SHIP_TO } from '../src/lib/shipping.ts';
import { SHIPPING_LADDER } from '../src/lib/shipping-ladder.ts';

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
};
const read = (file) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
const catalog = read('../catalog/catalog.json');
const printify = read('../catalog/state.printify.json');
const referral = read('../catalog/referral.json');
const whop = (...args) => JSON.parse(execFileSync('whop', [...args, '--format', 'json'], { encoding: 'utf8' }));

const cache = new Map();
const deps = {
  async profiles(blueprint, provider) {
    const key = `${blueprint}/${provider}`;
    if (!cache.has(key)) {
      const raw = execFileSync('curl', ['-s', `https://api.printify.com/v1/catalog/blueprints/${blueprint}/print_providers/${provider}/shipping.json`], { encoding: 'utf8' });
      cache.set(key, JSON.parse(raw).profiles);
    }
    return cache.get(key);
  },
};
const product = (slug) => catalog.products.find((p) => p.slug === slug);
const unit = (slug, quantity = 1, title = '') => {
  const p = product(slug);
  const v = printify.products[slug].variants[0];
  return { blueprint: p.blueprint_id, provider: p.print_provider_id, variant: v.id, quantity, name: title || p.title };
};

let r = await extraShipping([unit('triple-moon-tee')], 'US', deps);
check('the US owes no extra', r.ok && r.dollars === 0);
r = await extraShipping([unit('triple-moon-tee')], 'CA', deps);
check('a tee to Canada owes about five dollars more, padded and rounded up', r.ok && r.dollars >= 5 && r.dollars <= 8, JSON.stringify(r));
r = await extraShipping([unit('moon-phases-candle')], 'DE', deps);
check('a candle to Germany owes a lot more', r.ok && r.dollars >= 30, JSON.stringify(r));
const one = await extraShipping([unit('triple-moon-tee')], 'DE', deps);
const two = await extraShipping([unit('triple-moon-tee', 2)], 'DE', deps);
check('two of an item cost less than twice one (additional items are cheaper)', one.ok && two.ok && two.dollars > one.dollars && two.dollars < 2 * one.dollars, `${one.dollars} then ${two.dollars}`);
r = await extraShipping([unit('triple-moon-cap', 1, 'Triple moon dad cap')], 'DE', deps);
check('the cap has no EU rate of its own and goes at Printify\'s rest-of-world rate', r.ok && r.dollars >= 5, JSON.stringify(r));
r = await extraShipping([unit('triple-moon-cap', 1, 'Triple moon dad cap')], 'CA', { profiles: async () => [] });
check('an item a country has no rate for is refused, and named', !r.ok && r.reason === 'item' && /cap/i.test(r.name), JSON.stringify(r));
check('every country in the list is a two-letter code', SHIP_TO.every((c) => /^[A-Z]{2}$/.test(c)));
check('the ladder has a variant for every whole dollar from 1 to 100', Array.from({ length: 100 }, (_, i) => i + 1).every((d) => /^plan_/.test(SHIPPING_LADDER[d] ?? '')));

// A quote for a Canadian address with the extra line: the goods and the extra.
const state = read('../catalog/state.whop.json');
const tee = Object.values(state.products['triple-moon-tee'].variants)[0];
const owed = (await extraShipping([unit('triple-moon-tee')], 'CA', deps)).dollars;
const quote = whop('payment-quotes', 'create', '--account_id', catalog.whop_account_id, '--line_items', JSON.stringify([{ variant_id: tee.id, quantity: 1 }, { variant_id: SHIPPING_LADDER[owed], quantity: 1 }]),
  '--shipping_address', JSON.stringify({ country: 'CA', state: 'ON', postal_code: 'M5V 2T6', city: 'Toronto', line1: '1 Test St', name: 'T B' }));
const expected = (tee.price_cents / 100 + owed).toFixed(2);
check('Whop prices the goods plus the extra line', quote.subtotal?.amount === expected, `subtotal ${quote.subtotal?.amount}, expected ${expected}`);

// Profit: every plain product, every variant, to each country, after the biggest promo code, against the floor.
const fee = catalog.fees;
const discount = Math.max(referral.friend_percent, referral.referrer_percent, referral.follow_percent) / 100;
let worst = null;
let under = 0;
for (const p of catalog.products.filter((x) => !x.slug.startsWith('birthday-'))) {
  const profiles = await deps.profiles(p.blueprint_id, p.print_provider_id);
  for (const country of ['CA', 'GB', 'AU', 'DE', 'FR']) {
    for (const v of printify.products[p.slug].variants) {
      const u = { blueprint: p.blueprint_id, provider: p.print_provider_id, variant: v.id, quantity: 1, name: p.title };
      const extra = await extraShipping([u], country, deps);
      if (!extra.ok) continue; // refused at checkout: nothing is sold
      const found = profiles.find((x) => x.countries.includes(country) && x.variant_ids.includes(v.id)) ?? profiles.find((x) => x.countries.includes('REST_OF_THE_WORLD') && x.variant_ids.includes(v.id));
      const upcharge = Object.entries(p.size_upcharge_cents ?? {}).find(([size]) => v.title.split(' / ').includes(size));
      const price = p.variant_prices?.[String(v.id)] ?? p.price_cents + (upcharge ? upcharge[1] : 0);
      // Profit in dollars, after the biggest promo code, against the same item sold in the US (the shop's floor is
      // met there, see `printify.py margins --referral`). The percentage is not compared: the extra shipping is
      // revenue that is all spent on shipping, so the same profit is a smaller share of a bigger sale.
      const revenue = (price + extra.dollars * 100) * (1 - discount);
      const net = revenue - (revenue * fee.percent / 100 + fee.fixed_cents) - v.cost - found.first_item.cost;
      const home = profiles.find((x) => x.countries.includes('US') && x.variant_ids.includes(v.id)).first_item.cost;
      const usRevenue = price * (1 - discount);
      const usNet = usRevenue - (usRevenue * fee.percent / 100 + fee.fixed_cents) - v.cost - home;
      const margin = (net / revenue) * 100;
      if (net < referral.min_net_cents || net < usNet - 50) {
        under += 1;
        console.log(`  under: ${p.slug} ${v.title} to ${country}: $${(net / 100).toFixed(2)} against $${(usNet / 100).toFixed(2)} in the US`);
      }
      if (worst === null || net < worst.net) worst = { net, margin, name: `${p.slug} ${v.title} to ${country}` };
    }
  }
}
check('every product that can ship abroad earns at least what it does in the US, and at least the dollar floor', under === 0, worst ? `lowest: $${(worst.net / 100).toFixed(2)} (${worst.margin.toFixed(0)}%) on ${worst.name}` : '');
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
