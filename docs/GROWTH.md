# Growth, at $0

Moonday has no ad budget, so everything here is free. Two kinds of work: what the site now does by itself, and the few steps only the owner can take (they need an account in your name). Shares work within hours. Search takes weeks to months: nothing below promises a ranking.

## What the site does by itself

**Every page tells search engines and link previews what it is.** Each has its own title, description, canonical address, preview picture and structured data (a product's price and shipping, breadcrumbs, the front page's questions, the organization). It is all built in one place, `pageHead` in `src/lib/seo.ts`, so a page can't forget one. Checkout and order pages are kept out of search.

**A sitemap and a robots file.** `/sitemap.xml` lists the shop's 45 pages and a page for every day from 1930 to 2035 (38,761 addresses, one file per decade so each can be watched on its own). `/robots.txt` points to it.

**Free moon pages, the way people find the shop.** People type "what was the moon phase on my birthday" into Google. The shop now answers it, and every answer leads to the things made for that date:

- `/moon` looks up any date from 1900 to 2100.
- `/moon/1996-03-10` is one day: the phase, how much of it was lit, how old the moon was, the new and full moons around it, the days either side, how it looked on the same date 19 years apart (the moon comes back to nearly the same phase), and that date on a poster, mug, tee or candle.
- `/moon/2027` is a year: every new moon, first quarter, full moon and last quarter with the time in UTC, each full moon's traditional name, and the 2027 calendar, desk mat and poster.

**A share picture for every date.** Any day's link shows that day's moon when it is pasted into a message or a post: `https://moonday.whop.site/og/moon/1996-03-10.png`. The same picture at the size a story or a post wants: add `?format=story` (1080 by 1920) or `?format=square` (1080 by 1080), then save it. There is a "Share this moon" button on the front page and on every day page; on a phone it opens the share sheet.

**Faster.** Pages that read Whop's catalog were taking 0.4 to 1.9 seconds to start. What they read is now kept for five minutes for visitors in the United States, who see the store's own dollars, so a typical view starts in 0.15 to 0.35 seconds. A request that reaches a server instance that hasn't read the catalog yet still takes a second or more, and at this traffic that is one in three or four. Lighthouse on the live front page, mobile, seven runs on the final build: performance 74 to 87, median 83 (one run before the work gave 76); total blocking time 210 to 450 ms (490 before); accessibility, best practices and SEO 100 each. The largest paint did not improve (2.7 to 3.7 s, 3.0 before): what holds it back is the browser running about 600 KB of script (React, the router and the animation library) before it can draw the hero text, not the server. Cutting that is a bigger job (load the animation library only where it is used) and is not done. The font loads with the page. Two bugs that made the browser throw the server's page away and draw it again (for visitors with "reduce motion" on, and for anyone whose local date is already another day than UTC's) are fixed.

## What only you can do

In this order. Each takes minutes.

1. **Google Search Console.** You have started this. The verification file `google6b460854f35b40f9.html` is on the site: open Search Console, choose the `https://moonday.whop.site/` property and press Verify. Then Sitemaps → add `sitemap.xml`. Then URL inspection → paste an address → Request indexing, for `https://moonday.whop.site/`, `/moon`, `/moon/2027`, `/collections/birthday` and `/products/birthday-moon-poster` (Google limits how many a day). Check the Pages report each week. Google chooses which of the 38,000 day pages to keep; it will not keep all of them, and that is normal.
2. **Bing Webmaster Tools.** Sign in and use "Import from Google Search Console". Bing feeds DuckDuckGo, Yahoo, Ecosia and ChatGPT's search. The pages were also sent to Bing with IndexNow (no account needed).
3. **Pinterest.** The best fit for posters and gifts. Make a business account, claim `moonday.whop.site`, and paste a product address into Pinterest's rich pin validator (the product pages carry the price and availability it reads). Make two boards, "Birthday moon gifts" and "Moon phases", and pin the story pictures above.
4. **Post your own moon.** The most reliable way to start: post the moon on your birthday (or any date that matters to you) with its link, and ask people to find theirs at `moonday.whop.site/moon`. Every person who shares their date spreads the shop.
5. **Communities.** Read each one's rules on self-promotion first, and give something rather than a link: the moon on a date someone mentions in a thread is a better opening than a shop address.
6. **After the first orders,** ask buyers for a photo of what arrived and post it. Add reviews to the site only when they are real: marking up ratings that don't exist breaks Google's rules.

## Post ideas that need no work

Any date's address is `moonday.whop.site/moon/YYYY-MM-DD`.

- "What did the moon look like the day you were born? Find yours: moonday.whop.site/moon"
- "A solar eclipse can only happen at a new moon. On April 8, 2024 the moon was new: moonday.whop.site/moon/2024-04-08"
- "The moon the day Apollo 11 landed: moonday.whop.site/moon/1969-07-20"
- "Every full moon of 2027, with its name: moonday.whop.site/moon/2027"
- "The last moon of the year: moonday.whop.site/moon/2026-12-31"
- A short video: screen-record picking a date, then reply to each commenter's birthday with their story picture.

## The home page title

Whop's hosting writes the app's name over the title of the front page (and only that page). So the home title is the Whop app's name, which Whop limits to 30 characters. It is now "Moonday: birthday moon gifts", set with:

```
whop apps update app_LHhfNHkA8MYqCl --name "Moonday: birthday moon gifts"
```

The longer wording ("Moonday: custom birthday moon phase posters, mugs and gifts") is what a shared link to the front page says. Every other page's title comes from the code. If `HOME_TITLE` in `src/lib/seo.ts` changes, change the app's name to match. The app is `unlisted` on Whop; setting it `live` would list it in Whop's own app discovery. That is public and I haven't tried it, so it is left for you to decide.

## Checking it

- `bun run seo` against the dev server, or `node scripts/seo.mjs https://moonday.whop.site` against the live site: 150 checks of every page's tags, the sitemaps (every address answers, every product is listed), the moon pages' facts and edges (March 10, 1996 is a waning gibbous 74% lit; the 2017 and 2024 eclipse days are new moons; February 29 only in leap years) and the share pictures.
- The preview of a link: paste it into a message to yourself, or use Facebook's Sharing Debugger.
- A product's structured data: Google's Rich Results Test, `search.google.com/test/rich-results`.
- Speed: `pagespeed.web.dev`.

## Keeping it right

- **A new product** must be added to `PRODUCT_ORDER` in `src/lib/site.ts`; that list is what the sitemap uses, and `bun run seo` fails if a catalog product is missing from it.
- **Page words** are in each route's `head`. Keep descriptions between 70 and 165 characters (the check fails outside that).
- **The shared picture of the whole site** is `public/og.png`; `node scripts/share-card.mjs` rewrites it. `node scripts/share-card.mjs 1996-03-10 story out.png` makes any date's card.
- **Telling Bing about new pages:** `node scripts/indexnow.mjs /products/new-slug` (with no paths it sends the shop's pages and the days of 2026 to 2028).
- **Other webmaster tools** that want a meta tag: fill in `VERIFICATION` in `src/lib/site.ts`. Google's own file is a route (`src/routes/google6b460854f35b40f9[.]html.ts`) and not a file in `public/`, because Whop's hosting adds a tracking script to every HTML file it serves and Google checks the file's text. If Search Console still refuses the file, choose its "HTML tag" method instead and give me the code it shows.
- **Social profiles** (Pinterest, Instagram, TikTok) once they exist: add their addresses as `sameAs` in `organizationNode` in `src/lib/seo.ts`, so search engines tie them to the shop.
- **How long a catalog read is kept** is `KEEP_MS` in `src/whop.server.ts`. A price changed on Whop shows to US visitors within five minutes. The kept copy lives in each server instance's memory: the runtime's shared cache (`caches.default`) takes writes on Whop's hosting but never returns them, which is why a request that reaches a fresh instance still reads Whop.

## Not done, and why

- **A product feed** for Google Shopping, Pinterest catalogs and Meta shops. They are free, but each needs an account of yours, and clothes need a size, color, gender and age group on every variant, which is easier to get right with the platform's own validator open. Say so once an account exists.
- **Ads.** The budget is $0.
- **Ratings in the structured data.** There are no real reviews yet.
