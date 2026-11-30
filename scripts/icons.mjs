// Writes the site's icons from one drawing of the moon (src/lib/share-card.ts, ICON_ANGLE): public/favicon.svg for
// browsers that take a vector, public/favicon.ico (16, 32 and 48 pixels) for the rest, favicon-32.png,
// favicon-512.png (also the organization's logo in the structured data) and apple-touch-icon.png (180, full
// bleed: iOS fills any clear corner with black). No image library: the PNGs are drawn the way the share cards are.
//   node scripts/icons.mjs
import { writeFileSync } from 'node:fs';
import { ICON_ANGLE, iconPng } from '../src/lib/share-card.ts';
import { litPath } from '../src/lib/moon.ts';

const out = (name) => new URL(`../public/${name}`, import.meta.url);

// The vector icon: the same disc, lit part and ring, in the site's own colours (--deep, --deep-raised, --moon, --moon-muted).
const r = 41;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<rect width="100" height="100" fill="#0f1730"/>
<circle cx="50" cy="50" r="${r}" fill="#19224a" stroke="#a7b2cf" stroke-width="1.2"/>
<path d="${litPath(50, 50, r, ICON_ANGLE)}" fill="#efe8d2"/>
</svg>
`;
writeFileSync(out('favicon.svg'), svg);

const png = {};
for (const size of [16, 32, 48, 180, 512]) png[size] = await iconPng(size);
writeFileSync(out('favicon-32.png'), png[32]);
writeFileSync(out('favicon-512.png'), png[512]);
writeFileSync(out('apple-touch-icon.png'), png[180]);

// An .ico is a small directory of images; modern browsers read PNG data inside it.
const sizes = [16, 32, 48];
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2); // type: icon
header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
sizes.forEach((size, i) => {
  const at = 6 + 16 * i;
  header[at] = size;
  header[at + 1] = size;
  header.writeUInt16LE(1, at + 4); // colour planes
  header.writeUInt16LE(32, at + 6); // bits per pixel
  header.writeUInt32LE(png[size].length, at + 8);
  header.writeUInt32LE(offset, at + 12);
  offset += png[size].length;
});
writeFileSync(out('favicon.ico'), Buffer.concat([header, ...sizes.map((size) => Buffer.from(png[size]))]));
console.log('wrote public/favicon.svg, favicon.ico, favicon-32.png, favicon-512.png, apple-touch-icon.png');
