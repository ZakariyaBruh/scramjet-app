// What search engines and link previews see, checked on a running site: every page's title, description,
// canonical address and share tags (each present once, and agreeing), its structured data, the robots file, the
// sitemaps (every address in them answers, every product is listed), the moon pages' facts and edges, and the
// share pictures. Run against the dev server by default, or the live site:
//   node scripts/seo.mjs [baseUrl]
//   node scripts/seo.mjs https://moonday.whop.site --live       (the live home title is the Whop app's name)
import { readFileSync } from 'node:fs';

const base = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '');
const ORIGIN = 'https://moonday.whop.site';
const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
};

async function get(path, init) {
  const res = await fetch(base + path, { redirect: 'manual', ...init });
  // React writes <!-- --> between the pieces of a sentence it builds from several values; a reader sees none.
  return { status: res.status, headers: res.headers, text: (await res.text()).replace(/<!-- -->/g, '') };
}

const head = (html) => html.slice(html.indexOf('<head'), html.indexOf('</head>'));
const tagContents = (h, attr, name) => [...h.matchAll(new RegExp(`<meta[^>]*${attr}="${name}"[^>]*content="([^"]*)"`, 'g'))].map((m) => m[1]);
const unescape = (s) => s.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');

// ----- pages -----
const PAGES = [
  ['/', ['Organization', 'WebSite', 'FAQPage']],
  ['/collections/all', ['BreadcrumbList', 'CollectionPage', 'ItemList']],
  ['/collections/birthday', ['BreadcrumbList', 'CollectionPage', 'ItemList']],
  ['/products/birthday-moon-poster', ['BreadcrumbList', 'Product']],
  ['/products/moon-phases-mug', ['BreadcrumbList', 'Product']],
  ['/policies/shipping-policy', ['BreadcrumbList']],
  ['/refer', []],
  ['/contact', []],
  ['/moon', ['BreadcrumbList']],
  ['/moon/1996-03-10', ['BreadcrumbList']],
  ['/moon/2027', ['BreadcrumbList']],
];

for (const [path, types] of PAGES) {
  const { status, text } = await get(path);
  const h = head(text);
  const titles = [...h.matchAll(/<title[^>]*>(.*?)<\/title>/g)].map((m) => unescape(m[1]));
  const description = tagContents(h, 'name', 'description').map(unescape);
  const canonical = [...h.matchAll(/<link rel="canonical" href="([^"]*)"/g)].map((m) => m[1]);
  const one = (attr, name) => tagContents(h, attr, name).length === 1;
  const ogUrl = tagContents(h, 'property', 'og:url')[0];
  const ogImage = tagContents(h, 'property', 'og:image')[0] ?? '';
  const h1s = [...text.matchAll(/<h1[\s>]/g)].length;
  const expectedCanonical = ORIGIN + (path === '/' ? '/' : path);
  check(`${path}: answers 200`, status === 200, String(status));
  check(`${path}: one title, 15 to 70 characters`, titles.length === 1 && titles[0].length >= 15 && titles[0].length <= 70, JSON.stringify(titles));
  check(`${path}: one description, 70 to 165 characters`, description.length === 1 && description[0].length >= 70 && description[0].length <= 165, description[0] ? `${description[0].length} characters` : 'none');
  check(`${path}: canonical is its own address`, canonical.length === 1 && canonical[0] === expectedCanonical, canonical.join(' '));
  check(`${path}: og:url agrees with the canonical`, ogUrl === expectedCanonical, ogUrl);
  check(`${path}: each share tag appears once`, ['og:title', 'og:description', 'og:image', 'og:type', 'og:site_name'].every((n) => one('property', n)) && ['twitter:card', 'twitter:title', 'twitter:description', 'twitter:image'].every((n) => one('name', n)));
  check(`${path}: the share picture has an absolute https address`, /^https:\/\//.test(ogImage), ogImage.slice(0, 80));
  check(`${path}: exactly one h1`, h1s === 1, String(h1s));
  check(`${path}: open to search engines`, !/noindex/.test(tagContents(h, 'name', 'robots').join(',')));
  const blocks = [...h.matchAll(/<script type="application\/ld\+json"[^>]*>(.*?)<\/script>/gs)].map((m) => m[1]);
  let found = [];
  let parsed = true;
  for (const block of blocks) {
    try {
      found = found.concat(JSON.parse(block)['@graph'].map((node) => node['@type']));
    } catch {
      parsed = false;
    }
  }
  check(`${path}: structured data parses and has ${types.join(', ') || 'none required'}`, parsed && types.every((t) => found.includes(t)), found.join(', '));
}

// A product's structured data carries what search results show: a price, the currency, in stock.
{
  const { text } = await get('/products/moon-phases-mug');
  const block = [...head(text).matchAll(/<script type="application\/ld\+json"[^>]*>(.*?)<\/script>/gs)].map((m) => JSON.parse(m[1])['@graph']).flat().find((n) => n['@type'] === 'Product');
  const offer = block?.offers;
  check('a product offers a price in dollars, in stock, with shipping', Boolean(offer) && offer.priceCurrency === 'USD' && /InStock/.test(offer.availability) && Boolean(offer.shippingDetails) && Number(offer.price ?? offer.lowPrice) > 0, JSON.stringify({ price: offer?.price ?? offer?.lowPrice, high: offer?.highPrice }));
  const h = head(text);
  check('a product page shares as a product, with its price', tagContents(h, 'property', 'og:type')[0] === 'product' && tagContents(h, 'property', 'product:price:currency')[0] === 'USD');
  check('a product picture is not given the shared picture\'s size', tagContents(h, 'property', 'og:image:width').length === 0);
}

// Pages that are nobody's to find in a search.
{
  const order = await get('/order-complete');
  check('the order page is kept out of search', /noindex/.test(tagContents(head(order.text), 'name', 'robots').join(',')), String(order.status));
  const missing = await get('/moon/not-a-date');
  check('an address that is no page is a real 404', missing.status === 404, String(missing.status));
}

// ----- robots and sitemaps -----
{
  const robots = await get('/robots.txt');
  check('robots.txt names the sitemap', robots.status === 200 && robots.text.includes(`Sitemap: ${ORIGIN}/sitemap.xml`), String(robots.status));
  check('robots.txt lets crawlers in, keeps them out of checkout', /User-agent: \*/.test(robots.text) && !/^Disallow: \/\s*$/m.test(robots.text) && /Disallow: \/checkout\//.test(robots.text));

  const index = await get('/sitemap.xml');
  const files = [...index.text.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]);
  check('the sitemap index lists the pages file and each decade', index.status === 200 && files.length >= 12 && files[0].endsWith('/sitemaps/pages.xml') && files.some((f) => f.endsWith('moon-1990s.xml')) && files.some((f) => f.endsWith('moon-2030s.xml')), `${files.length} files`);

  const all = new Set();
  let duplicates = 0;
  let malformed = 0;
  let wrongHost = 0;
  const byFile = {};
  for (const file of files) {
    const path = new URL(file).pathname;
    const res = await get(path);
    const locs = [...res.text.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]);
    byFile[path] = locs.length;
    if (res.status !== 200 || !/^<\?xml/.test(res.text) || locs.length !== [...res.text.matchAll(/<url>/g)].length) malformed += 1;
    for (const loc of locs) {
      if (!loc.startsWith(`${ORIGIN}/`)) wrongHost += 1;
      if (all.has(loc)) duplicates += 1;
      all.add(loc);
    }
  }
  check('every sitemap file is well-formed XML with one <loc> per <url>', malformed === 0, `${malformed} malformed`);
  check('every address in the sitemaps is on the site\'s own origin, once', wrongHost === 0 && duplicates === 0, `${all.size} addresses, ${wrongHost} elsewhere, ${duplicates} repeated`);
  check('a decade file lists every day of it', byFile['/sitemaps/moon-1990s.xml'] === 3652, String(byFile['/sitemaps/moon-1990s.xml']));

  const catalog = JSON.parse(readFileSync(new URL('../catalog/catalog.json', import.meta.url), 'utf8'));
  const missingProducts = catalog.products.map((p) => p.slug).filter((slug) => !all.has(`${ORIGIN}/products/${slug}`));
  check('every product in the catalog is in the sitemap', missingProducts.length === 0, missingProducts.join(', '));

  // Every address in the shop's own file answers, and a sample of the days does too.
  const pages = [...all].filter((loc) => !loc.startsWith(`${ORIGIN}/moon/1`) && !loc.startsWith(`${ORIGIN}/moon/20`) || /\/moon\/\d{4}$/.test(loc));
  const dead = [];
  for (const loc of pages) {
    const res = await get(new URL(loc).pathname);
    if (res.status !== 200) dead.push(`${new URL(loc).pathname} ${res.status}`);
  }
  check(`every shop page in the sitemap answers 200 (${pages.length} checked)`, dead.length === 0, dead.join(', '));

  const days = [...all].filter((loc) => /\/moon\/\d{4}-\d{2}-\d{2}$/.test(loc));
  const sample = Array.from({ length: 24 }, (_, i) => days[Math.floor((i * 7919 + 13) % days.length)]);
  const badDays = [];
  for (const loc of sample) {
    const path = new URL(loc).pathname;
    const res = await get(path);
    const canonical = [...head(res.text).matchAll(/<link rel="canonical" href="([^"]*)"/g)].map((m) => m[1]);
    if (res.status !== 200 || canonical[0] !== loc) badDays.push(path);
  }
  check('a sample of 24 day pages from the sitemap each answer with their own canonical', badDays.length === 0, badDays.join(', '));
}

// ----- the moon pages' facts and edges -----
{
  const text = async (path) => (await get(path)).text;
  const eclipse = await text('/moon/2024-04-08');
  check('the 2024 total solar eclipse day is a new moon', /New moon, 0% lit/.test(eclipse));
  const other = await text('/moon/2017-08-21');
  check('the 2017 total solar eclipse day is a new moon', /New moon, 0% lit/.test(other));
  const birthday = await text('/moon/1996-03-10');
  check('March 10, 1996 is a waning gibbous moon, 74% lit, 20.5 days old', /Waning gibbous, 74% lit/.test(birthday) && /20\.5 days/.test(birthday));
  check('a day page names the moons around it and links the neighboring days', /Mar 5, 09:29 UTC/.test(birthday) && /\/moon\/1996-03-09/.test(birthday) && /\/moon\/1996-03-11/.test(birthday));
  check('a day page offers that date on a poster', /\/products\/birthday-moon-poster\?date=1996-03-10/.test(birthday));
  check('a day page shows the moon coming back every 19 years', /March 10, 1977/.test(birthday) && /March 10, 2015/.test(birthday));
  const year = await text('/moon/2027');
  const rows = [...year.matchAll(/<tr class="border-t/g)].length;
  check('the 2027 page lists 49 phases, the first full moon Wolf Moon on Jan 22', rows === 49 && /Wolf Moon/.test(year) && /Jan 22, 12:18 UTC/.test(year), `${rows} rows`);
  const blue = await text('/moon/2026');
  check('2026 has a blue moon in May', /Blue Moon/.test(blue));
  for (const [path, expected] of [['/moon/1900-01-01', 200], ['/moon/2100-12-31', 200], ['/moon/1996-02-29', 200], ['/moon/1997-02-29', 404], ['/moon/1899-12-31', 404], ['/moon/2101-01-01', 404], ['/moon/1996-3-10', 404], ['/moon/1850', 404], ['/moon/2200', 404]]) {
    const res = await get(path);
    check(`${path} answers ${expected}`, res.status === expected, String(res.status));
  }
}

// ----- share pictures -----
{
  const size = (bytes) => ({ width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) });
  const png = async (path) => {
    const res = await fetch(base + path, { redirect: 'manual' });
    return { res, bytes: Buffer.from(await res.arrayBuffer()) };
  };
  const isPng = (bytes) => bytes.length > 100 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  let r = await png('/og/moon/1996-03-10.png');
  check('a day\'s share picture is a 1200 by 630 PNG kept for good', r.res.status === 200 && isPng(r.bytes) && size(r.bytes).width === 1200 && size(r.bytes).height === 630 && /immutable/.test(r.res.headers.get('cache-control') ?? ''), `${r.res.status} ${(r.bytes.length / 1024).toFixed(0)} KB`);
  r = await png('/og/moon/1996-03-10.png?format=story');
  check('the story size is 1080 by 1920', r.res.status === 200 && isPng(r.bytes) && size(r.bytes).width === 1080 && size(r.bytes).height === 1920);
  r = await png('/og/moon/1996-03-10.png?format=square');
  check('the square size is 1080 by 1080', r.res.status === 200 && isPng(r.bytes) && size(r.bytes).width === 1080 && size(r.bytes).height === 1080);
  for (const path of ['/og/moon/1996-02-30.png', '/og/moon/1996-03-10.jpg', '/og/moon/1996-03-10.png?format=huge']) {
    r = await png(path);
    check(`${path} is a 404`, r.res.status === 404, String(r.res.status));
  }
  r = await png('/og.png');
  check('the shared picture of the whole site is a 1200 by 630 PNG', r.res.status === 200 && isPng(r.bytes) && size(r.bytes).width === 1200 && size(r.bytes).height === 630);
  // The icons: one moon, drawn at each size (scripts/icons.mjs).
  for (const [path, side] of [['/favicon-32.png', 32], ['/favicon-512.png', 512], ['/apple-touch-icon.png', 180]]) {
    r = await png(path);
    check(`${path} is a ${side} by ${side} PNG`, r.res.status === 200 && isPng(r.bytes) && size(r.bytes).width === side && size(r.bytes).height === side);
  }
  r = await png('/favicon.ico');
  check('favicon.ico holds the 16, 32 and 48 pixel icons', r.res.status === 200 && r.bytes.readUInt16LE(2) === 1 && r.bytes.readUInt16LE(4) === 3, `${r.res.status} ${r.bytes.length} bytes`);
  const vector = await get('/favicon.svg');
  check('favicon.svg is the moon: a disc and its lit part', vector.status === 200 && /image\/svg\+xml/.test(vector.headers.get('content-type') ?? '') && /<circle/.test(vector.text) && /<path/.test(vector.text));
  const homeHead = head((await get('/')).text);
  check('the front page offers the vector icon first, then the .ico, the PNG and the touch icon', /rel="icon" type="image\/svg\+xml" href="\/favicon\.svg\?v=2"/.test(homeHead) && /href="\/favicon\.ico\?v=2"/.test(homeHead) && /href="\/favicon-32\.png\?v=2"/.test(homeHead) && /rel="apple-touch-icon"/.test(homeHead));
  const homeText = (await get('/')).text;
  check('the front page says where the name comes from', /Mōnandæg/.test(homeText) && /dies Lunae/.test(homeText) && /maandag/.test(homeText));
  const a = (await png('/og/moon/1996-03-10.png')).bytes;
  const b = (await png('/og/moon/1996-03-11.png')).bytes;
  check('different days make different pictures', !a.equals(b));
  check('a day\'s picture is the same every time', a.equals((await png('/og/moon/1996-03-10.png')).bytes));
}

console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
