# Moonday

A small shop for things printed with the real phases of the moon: a poster of the eight phases, a desk mat with every day of 2027, a mug, a sweatshirt, a tee and a tote. Printed to order by Printify, sold through Whop, shipped within the United States.

**Nothing is live.** Every product is hidden on Whop with zero stock, and no Printify product has been published to a sales channel, so nobody can buy anything yet. [docs/LAUNCH.md](docs/LAUNCH.md) lists what stands between this and a first sale.

## Run it

```sh
bun install
STORE_VISIBILITY=hidden whop apps dev --port 3000
```

`whop apps dev` signs the server in to the Whop business (it supplies `WHOP_API_KEY` and `WHOP_ACCOUNT_ID`). `STORE_VISIBILITY=hidden` lets the preview show the hidden catalog. Leave it out and the store shows only visible products, which is what visitors will see after launch.

Checks. All but `check:moon` and `typecheck` need the dev server running. The shop's stock is zero until launch, so nothing can be bought: the cart tests save a line in the browser's storage instead.

```sh
bun run a11y        # axe-core over six pages at two widths, plus open states
bun run keyboard    # 26 hands-on checks: keyboard, focus contrast, focus return, reflow, reduced motion
bun run console     # every key page at two widths: fails on any console error or hydration mismatch
bun run check:moon  # the moon engine against solar and lunar eclipses (new and full moon only)
bun run typecheck
```

## What is where

| Path | What it is |
| --- | --- |
| `src/` | The storefront: TanStack Start, React 19, Tailwind v4, shadcn/ui and EasyUI components |
| `src/lib/moon.ts` | Moon phase maths (Meeus, ch. 48). The hero and every moon on the site is computed, not drawn |
| `catalog/catalog.json` | The one source of truth for products, prices and print art |
| `catalog/state.*.json` | Ids created on Printify and Whop. No secrets |
| `scripts/printify.py`, `scripts/whop_sync.py` | Create and update the Printify products and Whop listings from the catalog |
| `scripts/mockups.py`, `scripts/artwork.py` | Download Printify's mockups and build contact sheets; make the flat artwork pictures and the home page's small product pictures |
| `pod/` | Renders the print files (posters, desk mat, mug, garments, tote) to PNG |
| `catalog/images/` | Printify's mockups and the flat artwork pictures, the source of the Whop galleries. Kept out of `public/` so the deployed site doesn't carry them |
| `brand/`, `public/` | The logo, favicons and the few pictures the site itself serves (about 300 KB) |

Where the money goes on each product, the design rules, and what is left to do before launch are in [PRODUCT.md](PRODUCT.md), [DESIGN.md](DESIGN.md) and [docs/LAUNCH.md](docs/LAUNCH.md). Dropshipping through CJdropshipping is covered in [docs/SOURCING.md](docs/SOURCING.md).

## Credentials

None are stored in this repository. The Printify token lives as a network credential on the cloud environment (requests to `api.printify.com` get it added by the proxy). The Whop CLI is signed in as the business. If a key was ever pasted into a chat, rotate it.
