# Product

## What Moonday sells

Goods printed with the real phases of the moon. The moon is the only picture, and it is computed for the date, so it is correct: the poster shows the eight phases in order, the desk mat shows every day of 2027, and the clothes and the tote carry one to eight moons across the front.

A visitor should understand that in a few seconds, without exploring. The home page says it in its first lines ("Pick your birthday, or any day, to see the real moon. We make it on a poster, a mug, a tee or a candle."), opens with today's moon, which they can step through by date. Under it stands the poster for the date shown, drawn for that day, with its price and one button; the mug, tee and candle are plain links beside it, with the date already filled in. (On a phone the moon and the date to pick are on the first screen, and picking a date brings the poster's button onto the screen.) A section right under the first screen, "What Moonday is", gives the three ideas in plain words: the real moon, your date made for you, and the moon of the year. Below it the shelf is two: "Made for your date" (the birthday products, also at `/collections/birthday`) and "Ready-made".

## Who it is for

People who want a plain, well-made print or piece of clothing that happens to be about the moon: desks, kitchens, a gift for someone who looks up. Not a novelty audience, so the copy doesn't joke and the goods carry no slogans.

## Voice

Plain and factual. Say what the thing is, what it is made of and what it costs. No slogans, no invented claims, no reviews or "as seen in" until they are real. Prices include shipping to the United States. The shop also ships to Canada, the UK, Australia and the EU, where the extra shipping is added at checkout as its own line, never hidden in the price. It says so in the footer, in the questions on the home page and on the shipping policy.

## Range and money

Prices are what the buyer pays, shipping included. Net is what is left after Printify's production cost, Printify's US shipping and an estimate of Whop's fees (3.5% plus $0.40: 2.7% + $0.30 card processing, 0.8% orchestration, $0.03 for 3-D Secure and $0.07 for fraud screening). Figures come from `python3 scripts/printify.py margins` and will move when Printify changes its prices.

| Product | Variants | Price | Net | Margin |
| --- | --- | --- | --- | --- |
| Moon phases poster, matte | 12 x 18 in / 20 x 30 in | $32 / $42 | $12.65 / $18.64 | 40% / 44% |
| 2027 moon calendar desk mat | 12 x 22 in / 16 x 32 in | $40 / $48 | $15.92 / $19.53 | 40% / 41% |
| Moon phases mug, 11 oz | one | $24 | $9.03 | 38% |
| Moon phases sweatshirt | Navy, Sand; S to 2XL | $54 (2XL $58) | about $23.50 | 42 to 43% |
| Triple moon tee | Navy, Natural; S to 2XL | $32 (2XL $34) | $12.44 Navy, $15.48 Natural | 37 to 39%, 46 to 48% |
| Crescent moon tote | one | $26 | $9.77 | 38% |

The seven newer products reuse these blueprints and prices, so their margins match: the 2027 full moon, Apollo 11 and night-phases posters ($32 and $42, as the first poster), the phases desk mat ($40 and $48, as the calendar mat), the full moon tee and sweatshirt ($32 and $54, as the triple moon tee and the sweatshirt) and the eight phases tote ($26, as the crescent tote). `python3 scripts/printify.py margins` prints every variant.

### The seven items added later

Prices were set from Printify's real costs so that every variant still clears $4.00 net and 20% after the referral program's deepest discount (10% off). Printify Choice picks the provider for most of them.

| Product | Variants | Price | Net at full price | Margin |
| --- | --- | --- | --- | --- |
| Moon phases candle, 9 oz soy wax | eight scents (same cost each) | $34 | $10.57 | 31% |
| 2027 moon calendar, wall, 11 x 8.5 in | one | $30 | $9.57 | 32% |
| Triple moon dad cap, embroidered | Black, Navy | $40 | $11.75 | 29% |
| Moon phases magnet | 3 x 3 in / 4 x 4 in | $14 / $16 | $5.48 / $7.00 | 39% / 44% |
| Crescent moon pin | 1.25 in / 2.25 in | $14 / $15 | $6.07 / $6.87 | 43% / 46% |
| Lunar month puzzle | 120 / 252 / 500 pieces | $32 / $38 / $46 | $9.46 / $11.06 / $13.06 | 30% / 29% / 28% |
| Moon phases playing cards, poker deck | one | $32 | $9.46 | 30% |

Shipping is most of the cost of the small things: a pin costs $2.25 to make and $4.79 to ship, so it sells at $14. The wall calendar is for 2027 only, like the desk mat. The cap's embroidery is expensive ($21.36), which is why it is the dearest garment per unit of cloth.

With the referral program's deepest discount (10% off) the lowest net is $4.13, 33%, on the 3 x 3 in magnet (`python3 scripts/printify.py margins --referral`, which now checks every variant against both floors). That is before ad spend and refunds.

Margins don't include refunds, reprints, returns or sales tax. Printify handles reprints for defects; check its current terms before relying on that.

Printify quotes a higher US shipping rate for the Navy tee than for the Natural one ($7.99 against $4.95), which is why its margin is lower. I don't know why the rates differ. Raise the Navy price or drop the colour if that matters.

## The 2027 desk mat is a seasonal product

Its date range is the point of it, and it stops being useful at the end of 2027. A 2028 version means changing the year in the desk mat section of `pod/src/render-moon.mjs` (it is written there, not passed in), rendering again and adding a catalog entry.

## Next

The home page already shows the moon on any date. The moon on a date the buyer picks is built: eleven birthday products on the same blueprints, at the same prices as the plain versions, so the margins in the tables above hold for them ([docs/LAUNCH.md](docs/LAUNCH.md), section 4). Next, if they sell: a birthday wall calendar, playing cards, or a pair of dates (two people, one moon each).

## What the site is not

Not a dropshipping store of generic goods. A moon lamp from a marketplace would be cheaper to add, but its quality and delivery time would be unknown and the shop's one claim, that everything here is made to be right about the moon, would stop being true. See [docs/SOURCING.md](docs/SOURCING.md) for where dropshipping stands.
