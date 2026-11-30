# Referrals

Two offers, one settings file. **Give 8%, get 10% for good** (a friend's first order, and the sharer's own orders after that) and **follow us on Instagram, get 5% off one purchase**. The percentages are in `catalog/referral.json`; the site and both margin checks read that file.

Only someone who has bought something gets a link. The friend's discount is a little smaller than the sharer's because a friend's order is the first the shop sees from them, so there is less to go on, while the sharer is already a customer.

## How it works for a customer

1. They order something. Their link is on the order confirmation page as soon as the payment has gone through: `moonday.whop.site/?promoCode=MOON-XXXXXX`. Someone coming back later enters the email they ordered with on `/refer`.
2. A friend who follows the link has the code applied at checkout (the store's own checkout keeps a `promoCode` from any page's address) and gets 8% off a first order. The code only works for new customers, once each.
3. Once a friend has ordered, the sharer comes back to `/refer` with the same email and finds a lifetime code, `OWN-XXXXXX`, worth 10% off every order, with a link that applies it.

Discounts don't combine: Whop takes one promo code per order, so the deepest discount any order can get is 10%.

## The Instagram code

`/follow` gives a code for following `@the.moonday.shop`: `FOLLOW-<key>`, 5% off **one purchase**. Whop enforces the limits, not the page: the code is for new customers only, one per customer, and its stock is **one**, so a code that is passed around works once, for whoever uses it first. One code per email (the key comes from the email, so asking again returns the same code, or says it has been used). Instagram gives a website no way to check who follows, so the page asks the visitor to tick a box: it runs on trust, and the worst case is a new customer's first order at 5% off.

## Where the offers show

One set of words, kept in `src/lib/offers.ts`: the bar above every page (`OfferBar`, with a "Get my code" button for Instagram and a link for give-and-get), the front page's two offer rows, the box under the buy buttons on a product page (`ProductOffers`), the footer, `/follow` and `/refer`, and the order page, which also offers Share and Email buttons (`ShareLink`). A visitor who arrives by a link with a code (`?promoCode=`) is told what it gave them in the bar, and a friend's link previews as "A friend sent you 8% off Moonday" when it is pasted into a message (the front page's `og:*` tags; its canonical address stays `/`).

## How it works underneath

Whop's hosted apps have no database, so Whop's promo codes are the store. A person's six-character key is worked out from their email with an HMAC and a secret (`REFERRAL_SECRET`, an app secret), so the same email always gets the same codes and nobody can work one out from another. Nothing keeps a list of emails.

- `MOON-<key>` is created the first time a customer asks for a link.
- `OWN-<key>` is created when they ask again after the friend code's `uses` count is above zero.

**The purchase check.** The order page reads the payment itself from its address (the same read the page already makes to show the order) and only offers a link once the payment has settled. `/refer` asks Whop's payment list for a paid payment under the email. Whop only searches payments by email when the app's key may read emails (`member:email:read`); if it may not, nothing is found and the page says it can't find an order and points to the link on the confirmation page.

Code: `src/referral.server.ts` (the logic), `src/lib/referral.functions.ts` (the server functions), `src/routes/refer.tsx` (the page), `src/components/referral/` (the copy field and the box on the order page), `src/lib/referral.ts` (shared constants).

`bun run referral` tests the page against the dev server and Whop and archives its test code. Start the dev server with `REFERRAL_TEST_MODE=1` first: it makes addresses ending `@referral.test` count as customers so the test doesn't need a real payment. Production never sets it.

## Is it still profitable?

`python3 scripts/printify.py margins --referral` applies the deepest discount any offer can give (the larger of the friend's, the sharer's and the Instagram percentages: 10%) to every variant and fails if any falls under the floor in `catalog/referral.json` ($4.00 and 20%). Every variant must clear both: the lowest is the 3 x 3 in magnet at $4.13 net (33%), before ad spend and refunds. That is 13 cents of room, so a small rise in Printify's cost or shipping for the magnet would take it under: run the check again after any price, cost or percentage change. `node scripts/shipping.mjs` does the same for orders to the UK, Australia, Canada and Europe.

**Why the offers must never add up.** One promo code per order is a fact of Whop's payment request (it carries a single `promo_code`), and the checkout's code box holds one applied code at a time (it has to be removed before another is entered). If two could stack, the floor would break: at 13% (the friend's 8% and Instagram's 5%) the caps, the magnets and the puzzles fall under it, and at 15% (the sharer's 10% and Instagram's 5%) the playing cards do too (`printify.py margins --discount 15` lists them). So never add a second code field, a "stackable" code or an automatic discount without raising prices on those items first.

## Limits you should know about

- **Not yet seen with a real order.** The purchase check has been tested through the test-mode bypass and by reading payments in Whop, but no real customer has paid yet. On the first real order, check that the link appears on the confirmation page, and that `/refer` finds the order by email (it may not, if Whop won't search by email for this app's key: then people use the link on the confirmation page, and the page says so).
- **A lifetime code works for anyone who has it.** Whop can't tie a promo code to one email. The page tells the sharer to keep it private. At 10% the worst case is a public 10% coupon, which the margin check covers.
- **Self-referral is possible.** Someone can order, take their link, then order through it with a second email. That costs 8% on one order and gives them 10% afterwards. The margin check covers it.
- **Whop can only list promo codes, not fetch one by its code,** so each request reads the account's active codes a hundred at a time. Fine for hundreds of customers. With many thousands, keep an index instead.
- **Changing a percentage only affects codes made afterwards.** To change an existing one, archive it in Whop and let it be made again.
- **Whop stores codes in lower case** and matches them regardless of case. The code compares that way.
