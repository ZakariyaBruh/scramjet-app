# Moonday

A small shop for goods that show the real phases of the moon: posters (including every full moon of 2027 and the moon the day Apollo 11 landed), desk mats, a mug, sweatshirts, tees, a cap and totes, plus a candle, a 2027 wall calendar, a magnet, a pin, a puzzle and playing cards, plus eleven birthday versions (poster, mug, tote, tee, sweatshirt, cap, candle, desk mat, puzzle, magnet, pin) where the buyer picks a date and gets that day's moon made for them: 31 products in all. Made to order by Printify, sold through Whop, shipped to the US, Canada, the UK, Australia and the EU. After a first order a customer can refer friends: the friend gets 8% off, the customer 10% for good ([docs/REFERRALS.md](docs/REFERRALS.md)). There is no email address on the site: questions go through a contact form.

**The shop is live** at https://moonday.whop.site with all 31 products on sale. **Paid orders are placed on Printify automatically and sent to production** (a signed Whop webhook, [docs/LAUNCH.md](docs/LAUNCH.md) "Orders"). It has been tested end to end except for a real payment, so watch the first real order.

## Run it

```sh
bun install
STORE_VISIBILITY=hidden whop apps dev --port 3000
```

`whop apps dev` signs the server in to the Whop business (it supplies `WHOP_API_KEY` and `WHOP_ACCOUNT_ID`). `STORE_VISIBILITY=hidden` lets the preview show the hidden catalog. Leave it out and the store shows only visible products, which is what visitors will see after launch.

Checks. All but `check:moon` and `typecheck` need the dev server running. The cart tests save a line in the browser's storage instead of buying anything.

```sh
bun run a11y        # axe-core over eleven pages at two widths, plus open states
bun run keyboard    # 28 hands-on checks: keyboard, focus contrast, focus return, reflow, reduced motion
bun run console     # every key page at two widths: fails on any console error or hydration mismatch
bun run tracking    # what the Whop pixel receives (docs/TRACKING.md): add_to_cart from the product page, one initiate_checkout per press of the cart's Check out, none for a refresh (the pixel is a recorder in the page, so nothing reaches Whop; the birthday step makes one variant on Whop, NO_BIRTHDAY=1 skips it; pass a URL to test the live site)
bun run motion      # the scroll-driven month, no sideways scroll on a phone, and that reduced motion stops the movement
bun run shop        # the storefront against Whop: product count, prices, nothing at $0 (pass a URL to check the live site)
bun run referral    # the referral page against Whop itself (needs the dev server started with REFERRAL_TEST_MODE=1; makes and archives one test code)
bun run fulfil      # the order webhook, signed events against the dev server (start it with FULFIL_TEST_MODE=1; the Printify orders it makes are not sent, cancel them)
node scripts/message.mjs   # the optional message on birthday items: what is kept of it, which items carry one, the artwork and its signed link (no Whop needed)
bun run birthday    # the birthday products: pick a date, the variant Whop makes for it, the cart and checkout (makes and deletes test variants on Whop)
bun run repeat      # a date and size added again: six adds of one date (with and without messages) and two at once each make a variant of their own, then the cart and checkout (makes and deletes eight test variants on Whop; pass a URL for the live site)
bun run items       # every item: Whop's variants (priced, in stock, Printify ids), then each product page: every variant can be picked and shows Whop's price, Add to cart, Check out (BIRTHDAY=1 also makes a dated item of each birthday product, PHONE=1 uses a phone's screen, ONLY=slug,slug limits it; pass a URL for the live site)
bun run shipping    # the extra shipping outside the US against Printify's real rates and a Whop quote, and that every product earns as much abroad as in the US
bun run contact     # the contact form: refusals, and ONE real test notification to the Whop team (only works on the deployed app, see docs/LAUNCH.md)
bun run seo         # every page's title, description, canonical address, share tags and structured data; the sitemaps and robots file; the moon pages' facts; the share pictures (pass a URL to check the live site)
bun run share-card  # rewrites public/og.png, the picture a link to the site shows (add a date, a size and a file name to make any day's card)
bun run icons       # rewrites the favicon set in public/ (svg, ico, 32, 180, 512) from one drawing of the moon, with no image library
bun run check:moon  # the moon engine against solar and lunar eclipses (new and full moon only)
bun run typecheck
```

## What is where

| Path | What it is |
| --- | --- |
| `src/` | The storefront: TanStack Start, React 19, Tailwind v4, shadcn/ui and EasyUI components |
| `src/lib/moon.ts` | Moon phase maths (Meeus, ch. 48). The hero and every moon on the site is computed, not drawn |
| `src/lib/seo.ts`, `src/lib/sitemap.ts`, `src/routes/sitemap[.]xml.ts`, `src/routes/sitemaps.$file.ts`, `src/routes/robots[.]txt.ts` | What search engines and link previews read: every route builds its head with `pageHead`; the sitemap lists the shop's pages and a page for every day 1930 to 2035 ([docs/GROWTH.md](docs/GROWTH.md)) |
| `src/lib/moon-day.ts`, `src/routes/moon.index.tsx`, `src/routes/moon.$date.tsx`, `src/components/moon/ShareMoon.tsx` | The free moon pages: `/moon`, `/moon/1996-03-10` (a day: phase, age, the moons around it, when it comes back) and `/moon/2027` (a year's phases) |
| `src/lib/share-card.ts`, `src/routes/og.moon.$file.ts`, `scripts/share-card.mjs` | The picture of a date's moon as a PNG, made with no image library: the link preview of every day page, and a story or square size to save |
| `src/components/fx/` | The page's movement: the night sky, the word-by-word headline, the ticker, the scroll-driven month, tilting cards |
| `src/lib/birthday-art.ts`, `src/personalise.server.ts`, `src/components/product/BirthdayBuy.tsx`, `scripts/glyphs.py` | The birthday products: one function draws the artwork for the page's preview and the order's print file; picking a date makes a Whop variant for it; the text is drawn from font outlines (`src/lib/glyphs.ts`, generated). An optional message (up to 40 keyboard characters, `cleanMessage`) is printed under the date on every item with room for it (not the pin, magnet or cap); it rides on the variant's metadata and in the signed artwork link |
| `src/fulfil.server.ts`, `src/routes/api.whop-webhook.ts`, `src/art.server.ts`, `src/routes/api.art.$name.ts` | Automatic orders: Whop's `payment.succeeded` webhook creates the Printify order and sends it to production; birthday items give Printify a signed link to their artwork |
| `src/lib/shipping.ts`, `src/shipping.server.ts`, `scripts/shipping_setup.py` | Shipping outside the US: the extra Printify charges for the address, added to the quote as its own line (docs/LAUNCH.md, section 5) |
| `src/worker.ts`, `src/cleanup.server.ts` | The app's entry on Whop (the storefront plus a nightly job that deletes old dated variants nobody bought) |
| `src/contact.server.ts`, `src/lib/contact*.ts`, `src/routes/contact.tsx` | The contact form: a signed timing token, a hidden field and a rate limit against bots, delivered to the Whop team as a notification |
| `catalog/catalog.json` | The one source of truth for products, prices and print art |
| `catalog/referral.json`, `docs/REFERRALS.md` | The referral program's percentages and how it works |
| `catalog/state.*.json` | Ids created on Printify and Whop. No secrets |
| `scripts/printify.py`, `scripts/whop_sync.py` | Create and update the Printify products and Whop listings from the catalog |
| `scripts/mockups.py`, `scripts/artwork.py` | Download Printify's mockups and build contact sheets; make the flat artwork pictures and the home page's small product pictures |
| `pod/` | Renders the print files (posters, desk mat, mug, garments, tote) to PNG |
| `catalog/images/`, `pod/out/` | Printify's mockups (and the flat artwork pictures) that feed the Whop galleries, and the rendered print files. **Not committed**: Whop caps the app's source at 50 MB and these passed it. Rebuild them with `python3 scripts/mockups.py` (downloads the mockups from the URLs in `catalog/state.printify.json`), `python3 scripts/artwork.py artwork` and the renderers in `pod/src/` (`node pod/src/render-moon.mjs`, `render-extra.mjs`) |
| `brand/`, `public/` | The logo, favicons and the few pictures the site itself serves (about 300 KB) |

Where the money goes on each product, the design rules, and what is left to do before launch are in [PRODUCT.md](PRODUCT.md), [DESIGN.md](DESIGN.md) and [docs/LAUNCH.md](docs/LAUNCH.md). Dropshipping through CJdropshipping is covered in [docs/SOURCING.md](docs/SOURCING.md).

## Credentials

None are stored in this repository. The Printify token lives as a network credential on the cloud environment (requests to `api.printify.com` get it added by the proxy). The Whop CLI is signed in as the business. If a key was ever pasted into a chat, rotate it.
