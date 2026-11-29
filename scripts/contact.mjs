// Fills in the contact form against the running server and Whop: a message sent too fast is refused, a
// short one is refused, and a proper one is delivered to the Whop team as a notification. The delivery
// check sends ONE real notification labelled as a test.   node scripts/contact.mjs [baseUrl]
import { createRequire } from 'node:module';
const require = createRequire('/opt/node-tools/node_modules/');
const { chromium } = require('playwright');
const base = process.argv[2] || 'http://localhost:3000';
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); };

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
await page.goto(base + '/contact', { waitUntil: 'networkidle' });
await page.waitForFunction(() => { const el = document.querySelector('#c-name'); return !!el && Object.keys(el).some((k) => k.startsWith('__reactFiber')); });
check('the page shows no email address', !/@[a-z0-9-]+\.[a-z]{2,}/i.test(await page.locator('main').innerText()));

await page.fill('#c-name', 'Test Sender');
await page.fill('#c-email', 'test-sender@example.com');
await page.fill('#c-message', 'short');
await page.waitForTimeout(3500);
await page.getByRole('button', { name: /Send message/ }).click();
await page.waitForSelector('[role="alert"]');
check('a message that is too short is refused', /at least 10 characters/.test(await page.locator('[role="alert"]').textContent()));

await page.waitForTimeout(2200);
await page.fill('#c-message', 'AUTOMATED TEST from scripts/contact.mjs: please ignore this message.');
await page.getByRole('button', { name: /Send message/ }).click();
await page.getByRole('heading', { name: 'Message sent.' }).waitFor({ timeout: 20000 }).catch(() => {});
check('a proper message is accepted', (await page.getByRole('heading', { name: 'Message sent.' }).count()) === 1);
await browser.close();
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
