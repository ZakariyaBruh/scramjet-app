# Review record

What was checked, by what, what it found and what was done. This is the state at hand-over; run the scripts to see where things stand now.

## Checks you can re-run

| Command | At hand-over |
| --- | --- |
| `bun run a11y` | 0 axe-core violations over 15 audits: six pages at 1440 and 390 wide, plus the date picker, the details panel and the cart open |
| `bun run keyboard` | 26 of 26: tab order, focus contrast, focus return, date picker, cart, route change, 320 px reflow, reduced motion |
| `bun run console` | No console errors or hydration mismatches on eight pages at two widths |
| `bun run check:moon` | Worst error 0.09 degrees (about 11 minutes of the moon's motion) against five eclipses |
| `bun run typecheck` | Clean |

At the time of this review the shop was closed: every Whop product hidden at zero stock, and no Printify orders. It was opened afterwards at the owner's request (see [LAUNCH.md](LAUNCH.md)).

## Independent reviews

Two agents (ui-ux-designer and accessibility-specialist) reviewed the running site without being told what to find. Their reports were checked against the code and the browser before anything was changed.

### UX review

| Finding | Result |
| --- | --- |
| The first screen shows no goods | Fixed. Six product pictures sit under the lead (after the moon on a phone), and product grids are two across on a phone (the phone page went from 6,702 to 4,981 px) |
| Poster and desk mat don't show what is printed | Fixed. Headlines say what is printed, flat artwork is a second picture, the desk mat leads with the desk scene, Details opens by default, "months" became "lunar cycles" |
| Choosing a colour doesn't change the picture | Fixed. Each product names the colour of each picture; the page opens on the opening colour's picture |
| Two inking rules across products | Fixed. See [DESIGN.md](../DESIGN.md). The tee and tote were re-rendered, updated on Printify and the galleries replaced |
| The cart shows no price | Partly. The cart now separates product and variant and states delivery and returns. Prices still come from a Whop quote that only exists for buyable variants, so it can't be tested until launch ([LAUNCH.md](LAUNCH.md)) |
| Sizing and returns sit far from the decision | Mostly. A Size guide link, a visible "no returns for size" line, a real size table. Size S stays preselected: the price line needs a selected variant |
| Date picker (phone layout, opens over the caption, month arrows only) | Fixed. One row on a phone, opens below, month and year selects, the new and full moon dates jump to them |
| Add to cart can add twice | Fixed. Disabled unless idle; the confirmation is shorter |
| Copy: UK spellings, three category lists, a repeated FAQ, a closing line that says nothing | Fixed |
| Low: single-value option chips, small targets | Fixed. Not done: the sticky buy bar on phones and the unused payment-SDK preloads |

### Accessibility review

| Finding | Result |
| --- | --- |
| Date picker: focus stays on the trigger, dialog stays open when Tab leaves, covers the next control (WCAG 2.4.11) | Fixed and tested |
| Size chart was an image with 7 px text (1.1.1, 1.4.4) | Fixed. A real table in inches and centimeters |
| Moving to another page is silent (4.1.3, 2.4.3) | Fixed and tested. Focus goes to the main content and the new title is announced |
| Focus drops to the page when Today disables, the cart's Remove removes its own button, and Show more products loads | Fixed. Remove is tested and announced |
| Product cards read their name twice | Fixed |
| Price digits still roll under reduced motion | Fixed |
| Add to cart state not announced | Fixed |
| Calendar: today marker 1.3:1, month label announcement, empty sixth row, trigger name | Fixed |
| 404 had the home title; "Cart, 1 items" | Fixed |
| Help is in different places on store pages, checkout and the order page (3.2.6) | Not changed. A judgment call; the footer has "Contact" (the form) on store pages |

Not assessed by the agent: Whop's wallet and checkout widgets, the order-complete page (both need a live order) and real screen readers.

## What the tests found that the reviews did not

- The focus ring was navy on the navy night panel, 1.27:1. Axe can't see this; `bun run keyboard` now measures it.
- The home page threw a hydration mismatch: the server and the browser each read the clock, so the moon's drawing differed. Both now start from the same instant and switch to local time after mount. `bun run console` guards it.
- The unfold accordion used colour tokens this project doesn't define, so its hover state did nothing.
- A moon 59% lit was named "Last quarter". Phases are now named by the geometry (see [DESIGN.md](../DESIGN.md)).
- Leftovers of the rejected first concept: a metadata tag on every Whop product, a print renderer and unused CSS. Removed.
- My own route announcer stole focus on first load under React's development double-run of effects. The keyboard test caught it.

## Taste gate (design-taste-frontend)

Three rounds on the home page: 55 failures, then 46, then 40 open plus 5 waived. **GATE: OPEN**: the rounds are used up, so the open failures are reported here instead of fixed.

Waived, each judged false:

| Check | Reason |
| --- | --- |
| cut-text (two) | The digits 6 and 8 are the hidden cells of the rolling-number strip, clipped by design. The visible digit is not cut |
| effect-kind | Nothing moves with the scroll. The checker matches the text "animation-timeline" inside the framer-motion library |
| no-visual | The "How an order works" section has moon markers, which are inline SVG the checker doesn't count |
| copy-actions | The date button and Today are controls of the live moon, not calls to action |

Open, and why they stay:

- **One section per screen (22).** section-tile, section-height, one-section, one-heading, screen-short, screen-height, neighbour, neighbour-ground, hero-fold. The kit builds marketing pages where every section is one or two full screens. Moonday's sections are as tall as their content: the product grid is 1,082 px, the questions 455 px. Forcing each to a screen would add empty space (the kit's own empty-area check fails a section that is over half empty) and push the products down, the opposite of what the UX review asked for.
- **The kit's grid and class names (15).** container-edges, row-lines, split-pair, edge-left, edge-right. They measure content against the kit's 12-column lines and its class names (`header.nav`, `footer.closing`, `.hero-text`). The site has one container with equal edges. The checker reads the 128 px margin against a container box that starts at 80 px because the padding is inside its width.
- **Three design decisions (3).** card-layout: six products in one grid are six equal items, not six sections. product-shown: the hero shows all six products, but as small pictures, because a large one would push the live moon off the first screen. moment-none: the live moon is the page's one set piece, which the kit doesn't recognise as a dealt moment.

What the gate got right and was fixed: the focus ring, an h2 as large as the h1, caption text 4 px off the grid, a hero 11 px taller than the screen, a section whose picture touched its top edge.

## Animation pass (after the review above)

Asked for more life, the home page gained: a word-by-word headline, a moon that runs a cycle on arrival and follows the pointer, a drifting star field, a ticker of the next phases, scroll reveals, a pinned scroll-driven month, tilting product cards, a sticky header and a page fade (see "Motion" in [DESIGN.md](../DESIGN.md)). Tested with `bun run motion` (6 checks), `keyboard` (26), `a11y` (0 violations over eight pages and the open states) and `console` (no errors). The taste gate above was **not** run again, and its waived "nothing moves with the scroll" no longer describes the page.

What the checks found: the date picker hangs below the hero and the ticker's animation painted over it (axe reported the ticker's light text against the picker's paper); the hero is now a layer above the ticker. A pinned section needs `overflow: clip`, not `hidden`, on its sky or its stage stops sticking. A closing row of moons overflowed a 320 px screen.

What the owner found by looking, which no check did: moon craters drawn on the lit part read as blobs, not craters; a frosted header over the dark sky went muddy gray with ghost shapes of what was behind it; a shooting star crossed the headline; two blurred glows made the dark sections murky. All four are removed. Lesson kept: a screenshot at both widths is part of checking a visual change.

## The front page after the date is picked (owner's finding)

Two rounds on one complaint. The first reading was that visitors never reached the date picker, so it was moved onto the first phone screen (it was 1.7 screens down; it is now on the first screen at 360, 390, 412 and 430 wide). The owner then corrected the diagnosis: the layout wasn't the problem, people were reaching the picker, getting their date and leaving. The moon and its phase are a complete free answer, and what stood under it, four equal tiles with the same pictures for every date and no prices, gave no reason to go on.

Changed: under the readout there is now the poster for the date shown, drawn by the print file's own code, with "12 × 18 in", the price from the shop's listing, "US shipping included", and one button to the poster page, which opens on the same poster. The mug, tee and candle are plain links under it. On a wide screen the moon is smaller (20 rem at most) so the button is on the first screen.

Checked: after picking a date the button is fully on screen at 360 x 640, 390 x 664, 412 x 915, 768 x 1024, 1024 x 768, 1280 x 720, 1366 x 768, 1440 x 900 and 1920 x 1080 (on a phone the calendar's own scroll brings it there); before a date is picked it is on the first screen at 1024 x 768 and up. The poster page already opens on the visitor's own poster. `bun run keyboard` 28 of 28, `bun run a11y` 0 violations, `bun run console` clean (the poster is drawn after mount, so the server and the first browser render match), `bun run motion` 3 of 3. The drawing code is a separate file of about 22 kB gzipped, fetched after the page is up, so the page's first load is no heavier.

Not known: whether it sells more. There is no analytics here to compare visits to the poster page before and after; the shop's own traffic numbers are the test. Still open, seen on the way: on a phone the poster page's Add to cart is 2.5 screens down, and the top bar's "Get my code" is the brightest button on the phone's first screen.

## Not checked

- Real screen readers (VoiceOver, NVDA) and real phones. Everything here is Chromium and code.
- Checkout, wallet buttons and the order-complete page against a real payment: no order has been placed yet.
- How the prints look on the product. The pictures are Printify's mockups ([LAUNCH.md](LAUNCH.md), "Proof the products").
- Page speed and how the movement runs on a real phone. No Lighthouse or load test was run, and the animations were only watched in desktop Chromium.
- The taste kit's own performance script (`perf.mjs`) was not run.
