# Referrals

Give 8%, get 10% for good. The percentages are in `catalog/referral.json`; the site and the margin check both read that file.

Only someone who has bought something gets a link. The friend's discount is a little smaller than the sharer's because a friend's order is the first the shop sees from them, so there is less to go on, while the sharer is already a customer.

## How it works for a customer

1. They order something. Their link is on the order confirmation page as soon as the payment has gone through: `moonday.whop.site/?promoCode=MOON-XXXXXX`. Someone coming back later enters the email they ordered with on `/refer`.
2. A friend who follows the link has the code applied at checkout (the store's own checkout keeps a `promoCode` from any page's address) and gets 8% off a first order. The code only works for new customers, once each.
3. Once a friend has ordered, the sharer comes back to `/refer` with the same email and finds a lifetime code, `OWN-XXXXXX`, worth 10% off every order, with a link that applies it.

Discounts don't combine: Whop takes one promo code per order, so the deepest discount any order can get is 10%.

## How it works underneath

Whop's hosted apps have no database, so Whop's promo codes are the store. A person's six-character key is worked out from their email with an HMAC and a secret (`REFERRAL_SECRET`, an app secret), so the same email always gets the same codes and nobody can work one out from another. Nothing keeps a list of emails.

- `MOON-<key>` is created the first time a customer asks for a link.
- `OWN-<key>` is created when they ask again after the friend code's `uses` count is above zero.

**The purchase check.** The order page reads the payment itself from its address (the same read the page already makes to show the order) and only offers a link once the payment has settled. `/refer` asks Whop's payment list for a paid payment under the email. Whop only searches payments by email when the app's key may read emails (`member:email:read`); if it may not, nothing is found and the page says it can't find an order and points to the link on the confirmation page.

Code: `src/referral.server.ts` (the logic), `src/lib/referral.functions.ts` (the server functions), `src/routes/refer.tsx` (the page), `src/components/referral/` (the copy field and the box on the order page), `src/lib/referral.ts` (shared constants).

`bun run referral` tests the page against the dev server and Whop and archives its test code. Start the dev server with `REFERRAL_TEST_MODE=1` first: it makes addresses ending `@referral.test` count as customers so the test doesn't need a real payment. Production never sets it.

## Is it still profitable?

`python3 scripts/printify.py margins --referral` applies the deepest discount (the sharer's 10%) to every variant and fails if any falls under the floor in `catalog/referral.json` ($4.00 and 20%). Every variant must clear both: the lowest is the 3 x 3 in magnet at $4.13 net (33%), before ad spend and refunds. Run it again after any price or percentage change.

## Limits you should know about

- **Not yet seen with a real order.** The purchase check has been tested through the test-mode bypass and by reading payments in Whop, but no real customer has paid yet. On the first real order, check that the link appears on the confirmation page, and that `/refer` finds the order by email (it may not, if Whop won't search by email for this app's key: then people use the link on the confirmation page, and the page says so).
- **A lifetime code works for anyone who has it.** Whop can't tie a promo code to one email. The page tells the sharer to keep it private. At 10% the worst case is a public 10% coupon, which the margin check covers.
- **Self-referral is possible.** Someone can order, take their link, then order through it with a second email. That costs 8% on one order and gives them 10% afterwards. The margin check covers it.
- **Whop can only list promo codes, not fetch one by its code,** so each request reads the account's active codes a hundred at a time. Fine for hundreds of customers. With many thousands, keep an index instead.
- **Changing a percentage only affects codes made afterwards.** To change an existing one, archive it in Whop and let it be made again.
- **Whop stores codes in lower case** and matches them regardless of case. The code compares that way.
