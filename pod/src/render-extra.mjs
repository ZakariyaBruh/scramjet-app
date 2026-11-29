// Renders the print files of the second range: candle label, wall calendar (14 pages), cap embroidery,
// magnet, pin, puzzle and playing-card back. Same rule as render-moon.mjs: draw the moon as it looks
// (dark ground: the lit side is filled). Run:  node pod/src/render-extra.mjs [name ...]
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { litPath, nextPhaseAt } from '../../src/lib/moon.ts';
import { birthdayArt, LAYOUT_NAMES } from '../../src/lib/birthday-art.ts';

const require = createRequire('/opt/node-tools/node_modules/');
const { chromium } = require('playwright');

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, '../out');
const tmp = resolve(here, '.tmp');
mkdirSync(out, { recursive: true });
mkdirSync(tmp, { recursive: true });
const only = new Set(process.argv.slice(2));
const want = (name) => only.size === 0 || only.has(name);

const FONT = pathToFileURL(
  resolve(here, '../node_modules/@fontsource-variable/rethink-sans/files/rethink-sans-latin-wght-normal.woff2'),
).href;

const C = { deep: '#0f1730', moon: '#efe8d2', moonLine: '#5d6a8c', label: '#a7b2cf' };
const baseCss = `
@font-face { font-family: 'Rethink Sans'; src: url('${FONT}') format('woff2'); font-weight: 300 800; }
* { margin: 0; padding: 0; box-sizing: border-box; }
body { font-family: 'Rethink Sans', sans-serif; letter-spacing: -0.02em; }
text { font-family: 'Rethink Sans', sans-serif; letter-spacing: -0.02em; }
`;

// A moon on a dark ground: an outline for the whole disc and the lit part filled.
function moon(cx, cy, r, angle, ink, line, stroke) {
  const d = litPath(cx, cy, r, angle);
  return `<circle cx="${cx}" cy="${cy}" r="${r - stroke / 2}" fill="none" stroke="${line}" stroke-width="${stroke}"/>` +
    (d ? `<path d="${d}" fill="${ink}"/>` : '');
}
const svgWrap = (w, h, inner, bg) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${bg ? `<rect width="${w}" height="${h}" fill="${bg}"/>` : ''}${inner}</svg>`;

async function shoot(browser, name, svg, w, h, transparent = false) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const file = resolve(tmp, name + '.html');
  writeFileSync(file, `<!doctype html><meta charset="utf-8"><style>${baseCss} body{background:${transparent ? 'transparent' : C.deep}}</style><div id="art" style="width:${w}px;height:${h}px">${svg}</div>`);
  await page.goto(pathToFileURL(file).href);
  await page.evaluate(() => document.fonts.ready);
  await page.locator('#art').screenshot({ path: resolve(out, name + '.png'), omitBackground: transparent });
  console.log('wrote', name, `${w}x${h}`);
  await page.close();
}

const PHASE_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315];
const MAIN = [0, 90, 180, 270]; // new, first quarter, full, last quarter
const MAIN_NAMES = { 0: 'New moon', 90: 'First quarter', 180: 'Full moon', 270: 'Last quarter' };

const browser = await chromium.launch();
try {
  // ---- Birthday products: one sample date, as an SVG (Printify turns it into a picture itself). The order handler
  // makes the real ones from src/lib/birthday-art.ts with the buyer's date.
  if (want('birthday')) {
    for (const layout of LAYOUT_NAMES) {
      writeFileSync(resolve(out, `birthday-${layout}.svg`), birthdayArt(layout, '1996-03-10').svg);
      console.log('wrote', `birthday-${layout}.svg`);
    }
  }

  // ---- Candle label, 900 x 600 at 2x: the eight phases in a row, and the name.
  if (want('candle')) {
    const W = 1800, H = 1200, r = 92, pitch = (W - 2 * 170) / 7;
    let inner = `<text x="170" y="330" font-size="150" font-weight="600" fill="${C.moon}" letter-spacing="-0.03em">Moonday</text>`;
    PHASE_ANGLES.forEach((a, i) => (inner += moon(170 + i * pitch, 700, r, a, C.moon, C.moonLine, 8)));
    inner += `<text x="170" y="1010" font-size="62" font-weight="500" fill="${C.label}">Soy wax candle, 9 oz</text>`;
    await shoot(browser, 'candle-label', svgWrap(W, H, inner, C.deep), W, H);
  }

  // ---- Wall calendar 2027: a cover, a page per month and a back, each 3375 x 2625.
  if (want('calendar')) {
    const W = 3375, H = 2625, mx = 260;
    const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const short = (d) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    const foot = `<text x="${mx}" y="${H - 190}" font-size="62" font-weight="500" fill="${C.label}">Moonday</text>` +
      `<text x="${W - mx}" y="${H - 190}" text-anchor="end" font-size="56" font-weight="400" fill="${C.label}">Dates in UTC. As seen from the northern hemisphere.</text>`;

    // Cover: 2027 and the eight phases.
    {
      const r = 150, pitch = (W - 2 * mx - 2 * r) / 7;
      let inner = `<text x="${mx}" y="900" font-size="620" font-weight="600" fill="${C.moon}" letter-spacing="-0.05em">2027</text>` +
        `<text x="${mx + 10}" y="1130" font-size="150" font-weight="500" fill="${C.label}">Moon calendar</text>`;
      PHASE_ANGLES.forEach((a, i) => (inner += moon(mx + r + i * pitch, 1700, r, a, C.moon, C.moonLine, 9)));
      inner += foot;
      await shoot(browser, 'calendar-cover', svgWrap(W, H, inner, C.deep), W, H);
    }

    // Months: the main phases that fall in the month, with their dates.
    for (let m = 0; m < 12; m++) {
      const start = new Date(Date.UTC(2027, m, 1)), end = new Date(Date.UTC(2027, m + 1, 1));
      const events = [];
      for (const a of MAIN) {
        for (let t = nextPhaseAt(a, new Date(start.getTime() - 86400000)); t < end; t = nextPhaseAt(a, new Date(t.getTime() + 86400000))) {
          if (t >= start) events.push({ a, t });
        }
      }
      events.sort((x, y) => x.t - y.t);
      const r = 280, slot = (W - 2 * mx) / 5;
      let inner = `<text x="${mx}" y="640" font-size="400" font-weight="600" fill="${C.moon}" letter-spacing="-0.045em">${MONTH_NAMES[m]}</text>` +
        `<text x="${mx + 10}" y="830" font-size="130" font-weight="500" fill="${C.label}">2027</text>`;
      const lead = (5 - events.length) / 2; // centre a short row
      events.forEach((e, i) => {
        const cx = mx + (lead + i + 0.5) * slot, cy = 1500;
        inner += moon(cx, cy, r, e.a, C.moon, C.moonLine, 9);
        inner += `<text x="${cx}" y="${cy + r + 130}" text-anchor="middle" font-size="84" font-weight="600" fill="${C.moon}">${short(e.t)}</text>`;
        inner += `<text x="${cx}" y="${cy + r + 225}" text-anchor="middle" font-size="62" font-weight="400" fill="${C.label}">${MAIN_NAMES[e.a]}</text>`;
      });
      inner += foot;
      await shoot(browser, `calendar-${String(m + 1).padStart(2, '0')}-${MONTH_NAMES[m].toLowerCase()}`, svgWrap(W, H, inner, C.deep), W, H);
    }

    // Back: the cycle in thirty moons, small.
    {
      const cols = 15, rows = 2, pitch = (W - 2 * mx) / cols, r = pitch * 0.4;
      let inner = `<text x="${mx}" y="760" font-size="190" font-weight="600" fill="${C.moon}" letter-spacing="-0.03em">One lunar cycle</text>` +
        `<text x="${mx + 6}" y="900" font-size="80" font-weight="400" fill="${C.label}">29.5 days from one new moon to the next.</text>`;
      for (let i = 0; i < 30; i++) {
        const cx = mx + (i % cols + 0.5) * pitch, cy = 1330 + Math.floor(i / cols) * pitch * 1.15;
        inner += moon(cx, cy, r, (i / 29.53) * 360, C.moon, C.moonLine, 5);
      }
      inner += foot;
      await shoot(browser, 'calendar-back', svgWrap(W, H, inner, C.deep), W, H);
    }
  }

  // ---- Cap, embroidery on a dark cap: the triple moon, 3 discs, pale thread.
  if (want('cap')) {
    const r = 200, stroke = 26, pitch = 560, w = pitch * 2 + r * 2, h = r * 2;
    const inner = [50, 180, 310].map((a, i) => moon(r + i * pitch, r, r, a, C.moon, C.moon, stroke)).join('');
    await shoot(browser, 'cap-triple-moon', svgWrap(w, h, inner), w, h, true);
  }

  // ---- Magnet, 832 x 832 at 2x: the eight phases, two rows of four.
  if (want('magnet')) {
    const S = 1664, m = 230, pitch = (S - 2 * m) / 4, r = pitch * 0.42;
    let inner = '';
    PHASE_ANGLES.forEach((a, i) => (inner += moon(m + (i % 4 + 0.5) * pitch, S / 2 + (Math.floor(i / 4) - 0.5) * pitch * 1.06, r, a, C.moon, C.moonLine, 7)));
    await shoot(browser, 'magnet-moon-phases', svgWrap(S, S, inner, C.deep), S, S);
  }

  // ---- Pin, 519 x 519 at 2x: one waxing crescent, kept well inside the round cut.
  if (want('pin')) {
    const S = 1038, r = 300;
    await shoot(browser, 'pin-crescent', svgWrap(S, S, moon(S / 2, S / 2, r, 48, C.moon, C.moon, 14), C.deep), S, S);
  }

  // ---- Puzzle, 3150 x 2550: the thirty moons of one lunar cycle, six across and five down.
  if (want('puzzle')) {
    const W = 3150, H = 2550, mx = 240, cols = 6, rows = 5, pitchX = (W - 2 * mx) / cols, pitchY = (H - 2 * mx) / rows;
    const pitch = Math.min(pitchX, pitchY), r = pitch * 0.4;
    let inner = '';
    for (let i = 0; i < 30; i++) {
      const cx = mx + (i % cols + 0.5) * pitchX, cy = mx + (Math.floor(i / cols) + 0.5) * pitchY;
      inner += moon(cx, cy, r, (i / 29.53) * 360, C.moon, C.moonLine, 8);
    }
    await shoot(browser, 'puzzle-lunar-month', svgWrap(W, H, inner, C.deep), W, H);
  }

  // ---- Playing cards, back, 775 x 1125 at 2x: a waxing crescent, a full moon and a waning crescent in a column.
  // Turned half a circle the design is the same, so the back never shows which way the card is held.
  if (want('cards')) {
    const W = 1550, H = 2250, r = 250, stroke = 12;
    let inner = `<rect x="150" y="150" width="${W - 300}" height="${H - 300}" rx="40" fill="none" stroke="${C.moonLine}" stroke-width="6"/>`;
    inner += moon(W / 2, H / 2 - 620, r, 50, C.moon, C.moon, stroke);
    inner += moon(W / 2, H / 2, r, 180, C.moon, C.moon, stroke);
    inner += moon(W / 2, H / 2 + 620, r, 310, C.moon, C.moon, stroke);
    await shoot(browser, 'cards-back', svgWrap(W, H, inner, C.deep), W, H);
  }
} finally {
  await browser.close();
}
