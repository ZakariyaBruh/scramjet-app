// Renders the Moonday print files: the moon's phases, computed by src/lib/moon.ts.
// One rule across every product: draw the moon as it looks. Light ground: the dark side is filled. Dark ground: the lit side is filled.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { elongation, litPath, moonPhase, nextPhaseAt, PHASE_NAMES } from '../../src/lib/moon.ts';

const require = createRequire('/opt/node-tools/node_modules/');
const { chromium } = require('playwright');

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, '../out');
const tmp = resolve(here, '.tmp');
mkdirSync(out, { recursive: true });
mkdirSync(tmp, { recursive: true });

const FONT = pathToFileURL(
  resolve(here, '../node_modules/@fontsource-variable/rethink-sans/files/rethink-sans-latin-wght-normal.woff2'),
).href;

const C = {
  night: '#1f2b4d', // ink on light grounds
  paper: '#f7f7f5',
  deep: '#0f1730', // desk mat ground
  moon: '#efe8d2', // lit moon on dark grounds
  moonLine: '#5d6a8c', // unlit outline on dark grounds
  label: '#a7b2cf',
};

const baseCss = `
@font-face { font-family: 'Rethink Sans'; src: url('${FONT}') format('woff2'); font-weight: 300 800; }
* { margin: 0; padding: 0; box-sizing: border-box; }
body { font-family: 'Rethink Sans', sans-serif; letter-spacing: -0.02em; }
text { font-family: 'Rethink Sans', sans-serif; letter-spacing: -0.02em; }
`;

// One moon: an outline for the whole disc, and one part filled so it reads as in the sky.
// On a dark ground ('lit') the lit part is filled light. On a light ground ('shadow') the
// part in shadow is filled dark. The shadow of a moon at angle a is the lit part at a + 180.
function moon(cx, cy, r, angle, ink, line, stroke, mode = 'lit') {
  const d = litPath(cx, cy, r, mode === 'shadow' ? angle + 180 : angle);
  return `<circle cx="${cx}" cy="${cy}" r="${r - stroke / 2}" fill="none" stroke="${line}" stroke-width="${stroke}"/>` +
    (d ? `<path d="${d}" fill="${ink}"/>` : '');
}

const PHASE_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315];

async function shootTransparent(browser, name, svg, w, h) {
  const page = await browser.newPage({ viewport: { width: w + 40, height: h + 40 } });
  const file = resolve(tmp, name + '.html');
  writeFileSync(file, `<!doctype html><meta charset="utf-8"><style>${baseCss} body{background:transparent}</style><div id="art" style="width:${w}px;height:${h}px">${svg}</div>`);
  await page.goto(pathToFileURL(file).href);
  await page.evaluate(() => document.fonts.ready);
  await page.locator('#art').screenshot({ path: resolve(out, name + '.png'), omitBackground: true });
  console.log('wrote', name, `${w}x${h}`);
  await page.close();
}

async function shootFixed(browser, name, html, w, h) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const file = resolve(tmp, name + '.html');
  writeFileSync(file, `<!doctype html><meta charset="utf-8"><style>${baseCss}</style>${html}`);
  await page.goto(pathToFileURL(file).href);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: resolve(out, name + '.png'), clip: { x: 0, y: 0, width: w, height: h } });
  console.log('wrote', name, `${w}x${h}`);
  await page.close();
}

const svgWrap = (w, h, inner, bg) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${bg ? `<rect width="${w}" height="${h}" fill="${bg}"/>` : ''}${inner}</svg>`;

const browser = await chromium.launch();
try {
  // ---- Mug: all eight phases as a 2 x 4 block, once on each side of the handle (art is one block; the product places it twice).
  {
    const r = 82, pitch = 215, stroke = 6;
    const w = pitch * 3 + r * 2, h = pitch + r * 2 + 0;
    let inner = '';
    PHASE_ANGLES.forEach((a, i) => {
      const col = i % 4, row = Math.floor(i / 4);
      inner += moon(r + col * pitch, r + row * pitch, r, a, C.night, C.night, stroke, 'shadow');
    });
    await shootTransparent(browser, 'mug-moon-phases', svgWrap(w, h, inner), w, h);
  }

  // ---- Garments: day (navy ink on light cloth) and night (pale ink on navy cloth).
  for (const [tone, ink, line] of [['day', C.night, C.night], ['night', C.moon, C.moon]]) {
    // Sweatshirt: all eight phases in a row.
    {
      const r = 120, pitch = 320, stroke = 8;
      const w = pitch * 7 + r * 2, h = r * 2;
      let inner = '';
      PHASE_ANGLES.forEach((a, i) => (inner += moon(r + i * pitch, r, r, a, ink, line, stroke, tone === 'day' ? 'shadow' : 'lit')));
      await shootTransparent(browser, `sweatshirt-moon-row-${tone}`, svgWrap(w, h, inner), w, h);
    }
    // Tee: the triple moon, waxing crescent, full, waning crescent.
    {
      const r = 300, pitch = 860, stroke = 17;
      const w = pitch * 2 + r * 2, h = r * 2;
      const inner = [50, 180, 310].map((a, i) => moon(r + i * pitch, r, r, a, ink, line, stroke, tone === 'day' ? 'shadow' : 'lit')).join('');
      await shootTransparent(browser, `tee-triple-moon-${tone}`, svgWrap(w, h, inner), w, h);
    }
  }

  // ---- Tote: one large waxing crescent with its name beneath.
  {
    const r = 780, stroke = 14, w = r * 2, h = r * 2 + 250;
    const inner = moon(r, r, r, 48, C.night, C.night, stroke, 'shadow') +
      `<text x="${r}" y="${r * 2 + 170}" text-anchor="middle" font-size="130" font-weight="600" fill="${C.night}">Waxing crescent</text>`;
    await shootTransparent(browser, 'tote-crescent', svgWrap(w, h, inner), w, h);
  }

  // ---- Poster: the eight phases, named. Drawn at 3600 x 5400 and scaled for the larger size.
  for (const [W, H, label] of [[3600, 5400, '12x18'], [6000, 9000, '20x30']]) {
    const u = W / 3600;
    const mx = 330 * u;
    const cols = 2, rows = 4;
    const gx0 = mx, gw = W - 2 * mx;
    const gy0 = 1180 * u, rowPitch = 950 * u;
    const r = 300 * u, stroke = 9 * u;
    let inner = `<text x="${mx}" y="${400 * u}" font-size="${112 * u}" font-weight="600" fill="${C.night}">Phases of the moon</text>` +
      `<text x="${mx}" y="${520 * u}" font-size="${58 * u}" font-weight="400" fill="${C.night}" opacity="0.72">One cycle takes 29.5 days.</text>`;
    PHASE_ANGLES.forEach((a, i) => {
      const col = i % cols, row = Math.floor(i / cols);
      const cx = gx0 + (col + 0.5) * (gw / cols) - (col === 0 ? 0 : 0);
      const cy = gy0 + row * rowPitch + r;
      inner += moon(cx, cy, r, a, C.night, C.night, stroke, 'shadow');
      inner += `<text x="${cx}" y="${cy + r + 105 * u}" text-anchor="middle" font-size="${58 * u}" font-weight="500" fill="${C.night}">${PHASE_NAMES[i]}</text>`;
    });
    inner += `<text x="${mx}" y="${H - 330 * u}" font-size="${44 * u}" font-weight="500" fill="${C.night}" opacity="0.72">Moonday</text>`;
    inner += `<text x="${W - mx}" y="${H - 330 * u}" text-anchor="end" font-size="${44 * u}" font-weight="400" fill="${C.night}" opacity="0.72">As seen from the northern hemisphere</text>`;
    await shootFixed(browser, `poster-moon-phases-${label}`, svgWrap(W, H, inner, C.paper), W, H);
  }

  // ---- Desk mat: every day of 2027, twelve rows of up to 31 moons, each at 12:00 UTC.
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  for (const [W, H, label] of [[6791, 3839, '12x22'], [9921, 5197, '16x32']]) {
    const margin = Math.round(W * 0.05);
    const labelW = Math.round(W * 0.06);
    const gx0 = margin + labelW;
    const pitch = (W - margin - gx0) / 31;
    const r = pitch * 0.4;
    const stroke = Math.max(3, pitch * 0.028);
    const gridH = pitch * 12;
    const titleSize = pitch * 1.55;
    const headH = titleSize * 1.15 + pitch * 0.9; // title block plus day ticks
    const gy0 = Math.round((H - gridH - headH) / 2 + headH);
    let inner = `<text x="${margin}" y="${gy0 - pitch * 1.25}" font-size="${titleSize}" font-weight="600" fill="${C.moon}" letter-spacing="-0.04em">2027</text>`;
    inner += `<text x="${W - margin}" y="${gy0 - pitch * 1.25}" text-anchor="end" font-size="${pitch * 0.42}" font-weight="500" fill="${C.label}">Moon phases at 12:00 UTC. The lit side faces right while the moon waxes and left while it wanes.</text>`;
    for (const d of [1, 5, 10, 15, 20, 25, 31]) {
      inner += `<text x="${gx0 + (d - 0.5) * pitch}" y="${gy0 - pitch * 0.3}" text-anchor="middle" font-size="${pitch * 0.34}" font-weight="500" fill="${C.label}">${d}</text>`;
    }
    for (let m = 0; m < 12; m++) {
      inner += `<text x="${margin}" y="${gy0 + (m + 0.5) * pitch + pitch * 0.13}" font-size="${pitch * 0.42}" font-weight="500" fill="${C.label}">${MONTHS[m]}</text>`;
      const days = new Date(Date.UTC(2027, m + 1, 0)).getUTCDate();
      for (let d = 1; d <= days; d++) {
        const angle = elongation(new Date(Date.UTC(2027, m, d, 12)));
        inner += moon(gx0 + (d - 0.5) * pitch, gy0 + (m + 0.5) * pitch, r, angle, C.moon, C.moonLine, stroke);
      }
    }
    await shootFixed(browser, `deskmat-moon-calendar-2027-${label}`, svgWrap(W, H, inner, C.deep), W, H);
  }

  // ================= More products =================

  // ---- Tee and sweatshirt: one full moon. Light cloth: an outline (the shadow rule); dark cloth: a pale disc.
  for (const [tone, ink, line, mode] of [['day', C.night, C.night, 'shadow'], ['night', C.moon, C.moon, 'lit']]) {
    const r = 420, stroke = 17, w = r * 2, h = r * 2;
    await shootTransparent(browser, `tee-full-moon-${tone}`, svgWrap(w, h, moon(r, r, r, 180, ink, line, stroke, mode)), w, h);
  }

  // ---- Posters on a deep ground (pale ink): every full moon of 2027, the moon the day Apollo 11 landed, and the eight phases.
  const fullMoons2027 = [];
  for (let t = new Date(Date.UTC(2026, 11, 31, 12)); ; ) {
    t = nextPhaseAt(180, new Date(t.getTime() + 86400000));
    if (t.getUTCFullYear() > 2027) break;
    fullMoons2027.push(t);
  }
  const shortDay = (d) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  for (const [W, H, label] of [[3600, 5400, '12x18'], [6000, 9000, '20x30']]) {
    const u = W / 3600;
    const mx = 330 * u;
    const head = (title, sub) =>
      `<text x="${mx}" y="${400 * u}" font-size="${112 * u}" font-weight="600" fill="${C.moon}" letter-spacing="-0.03em">${title}</text>` +
      `<text x="${mx}" y="${520 * u}" font-size="${58 * u}" font-weight="400" fill="${C.label}">${sub}</text>`;
    const foot = (right) =>
      `<text x="${mx}" y="${H - 330 * u}" font-size="${44 * u}" font-weight="500" fill="${C.label}">Moonday</text>` +
      `<text x="${W - mx}" y="${H - 330 * u}" text-anchor="end" font-size="${44 * u}" font-weight="400" fill="${C.label}">${right}</text>`;

    // Every full moon of 2027: twelve discs, three across.
    {
      const gw = W - 2 * mx, colW = gw / 3, r = 300 * u, gy0 = 1150 * u, rowPitch = 1020 * u;
      let inner = head('Every full moon of 2027', 'Dates in UTC. As seen from the northern hemisphere.');
      fullMoons2027.forEach((d, i) => {
        const cx = mx + (i % 3 + 0.5) * colW, cy = gy0 + Math.floor(i / 3) * rowPitch + r;
        inner += moon(cx, cy, r, 180, C.moon, C.moonLine, 9 * u, 'lit');
        inner += `<text x="${cx}" y="${cy + r + 110 * u}" text-anchor="middle" font-size="${66 * u}" font-weight="500" fill="${C.moon}">${shortDay(d)}</text>`;
      });
      inner += foot('Twelve full moons');
      await shootFixed(browser, `poster-full-moons-2027-${label}`, svgWrap(W, H, inner, C.deep), W, H);
    }

    // The moon the day Apollo 11 landed: 20:17 UTC on July 20, 1969.
    {
      const when = new Date(Date.UTC(1969, 6, 20, 20, 17));
      const ph = moonPhase(when);
      const r = 1150 * u, cx = W / 2, cy = 2750 * u;
      let inner = head('July 20, 1969', 'The moon the day Apollo 11 landed.');
      inner += moon(cx, cy, r, elongation(when), C.moon, C.moonLine, 12 * u, 'lit');
      inner += `<text x="${cx}" y="${cy + r + 230 * u}" text-anchor="middle" font-size="${96 * u}" font-weight="600" fill="${C.moon}">${ph.name}, ${Math.round(ph.lit * 100)}% lit</text>`;
      inner += `<text x="${cx}" y="${cy + r + 340 * u}" text-anchor="middle" font-size="${54 * u}" font-weight="400" fill="${C.label}">20:17 UTC, as seen from the northern hemisphere</text>`;
      inner += foot('Apollo 11');
      await shootFixed(browser, `poster-apollo-11-moon-${label}`, svgWrap(W, H, inner, C.deep), W, H);
    }

    // The eight phases, named, pale on deep navy.
    {
      const gx0 = mx, gw = W - 2 * mx, gy0 = 1180 * u, rowPitch = 950 * u, r = 300 * u;
      let inner = head('Phases of the moon', 'One cycle takes 29.5 days.');
      PHASE_ANGLES.forEach((a, i) => {
        const col = i % 2, row = Math.floor(i / 2);
        const cx = gx0 + (col + 0.5) * (gw / 2), cy = gy0 + row * rowPitch + r;
        inner += moon(cx, cy, r, a, C.moon, C.moonLine, 9 * u, 'lit');
        inner += `<text x="${cx}" y="${cy + r + 105 * u}" text-anchor="middle" font-size="${58 * u}" font-weight="500" fill="${C.moon}">${PHASE_NAMES[i]}</text>`;
      });
      inner += foot('As seen from the northern hemisphere');
      await shootFixed(browser, `poster-moon-phases-night-${label}`, svgWrap(W, H, inner, C.deep), W, H);
    }
  }

  // ---- Desk mat: the eight phases across the mat, named.
  for (const [W, H, label] of [[6791, 3839, '12x22'], [9921, 5197, '16x32']]) {
    const m = Math.round(W * 0.06), pitch = (W - 2 * m) / 8, r = pitch * 0.36, cy = H * 0.54;
    let inner = `<text x="${m}" y="${H * 0.24}" font-size="${pitch * 0.34}" font-weight="600" fill="${C.moon}" letter-spacing="-0.02em">Phases of the moon</text>`;
    PHASE_ANGLES.forEach((a, i) => {
      const cx = m + (i + 0.5) * pitch;
      inner += moon(cx, cy, r, a, C.moon, C.moonLine, Math.max(4, pitch * 0.02), 'lit');
      inner += `<text x="${cx}" y="${cy + r + pitch * 0.3}" text-anchor="middle" font-size="${pitch * 0.115}" font-weight="500" fill="${C.label}">${PHASE_NAMES[i]}</text>`;
    });
    inner += `<text x="${W - m}" y="${H * 0.24}" text-anchor="end" font-size="${pitch * 0.14}" font-weight="400" fill="${C.label}">As seen from the northern hemisphere</text>`;
    await shootFixed(browser, `deskmat-moon-phases-${label}`, svgWrap(W, H, inner, C.deep), W, H);
  }
} finally {
  await browser.close();
}
