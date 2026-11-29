// Brand files for the storefront and the Whop profile, drawn from the same moon geometry as the goods.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { litPath } from '../../src/lib/moon.ts';

const require = createRequire('/opt/node-tools/node_modules/');
const { chromium } = require('playwright');

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const tmp = resolve(here, '.tmp');
mkdirSync(tmp, { recursive: true });
mkdirSync(resolve(root, 'brand'), { recursive: true });
mkdirSync(resolve(root, 'public'), { recursive: true });

const FONT = pathToFileURL(
  resolve(here, '../node_modules/@fontsource-variable/rethink-sans/files/rethink-sans-latin-wght-normal.woff2'),
).href;
const C = { night: '#1f2b4d', paper: '#f7f7f5', deep: '#0f1730', raised: '#19224a', moon: '#efe8d2', muted: '#a7b2cf' };

const css = `
@font-face { font-family: 'Rethink Sans'; src: url('${FONT}') format('woff2'); font-weight: 300 800; }
* { margin: 0; padding: 0; box-sizing: border-box; }
body { font-family: 'Rethink Sans', sans-serif; font-weight: 600; letter-spacing: -0.035em; }
`;

// A moon as inline SVG: shadow disc, lit part, optional outline.
const moon = (size, angle, lit, shadow, ring) => {
  const r = size / 2 - 1.5;
  const c = size / 2;
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">` +
    `<circle cx="${c}" cy="${c}" r="${r}" fill="${shadow}" ${ring ? `stroke="${ring}" stroke-width="${size * 0.012}"` : ''}/>` +
    `<path d="${litPath(c, c, r, angle)}" fill="${lit}"/></svg>`;
};

const files = [
  {
    // Transparent wordmark for the checkout header: the mark, then the name.
    out: 'public/wordmark.png', w: 900, h: 220, transparent: true,
    body: `<body style="width:900px;height:220px;background:transparent;display:flex;align-items:center;gap:36px;padding-left:6px">
      ${moon(150, 55, C.night, 'none', C.night)}
      <h1 style="font-size:170px;color:${C.night};line-height:1;margin-top:-18px">moonday</h1></body>`,
  },
  {
    out: 'brand/logo-square.png', w: 1024, h: 1024,
    body: `<body style="width:1024px;height:1024px;background:${C.paper};display:flex;flex-direction:column;justify-content:center;align-items:center;gap:70px">
      ${moon(430, 55, C.night, 'none', C.night)}
      <h1 style="font-size:190px;color:${C.night};line-height:1">moonday</h1></body>`,
  },
  {
    out: 'public/favicon-512.png', w: 512, h: 512,
    body: `<body style="width:512px;height:512px;background:${C.night};display:grid;place-items:center">${moon(360, 55, C.moon, C.raised, null)}</body>`,
  },
  {
    out: 'public/og.png', w: 1200, h: 630,
    body: `<body style="width:1200px;height:630px;background:${C.deep};position:relative;overflow:hidden">
      <div style="position:absolute;right:90px;top:75px">${moon(480, 135, C.moon, C.raised, C.muted)}</div>
      <h1 style="position:absolute;left:80px;top:96px;font-size:120px;color:${C.moon};line-height:1">moonday</h1>
      <p style="position:absolute;left:84px;bottom:92px;font-size:44px;font-weight:500;color:${C.muted};line-height:1.2;letter-spacing:-0.02em;width:520px">Moon phase posters, mugs, tees and desk mats.</p></body>`,
  },
];

const browser = await chromium.launch();
try {
  for (const f of files) {
    const page = await browser.newPage({ viewport: { width: f.w, height: f.h } });
    const file = resolve(tmp, f.out.replace(/\W+/g, '-') + '.html');
    writeFileSync(file, `<!doctype html><meta charset="utf-8"><style>${css}</style>${f.body}`);
    await page.goto(pathToFileURL(file).href);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: resolve(root, f.out), clip: { x: 0, y: 0, width: f.w, height: f.h }, omitBackground: Boolean(f.transparent) });
    console.log('wrote', f.out);
    await page.close();
  }
} finally {
  await browser.close();
}
