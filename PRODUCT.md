# Product

## What Moonday sells

Goods printed with the real phases of the moon. The moon is the only picture, and it is computed for the date, so it is correct: the poster shows the eight phases in order, the desk mat shows every day of 2027, and the clothes and the tote carry one to eight moons across the front.

A visitor should understand that in a few seconds. The home page opens with today's moon, which they can step through by date.

## Who it is for

People who want a plain, well-made print or piece of clothing that happens to be about the moon: desks, kitchens, a gift for someone who looks up. Not a novelty audience, so the copy doesn't joke and the goods carry no slogans.

## Voice

Plain and factual. Say what the thing is, what it is made of and what it costs. No slogans, no invented claims, no reviews or "as seen in" until they are real. Prices include shipping, and the shop ships to the United States only. It says so in the footer, in the questions on the home page and on the shipping policy.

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

With the referral program's deepest discount (10% off) the lowest net is still $6.71, 31%, on the mug (`python3 scripts/printify.py margins --referral`). That is before ad spend and refunds.

Margins don't include refunds, reprints, returns or sales tax. Printify handles reprints for defects; check its current terms before relying on that.

Printify quotes a higher US shipping rate for the Navy tee than for the Natural one ($7.99 against $4.95), which is why its margin is lower. I don't know why the rates differ. Raise the Navy price or drop the colour if that matters.

## The 2027 desk mat is a seasonal product

Its date range is the point of it, and it stops being useful at the end of 2027. A 2028 version means changing the year in the desk mat section of `pod/src/render-moon.mjs` (it is written there, not passed in), rendering again and adding a catalog entry.

## Next

The home page already shows the moon on any date. A print of the moon on a date the buyer picks, such as a birthday, is the obvious next product. Selling it needs two things the shop doesn't have yet: a way to put the chosen date into the print file for each order, and automatic order fulfilment ([docs/LAUNCH.md](docs/LAUNCH.md), "Orders").

## What the site is not

Not a dropshipping store of generic goods. A moon lamp from a marketplace would be cheaper to add, but its quality and delivery time would be unknown and the shop's one claim, that everything here is made to be right about the moon, would stop being true. See [docs/SOURCING.md](docs/SOURCING.md) for where dropshipping stands.
