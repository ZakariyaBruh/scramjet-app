# Design

## The idea

A shop that looks like the thing it sells. The only picture is the moon, and it is computed for the date, so it is right. The site is paper and navy, the colours of the printed goods, with one night-dark panel at the top and bottom that is the desk mat's ground.

Moonday sells goods printed with the real phases of the moon, so a first-time visitor should know that in a few seconds. The headline names the range, the six products sit under it as small pictures, and the live moon beside them shows what is printed on them.

An earlier version of this site used jokes and pictures that meant nothing to anyone who had seen it. That is the thing to avoid: every picture and every line has to tell a visitor something they can use.

## The moon

`src/lib/moon.ts` works the moon's position out from the date (Jean Meeus, *Astronomical Algorithms*, chapter 48). `bun run check:moon` tests it against the new and full moons of five eclipses between 2025 and 2027: the worst is 0.09 degrees, about 11 minutes of the moon's motion.

A date takes the name of a main phase (new moon, first quarter, full moon, last quarter) when the moon is within half a day of it. The days between are crescent or gibbous, waxing or waning. Eight equal slices would call a moon that is 59% lit a quarter.

**One inking rule on every product and on the site.** Draw the moon as it looks. On a dark ground the lit part is filled light. On a light ground the part in shadow is filled dark, so a full moon is an empty ring and a new moon a solid disc. Before this was checked, the tee and the tote filled the lit side on light cloth, so the same drawing read as two different phases depending on the product. `pod/src/render-moon.mjs` and `src/components/moon/MoonDisc.tsx` now follow the one rule.

## The moon pages and the share pictures

`/moon`, `/moon/1996-03-10` and `/moon/2027` (the free pages that bring people in from search) are built from what the front page already has and nothing new: the night panel with the moon, its halo and the stars at the top, then plain paper sections of a heading, a few lines and a table, then the products, with no new ornament. A day page's first line is the answer (the phase and how much was lit), and the products come after it, because the visitor came for the moon.

The picture a link to a day shows is the same moon: the flat disc, lit side, shadow side and thin ring in the site's own `deep`, `deep-raised`, `moon` and `moon-muted`, a sprinkle of faint stars, "moonday" small at the top, then "The moon on", the date and the phase set in Rethink Sans (weight 600 and 400). It is made with no image library (`src/lib/share-card.ts`: points tested against the same geometry as `litPath`, text filled from the glyph outlines, `CompressionStream` for the PNG). The text is sized to the room beside the moon, so "September 30" is set smaller than "May 1" instead of running into the ring. The moon is always on the right in the wide picture and above the text in the story and square sizes.

The icon is the moon the owner chose: a waning gibbous about 70% lit, lit on the left, in the same colours on the night ground (`scripts/icons.mjs` draws the SVG, the ICO and the PNGs from one drawing, `ICON_ANGLE` in `src/lib/share-card.ts`). It fills about four fifths of a full-bleed square, so it reads at 16 pixels and iOS has no clear corners to fill with black.

## Colour

Defined as tokens in `src/styles.css` and mapped onto shadcn's semantic names.

| Token | Hex | Used for |
| --- | --- | --- |
| paper | `#f7f7f5` | page ground |
| surface | `#ebebe8` | accordion, step band, picture frames |
| ink | `#141b30` | text (16:1 on paper) |
| ink-muted | `#434d6b` | secondary text (7.8:1 on paper, 7.0:1 on surface) |
| night | `#1f2b4d` | buttons, wordmark, focus ring on paper (12.96:1) |
| deep | `#0f1730` | the night panels |
| deep-raised | `#19224a` | the moon's shadow side on deep |
| moon | `#efe8d2` | the lit moon, text and focus ring on deep (14.46:1) |
| moon-muted | `#a7b2cf` | secondary text on deep |
| hairline | `#d9d9d6` | borders |

Focus rings are measured, not assumed: `bun run keyboard` fails if any indicator on the first stops of the home page is under 3:1 against its ground. It caught the navy ring being 1.27:1 on the night panel.

## Type

One typeface, Rethink Sans (variable), at weight 600 for display and headings. Body is 17 px with a 1.55 line height. The scale (`.t-display`, `.t-title`, `.t-line`, `.t-lead`, `.t-h3`, `.t-small`) is in `src/styles.css`; nothing is set below 15 px except three small marks at 12 px: the cart count, the calendar's weekday letters and the step numbers. Headings use `text-wrap: balance` and paragraphs `pretty`. `font-synthesis` is off, so there is no fake bold.

## Layout

One container (`.wrap`, 80 rem, fluid gutter). The home page runs: the first screen, the ticker, "What Moonday is" (three short points, each with a moon), the birthday shelf, the ready-made shelf, the pinned month, the 2027 calendar, how an order works, the referral band, the questions and a closing line. The first screen is exactly one screen under the header at 1440 x 900: headline, lead, the link to every product, the six products and the moon with its controls. On a phone the order is the order of a visit: headline, lead, a small moon beside its readout, the date to pick, the poster for that date with its price and button, then the link and the six products. The date to pick must be on the first screen at 390 x 664: it once sat 1.7 screens down, so a visitor who did not scroll saw no way to start. On a wide screen the moon is 20 rem at most and shrinks with the screen's height (`calc(100svh - 38rem)`), so the poster's button is on the first screen at 1024 x 768 and up.

### After the date is picked

The moon and its phase are free, so a visitor who has them has what they came for. The owner saw it in the traffic: people picked their date and left. A row of four equal samples under the answer did not hold them: the pictures were the same for every date, none had a price, and four equal choices are four reasons to decide later. What stands under the answer now is what the visitor has just made: their own poster, drawn by the same code as the print file (`birthdayArt("poster-12x18", date)`, loaded after the page is up), with its size, its price and the US shipping line, and one button to the poster page, which opens on the same poster. The mug, tee and candle are plain links under it, with the date filled in. Nothing on the card is there to hurry anyone: no countdown, no stock count, no "people are looking". When the date changes the poster is drawn again and settles in over 250 ms, so a new date reads as a new poster. The price is read from the shop's own listing and left out when it isn't there. Product grids are two across on a phone and three from the large breakpoint. Controls are 44 px or more, except the calendar (days and selects 36 px, month arrows 40 px) and two small text buttons (Size guide and the new and full moon dates, 32 px). All clear the 24 px minimum of WCAG 2.5.8.

### Emotional design, and the tactics behind it

The aim is that a visitor feels the thing is already theirs before they pay, and has nothing left to fear when they do. Each tactic below is a real, well-tested one, put at the place a visitor actually hesitates. None of them hurries anyone, and none of them changes the look: it is all in the words, the order and the promise, so the page stays as plain as before.

| Where | What it says or does | The tactic |
| --- | --- | --- |
| The first lines ("Pick your birthday, or any day, to see the real moon.") | Asks for one small thing that is theirs | Self-reference, and a small first step that makes the next one easier |
| The readout under the moon ("About 10 days old") | Gives the date a size a person can feel | A specific, checkable detail where an adjective would go |
| The poster card ("Keep this moon on your wall", their own date on it, the price) | Shows what they just made, where it would hang | Psychological ownership; picturing it in use |
| "Made for your date" ("Birthdays, anniversaries, the day you met") | Names the days people actually pick, and says it is for someone | Naming the occasion, which is also naming the gift |
| A line at the top of a product page ("Hang the whole month.") | What it is for, before what it is made of; the same words the ads use | Benefit before feature; the page says what the ad said (message match) |
| "This is exactly what we'll make." under a birthday preview | Takes away the fear of getting a date wrong on something that can't be returned | Removing uncertainty at the one step where it is real |
| "If it arrives damaged or faulty, message us within 30 days and we'll replace it or refund you." beside the button | The refund policy's own promise, where the choice is made | Risk reversal |

Left out on purpose: countdowns, "only N left", "people are looking", invented reviews or counts, a timer on an offer, extras ticked for the buyer, a discount that appears when the visitor goes to leave. The goods are made to order, so there is no stock to run out of, and a line that says otherwise would not be true. The product-page lines live in `src/lib/feelings.ts`, with the rules for writing one. The mugs have none, as asked.

## Motion

The page is plain and the movement is where the life is. Two rules decide it. Anything the visitor causes (hover, press, open) stays under 300 ms: underlines 150, lifts 150, small state changes 250. And everything that moves on its own moves only `transform` and `opacity`, so it never repaints text, never takes room and never gets in the way of reading. There are no glows that wander, no particles, no craters on the moon: a moon is always a flat disc, a lit side, a shadow side and a thin ring. (A first animation pass added craters, an aurora, shooting stars and a frosted header; they made the page worse and were taken out.)

What moves, from the top of the home page:

- **The headline** arrives a word at a time, each rising out of a mask 45 ms after the one before. It is CSS, so it plays on the server's first paint without waiting for script. Buttons and option toggles press to 0.98. The words are plain cream: an earlier gleam on "moon" and "born" was dropped.
- **The moon** runs through a cycle on arrival and settles on tonight's phase while the percentage counts along. It leans a few degrees toward the pointer, a halo behind it breathes (opacity only), and stars at three depths drift slowly on their own, shift against the pointer and twinkle.
- **Stepping through dates** is a spring with a 300 ms visual duration, not a fixed curve: stepping day after day interrupts it, and a spring carries its speed into the next step.
- **The ticker** carries the next eight main phases past, once a minute, and stops under the pointer or the keyboard's focus. A plain list says the same for screen readers.
- **Scrolling**: sections and product cards rise 24 to 28 px as they enter, three cards to a row 80 ms apart. (A pinned "One month, one scroll" section ran a lunar cycle with the scroll; it read as a gimmick and was removed.) The moon pages do the same: the moon sweeps a cycle on arrival and each section rises in.
- **Product pictures** tilt up to 6 degrees toward the pointer with a soft glare, and zoom 2.5% on hover. Pointer devices only: a touch screen gets neither.
- **The header** stays at the top in solid paper and gains a soft edge once the page has moved. Moving to another page fades the new one in over 400 ms.

Reduced motion: `MotionConfig reducedMotion="user"` at the root turns the EasyUI components' movement into fades, a CSS block stops the sky, the ticker, the tilt, the halo and the headline, the moon jumps instead of sweeping, and the price and percentage digits land instead of rolling. `bun run motion` and `bun run keyboard` test these.

## Components

shadcn/ui: button, toggle, toggle-group, empty. EasyUI (easyui.site): sheet (the cart), badge (cart count), date picker and calendar (the moon's date), animated number (prices, percent lit), morphing button (Add to cart), unfold accordion (questions, product details), stepper (what happens after an order).

EasyUI components are copied into `src/components/ui/`, so they were changed where they fell short. What changed and why:

- **Unfold accordion**: it pointed at colour tokens this project doesn't define, so its hover state and text colours silently did nothing. It now reads the project's tokens. Titles are headings, the trigger and panel are linked, the focus ring sits inside the trigger so the container can't clip it, and the page can open an item (the size guide link).
- **Calendar**: month and year selects (any date in a few taps; the arrows alone were hundreds of clicks from 1990), a status line that announces the month, a today marker that reads against the paper, no empty sixth row.
- **Date picker**: focus moves onto the day when it opens, leaving the calendar closes it, it opens below its trigger and scrolls into view, the trigger is 44 px and its name includes the date.
- **Animated number**: digits land instead of rolling under reduced motion.
- **Sheet**: 44 px close button, solid focus ring.
- **Stepper**: a `label` prop so the list has a real name.

## Copy

Plain and factual, and about value: good materials, fair prices, shipping included. The word "printing" is not used on the site (the goods are "made to order"); delays and the no-returns-for-size rule are still stated plainly. US spelling (the shop's home market is the US). One list of what the shop sells, `SITE.range` in `src/lib/site.ts`, used by the heading, the page title, the description and the footer. No slogans, no reviews, no claims that can't be checked. Anything that makes a promise (production time, tracking emails, the 30 day damage window) has to be kept by whoever runs the shop: see [docs/LAUNCH.md](docs/LAUNCH.md).

## What was rejected, and why

- The first concept, with a joke printed on a crewneck: it meant nothing to someone who had seen the site.
- Warm cream with a serif and a terracotta accent, near-black with one acid accent, and a hairline broadsheet: the three looks generated sites default to. Nothing in a moon print points to any of them.
- A lavender palette that UI/UX Pro Max's search returned: it wasn't rooted in the product.
- Stock photographs as the hero: the products are the pictures, and the moon is the one image a stock library can't supply.
- A dark mode: the site's two grounds are the printed goods' own, and a third would be a guess.

## How the ten skills were used

| Skill | Used for |
| --- | --- |
| Anthropic frontend-design | A two-pass plan before any code, and the test for templated defaults |
| UI/UX Pro Max | Its design-system search; its output (lavender) was not used |
| Taste Skill | The ground and typeface for a retail page, copy-lint, the consistency checker and the finish gate (results in [docs/REVIEW.md](docs/REVIEW.md)) |
| Impeccable | Its rules for hierarchy, spacing, type, motion and copy, applied by hand. Its launcher program was not run |
| buildwithclaude subagents | The ui-ux-designer and accessibility-specialist agents each reviewed the running site independently; both lists were checked against the code and fixed |
| Bencium UX | Starting from evidence and type, not decoration: the moon is the only picture. Its rule against SVG applies to its own first round of exploration, not to the product art |
| shadcn | Components added by its rules; `components.json` was written by hand because its init is interactive |
| Apple Design | Foundations review of the web build: 44 pt targets, contrast figures, text sizes, reduced motion, writing, and "remove one accessory" |
| 12 principles of animation (userinterface-wiki) and motion design | Timings, springs for interruptible motion, press states, stagger, easing, tabular numerals, text wrap. No Lottie files are used: the moon is animated from its own maths |
| AccessLint (accessibility-audit) | The WCAG 2.2 audit in two tiers: axe-core over 15 states, then 26 hands-on keyboard, focus, reflow and reduced-motion checks |

Where two skills disagreed the stricter rule won: hover timings (motion design allows 350 ms, the animation rules say under 300), hero stagger (80 ms against under 50), the hero's height (the taste kit wants exactly one screen, the UX review wants goods in view, so the goods are inside the one screen).
