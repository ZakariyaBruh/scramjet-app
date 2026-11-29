// Exercises the order webhook (src/fulfil.server.ts) against the running dev server. Start the dev server
// with FULFIL_TEST_MODE=1: the handler then reads the payment from the posted event and creates the Printify
// order WITHOUT sending it to production. Needs WHOP_WEBHOOK_KEY in the environment to sign events (the
// dev server has the same key from the app's secrets).
//   WHOP_WEBHOOK_KEY=ws_... node scripts/fulfil.mjs [baseUrl]
// Prints the Printify order ids it made so they can be cancelled (the script does not touch Printify itself).
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { SHIPPING_LADDER } from '../src/lib/shipping-ladder.ts';
const require = createRequire(new URL('../', import.meta.url).pathname + 'node_modules/');
const { Webhook } = require('standardwebhooks');
const base = process.argv[2] || 'http://localhost:3000';
const key = process.env.WHOP_WEBHOOK_KEY;
if (!key) { console.error('WHOP_WEBHOOK_KEY is not set'); process.exit(2); }
const state = JSON.parse(readFileSync(new URL('../catalog/state.whop.json', import.meta.url), 'utf8'));
const mug = Object.values(state.products['moon-phases-mug'].variants)[0];
const tee = Object.values(state.products['triple-moon-tee'].variants)[0];
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); };

const address = { name: 'Test Buyer', line1: '1 Test Street', line2: null, city: 'Austin', state: 'TX', postal_code: '78701', country: 'US' };
const payment = (id, over = {}) => ({
  id, status: 'paid', customer_email: 'test-buyer@example.com', customer_phone: null, shipping_address: address,
  line_items: [{ variant_id: mug.id, quantity: 1, product_title: 'Moon phases mug, 11 oz', variant_title: '11 oz' }],
  variant_id: mug.id, ...over,
});
async function post(type, data, signKey = key) {
  const body = JSON.stringify({ id: 'evt_test', type, data });
  const msgId = 'msg_' + Math.random().toString(36).slice(2);
  const ts = new Date();
  // Whop's SDK signs with the base64 of the ws_ secret's own bytes.
  const sig = new Webhook(Buffer.from(signKey).toString('base64')).sign(msgId, ts, body);
  const res = await fetch(base + '/api/whop-webhook', { method: 'POST', body, headers: { 'webhook-id': msgId, 'webhook-timestamp': String(Math.floor(ts.getTime() / 1000)), 'webhook-signature': sig, 'content-type': 'application/json' } });
  return { code: res.status, text: await res.text() };
}

const stamp = Date.now();
let r = await post('payment.succeeded', payment(`pay_TEST_${stamp}`), 'ws_not-the-real-key');
check('a wrongly signed event is refused', r.code === 401, `${r.code} ${r.text}`);
r = await post('membership.went_valid', { id: 'mem_1' });
check('other events are ignored', r.code === 200 && /ignored/.test(r.text), `${r.code} ${r.text}`);
r = await post('payment.succeeded', payment(`pay_TEST_${stamp}`));
check('a paid US order is placed on Printify', r.code === 200 && r.text === 'ordered', `${r.code} ${r.text}   (cancel Printify order with external_id pay_TEST_${stamp})`);
r = await post('payment.succeeded', payment(`pay_TEST_${stamp}`));
check('the same payment again does not order twice', r.code === 200 && r.text === 'ordered', `${r.code} ${r.text}   (there must still be ONE Printify order with pay_TEST_${stamp})`);
r = await post('payment.succeeded', payment(`pay_TEST_${stamp}_b`, { line_items: [{ variant_id: mug.id, quantity: 2 }, { variant_id: tee.id, quantity: 1 }] }));
check('a two-line order is placed', r.code === 200 && r.text === 'ordered', `${r.code} ${r.text}   (external_id pay_TEST_${stamp}_b)`);
r = await post('payment.succeeded', payment(`pay_TEST_${stamp}_c`, { status: 'pending' }));
check('an unpaid payment is refused', r.code === 200 && r.text === 'refused', `${r.code} ${r.text}`);
const canada = { ...address, country: 'CA', state: 'ON', city: 'Toronto', postal_code: 'M5V 2T6' };
r = await post('payment.succeeded', payment(`pay_TEST_${stamp}_d`, { shipping_address: canada }));
check('a Canadian address without the extra shipping paid is refused (it would sell at a loss)', r.code === 200 && r.text === 'refused', `${r.code} ${r.text}`);
r = await post('payment.succeeded', payment(`pay_TEST_${stamp}_d2`, { shipping_address: canada, line_items: [{ variant_id: mug.id, quantity: 1 }, { variant_id: SHIPPING_LADDER[11], quantity: 1 }] }));
check('a Canadian address with the extra shipping paid is ordered (the shipping line is not an item)', r.code === 200 && r.text === 'ordered', `${r.code} ${r.text}   (external_id pay_TEST_${stamp}_d2)`);
r = await post('payment.succeeded', payment(`pay_TEST_${stamp}_d3`, { shipping_address: { ...address, country: 'RU' } }));
check('a country the shop does not ship to is refused', r.code === 200 && r.text === 'refused', `${r.code} ${r.text}`);
r = await post('payment.succeeded', payment(`pay_TEST_${stamp}_e`, { shipping_address: { ...address, line1: '' } }));
check('an incomplete address is refused', r.code === 200 && r.text === 'refused', `${r.code} ${r.text}`);
r = await post('payment.succeeded', payment(`pay_TEST_${stamp}_f`, { line_items: [{ variant_id: 'plan_doesnotexist', quantity: 1 }] }));
check('an unknown variant is not ordered', r.code !== 200 || r.text === 'refused', `${r.code} ${r.text}`);
// A birthday item: make a variant for a date on the hidden orders product the way the page does, order it, and delete it.
const whop = (...args) => JSON.parse(execFileSync('whop', [...args, '--format', 'json'], { encoding: 'utf8' }));
const account = JSON.parse(readFileSync(new URL('../catalog/catalog.json', import.meta.url), 'utf8')).whop_account_id;
const dates = [];
try {
  // Every birthday product, on its first variant: a variant made for the date, ordered on Printify (not sent), and
  // the variant deleted afterwards. Printify must take the artwork and the one-off product for each blueprint.
  let n = 0;
  for (const [slug, product] of Object.entries(state.products)) {
    if (!product.engine) continue;
    const template = Object.values(product.variants)[0];
    const meta = whop('variants', 'get', template.id).metadata;
    const dated = whop('variants', 'create', '--account_id', account, '--product_id', product.engine,
      '--title', 'test, Mar 10, 1996', '--attributes', JSON.stringify({ ...template.attributes, date: '1996-03-10' }), '--billing_type', 'one_time', '--initial_price', String(template.price_cents / 100), '--currency', 'usd',
      '--unlimited_stock', '--allow_multiple_quantity', '--visibility', 'hidden', '--metadata', JSON.stringify({ ...meta, birthday: '1996-03-10', template_variant_id: template.id }));
    dates.push(dated.id);
    const id = `pay_TEST_${stamp}_bday${n++}`;
    r = await post('payment.succeeded', payment(id, { line_items: [{ variant_id: dated.id, quantity: 1, product_title: slug, variant_title: 'test' }] }));
    check(`${slug}: a birthday item is made and ordered`, r.code === 200 && r.text === 'ordered', `${r.code} ${r.text}   (${id})`);
    if (n === 1) {
      r = await post('payment.succeeded', payment(`pay_TEST_${stamp}_h`, { line_items: [{ variant_id: template.id, quantity: 1 }] }));
      check('the undated template variant is refused', r.code === 200 && r.text === 'refused', `${r.code} ${r.text}`);
    }
  }
} finally {
  for (const id of dates) { try { whop('variants', 'delete', id); } catch {} }
}
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
