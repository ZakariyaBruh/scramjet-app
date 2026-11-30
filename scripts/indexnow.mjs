// Tells Bing and the other search engines that take IndexNow (Yandex, Naver, Seznam, Yep) about pages, so they are
// fetched within hours instead of whenever a crawler happens by. Needs no account: the engine checks the key by
// fetching public/<key>.txt from the site. Google does not take part (see docs/GROWTH.md for Search Console).
//   node scripts/indexnow.mjs                 the shop's own pages, the year pages and the days of 2026 to 2028
//   node scripts/indexnow.mjs --dry           print what would be sent
//   node scripts/indexnow.mjs /moon/2027 ...  only these paths
import { readdirSync } from 'node:fs';
import { pagePaths } from '../src/lib/sitemap.ts';

const HOST = 'moonday.whop.site';
const key = readdirSync(new URL('../public/', import.meta.url)).find((name) => /^[a-f0-9]{32}\.txt$/.test(name))?.replace('.txt', '');
if (!key) {
  console.error('There is no key file in public/ (a 32-character hex name ending .txt).');
  process.exit(2);
}
const args = process.argv.slice(2);
const dry = args.includes('--dry');
const given = args.filter((arg) => arg.startsWith('/'));

function daysOf(year) {
  const out = [];
  for (let at = Date.UTC(year, 0, 1); at < Date.UTC(year + 1, 0, 1); at += 86400000) {
    const day = new Date(at);
    out.push(`/moon/${day.getUTCFullYear()}-${String(day.getUTCMonth() + 1).padStart(2, '0')}-${String(day.getUTCDate()).padStart(2, '0')}`);
  }
  return out;
}

const paths = given.length > 0 ? given : [...new Set([...pagePaths(), ...[2026, 2027, 2028].flatMap(daysOf)])];
const urlList = paths.map((path) => `https://${HOST}${path}`);
console.log(`${urlList.length} addresses, key ${key.slice(0, 6)}…`);
if (dry) process.exit(0);

// One request reaches every engine that takes part; 10,000 addresses is the most it accepts.
const res = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host: HOST, key, keyLocation: `https://${HOST}/${key}.txt`, urlList }),
});
console.log(`IndexNow answered ${res.status} ${res.statusText}`);
console.log('(200 or 202 means accepted. 403 on the very first try only means the engine has not checked the key file yet: run it again in a minute. 422 means the key file could not be fetched from the site at all, so deploy first.)');
process.exit(res.status === 200 || res.status === 202 ? 0 : 1);
