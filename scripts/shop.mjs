// The shop page lists exactly the catalog's products and none is free. It caught a placeholder
// "Moonday" product at $0.00 that the app's registration had left visible.
//   node scripts/shop.mjs [baseUrl]
import { readFileSync } from 'node:fs';
const base = process.argv[2] || 'http://localhost:3000';
const catalog = JSON.parse(readFileSync('catalog/catalog.json', 'utf8')).products.map((p) => p.title);
const html = await (await fetch(base + '/collections/all')).text();
const text = html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');
const listed = [...text.matchAll(/\|([^|]+)\|\$(\d[\d,.]*)(?=\|)/g)].map((m) => ({ title: m[1].trim(), price: Number(m[2].replace(/,/g, '')) }));
let bad = 0;
const check = (name, ok, detail = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); };
const names = listed.map((l) => l.title);
check(`every catalog product is listed (${catalog.length})`, catalog.every((t) => names.includes(t)), catalog.filter((t) => !names.includes(t)).join(', '));
check('nothing else is listed', names.every((n) => catalog.includes(n)), names.filter((n) => !catalog.includes(n)).join(', '));
check('no product is free', listed.every((l) => l.price > 0), listed.filter((l) => l.price <= 0).map((l) => l.title).join(', '));
process.exit(bad ? 1 : 0);
