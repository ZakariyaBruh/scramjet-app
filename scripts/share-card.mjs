// Writes the picture a shared link shows when the page has none of its own: public/og.png. It is made by the
// same code that draws a date's card (src/lib/share-card.ts), so the two always look alike.
//   node scripts/share-card.mjs            write public/og.png
//   node scripts/share-card.mjs 1996-03-10 [og|square|story] [out.png]   a date's card, to look at or save
import { writeFileSync } from 'node:fs';
import { brandCardPng, dayCardPng } from '../src/lib/share-card.ts';

const [key, format = 'og', out] = process.argv.slice(2);
if (!key) {
  const png = await brandCardPng();
  writeFileSync(new URL('../public/og.png', import.meta.url), png);
  console.log(`wrote public/og.png (${(png.length / 1024).toFixed(0)} KB)`);
} else {
  const png = await dayCardPng(key, format);
  if (!png) {
    console.error(`${key} is not a date from 1900 to 2100`);
    process.exit(1);
  }
  const file = out ?? `moon-${key}-${format}.png`;
  writeFileSync(file, png);
  console.log(`wrote ${file} (${(png.length / 1024).toFixed(0)} KB)`);
}
