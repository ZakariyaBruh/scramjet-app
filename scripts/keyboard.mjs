// Accessibility audit, hands-on tier: what an engine can't judge. Keyboard order, visible focus,
// focus return, Escape, and reflow. Needs the dev server running.
//   node scripts/keyboard.mjs [baseUrl]
import { createRequire } from 'node:module';
const require = createRequire('/opt/node-tools/node_modules/');
const { chromium } = require('playwright');
const base = process.argv[2] || 'http://localhost:3000';
const browser = await chromium.launch();
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); };

const describe = (page) => page.evaluate(() => {
  const el = document.activeElement; if (!el) return null;
  const cs = getComputedStyle(el);
  const r = el.getBoundingClientRect();
  return {
    name: (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 40),
    tag: el.tagName.toLowerCase(),
    outline: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2,
    shadow: cs.boxShadow !== 'none',
    inView: r.width > 0 && r.height > 0 && r.top >= -1 && r.bottom <= innerHeight + 1,
  };
});


// How strong is the focus indicator against what surrounds it? (WCAG 1.4.11 asks for 3:1.)
// Axe can't see this: it only shows up when a control sits on the dark night panel.
const focusContrast = (page) => page.evaluate(() => {
  const el = document.activeElement; if (!el || el === document.body) return null;
  const cs = getComputedStyle(el);
  const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const rgb = (v) => (v.match(/rgba?\(([^)]*)\)/)?.[1].split(/[ ,/]+/).filter(Boolean).slice(0, 3).map(Number)) ?? null;
  let ring = null;
  if (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) ring = rgb(cs.outlineColor);
  if (!ring) {
    for (const layer of cs.boxShadow.split(/,(?![^(]*\))/)) {
      const nums = layer.replace(/rgba?\([^)]*\)/, '').match(/-?[\d.]+px/g) || [];
      if (nums.length >= 4 && parseFloat(nums[3]) > 0) { ring = rgb(layer); break; }
    }
  }
  let g = el.parentElement, ground = null;
  while (g) { const b = getComputedStyle(g).backgroundColor; if (!/rgba\(0, 0, 0, 0\)|transparent/.test(b)) { ground = rgb(b); break; } g = g.parentElement; }
  ground ??= [247, 247, 245];
  if (!ring) return { name: (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 30), ratio: 0 };
  const a = lum(ring), b = lum(ground);
  return { name: (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 30), ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) };
});

const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
await page.goto(base + '/', { waitUntil: 'networkidle' });
await page.waitForTimeout(800);

// 1. Skip link first, and visible when focused.
await page.keyboard.press('Tab');
let d = await describe(page);
check('first Tab lands on the skip link, in view', d?.name === 'Skip to content' && d.inView, JSON.stringify(d));

// 2. The offer bar, then the header, in order, each with a visible focus indicator.
const order = [];
for (let i = 0; i < 7; i++) { await page.keyboard.press('Tab'); d = await describe(page); order.push(d); }
const orderNames = order.map(o => o.name).join(' | ');
check('order: the offer button and link, then wordmark, Shop, Moon by date, Shipping, Cart',
  /^Get my code \| Give a friend \d+%, get \d+% for good \| Moonday, home \| Shop \| Moon by date \| Shipping \| Cart$/.test(orderNames), orderNames);
check('every offer bar and header stop shows a focus indicator', order.every(o => o.outline || o.shadow));

// 2b. The next stops are the hero's controls on the dark night panel, then the product cards.
const stops = [];
for (let i = 0; i < 9; i++) { await page.keyboard.press('Tab'); await page.waitForTimeout(40); const f = await focusContrast(page); if (f) stops.push(f); }
const weak = stops.filter((f) => f.ratio < 3);
check('focus indicator is at least 3:1 against its ground on the next 9 stops (hero and cards)', stops.length >= 8 && weak.length === 0,
  weak.length ? 'weak: ' + weak.map((f) => `${f.name} ${f.ratio.toFixed(2)}`).join(', ') : `lowest ${Math.min(...stops.map((f) => f.ratio)).toFixed(1)}:1 over ${stops.length} stops`);

// 3. Date picker by keyboard: opens, Escape closes, focus returns to the button.
const trigger = page.getByRole('button', { name: /Nov|Dec|Jan|Feb|date/i }).first();
await trigger.focus();
await page.keyboard.press('Enter');
await page.waitForTimeout(400);
check('date picker opens with Enter', await page.getByRole('dialog', { name: 'Choose date' }).isVisible());
await page.waitForTimeout(300);
check('focus moves into the date picker (onto the selected day)', await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]') && document.activeElement.hasAttribute('data-date')));
// Tab out of the calendar closes it, so the dialog never sits over the next control.
for (let i = 0; i < 8; i++) { await page.keyboard.press('Tab'); await page.waitForTimeout(60); if (!(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')))) break; }
await page.waitForTimeout(300);
check('Tab out of the date picker closes it', !(await page.getByRole('dialog', { name: 'Choose date' }).isVisible().catch(() => false)));
await trigger.focus();
await page.keyboard.press('Enter');
await page.waitForTimeout(400);
await page.keyboard.press('Escape');
await page.waitForTimeout(400);
d = await describe(page);
check('Escape closes the date picker and returns focus to its button', !(await page.getByRole('dialog', { name: 'Choose date' }).isVisible().catch(() => false)) && /\d{4}/.test(d?.name ?? ''), JSON.stringify(d));

// 3b. "Today" doesn't drop focus on the page when it is used from the keyboard.
await page.getByRole('button', { name: 'Previous day' }).focus();
await page.keyboard.press('Enter');
await page.waitForTimeout(500);
await page.getByRole('button', { name: 'Today' }).focus();
await page.keyboard.press('Enter');
await page.waitForTimeout(600);
d = await describe(page);
check('Today keeps focus on itself after it is used', d?.name === 'Today', JSON.stringify(d));

// 4. Accordion by keyboard.
await page.getByRole('button', { name: 'Delivery time' }).focus();
await page.keyboard.press('Space');
await page.waitForTimeout(500);
const expanded = await page.getByRole('button', { name: 'Delivery time' }).getAttribute('aria-expanded');
check('accordion opens with Space (aria-expanded=true)', expanded === 'true', `aria-expanded=${expanded}`);

// 5. Product page: options by arrow keys, cart sheet trap, Escape, focus return.
await page.goto(base + '/products/moon-phases-sweatshirt', { waitUntil: 'networkidle' });
await page.waitForTimeout(800);
await page.waitForFunction(() => { const el = document.querySelector('[role="radio"]'); return !!el && Object.keys(el).some((k) => k.startsWith('__reactFiber')); }); // hydrated
await page.getByRole('radio', { name: /^M\b/ }).focus();
await page.waitForTimeout(1000); // a person takes a moment: the page settles and Radix moves its roving tab stop
await page.keyboard.press('ArrowRight');
d = await describe(page);
check('arrow keys move through the size options', /^L\b/.test(d?.name ?? ''), JSON.stringify(d));
await page.keyboard.press('Space');
check('Space selects the focused size', (await page.getByRole('radio', { name: /^L\b/ }).getAttribute('aria-checked')) === 'true');
// The shop's stock stays at zero until launch, so nothing here can be bought. Put one line in the saved
// cart instead and open it from the header the way a visitor with a cart would.
await page.evaluate(() => localStorage.setItem('storefront-cart', JSON.stringify({ state: { lines: [{ planId: 'plan_test', title: 'Moon phases sweatshirt, Sand / M', quantity: 1 }] }, version: 2 })));
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(800);
await page.getByRole('button', { name: /^Cart/ }).focus();
await page.keyboard.press('Enter');
await page.waitForTimeout(1000);
const dialog = page.getByRole('dialog', { name: 'Cart' });
check('cart opens as a modal dialog named Cart', await dialog.isVisible());
const inside = await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'));
check('focus moves into the cart dialog', inside);
let escaped = true;
for (let i = 0; i < 12; i++) { await page.keyboard.press('Tab'); if (!(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')))) { escaped = false; break; } }
check('Tab stays inside the cart dialog (focus trap)', escaped);
// Remove: focus stays in the dialog (it doesn't drop to the page) and the removal is announced.
await page.getByRole('button', { name: /^Remove/ }).focus();
await page.keyboard.press('Enter');
await page.waitForTimeout(500);
check('after Remove, focus stays inside the cart dialog', await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')));
check('the removal is announced', /removed from the cart/i.test(await dialog.locator('[role="status"]').first().textContent()));
await page.keyboard.press('Escape');
await page.waitForTimeout(600);
check('Escape closes the cart', !(await dialog.isVisible().catch(() => false)));
d = await describe(page);
check('focus returns to the control that opened the cart', /cart/i.test(d?.name ?? ''), JSON.stringify(d));

// 6. Reflow at 320px (WCAG 1.4.10): no sideways scrolling on any key page.
const narrow = await browser.newContext({ viewport: { width: 320, height: 640 } });
const np = await narrow.newPage();
for (const path of ['/', '/collections/all', '/products/moon-phases-sweatshirt', '/policies/refund-policy', '/moon', '/moon/1996-03-10']) {
  await np.goto(base + path, { waitUntil: 'networkidle' });
  await np.waitForTimeout(600);
  const over = await np.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(`no horizontal scroll at 320px: ${path}`, over <= 0, `overflow ${over}px`);
}

// 7. Reduced motion: the hero entrance and the moon's sweep are off.
const calm = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
const cp = await calm.newPage();
await cp.goto(base + '/', { waitUntil: 'networkidle' });
const anim = await cp.evaluate(() => getComputedStyle(document.querySelector('[data-enter] > *')).animationDuration);
check('reduced motion shortens the hero entrance to ~0', parseFloat(anim) < 0.05, `animation-duration ${anim}`);

// 8. Moving to another page by link: focus goes to the start of the new content and the title is announced.
const nav = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
await nav.goto(base + '/', { waitUntil: 'networkidle' });
await nav.waitForTimeout(800);
await nav.getByRole('link', { name: /^Moon phases poster/ }).first().click();
await nav.waitForURL('**/products/**');
// The page announces itself once its data has arrived, which takes as long as Whop's answer does: wait for that, not a fixed time.
await nav.waitForFunction(() => document.activeElement?.id === 'main', null, { timeout: 10000 }).catch(() => {});
await nav.waitForTimeout(300);
const landed = await nav.evaluate(() => ({ focus: document.activeElement?.id, status: [...document.querySelectorAll('[role="status"]')].map((e) => e.textContent).join(' ').trim() }));
check('after a link to another page, focus is on the main content', landed.focus === 'main', JSON.stringify(landed));
check('the new page title is announced', /Moon phases poster/.test(landed.status), JSON.stringify(landed));

await browser.close();
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
