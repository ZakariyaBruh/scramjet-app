# Referrals

Give 10%, get 5% for good. The percentages are in `catalog/referral.json`; the site and the margin check both read that file.

## How it works for a customer

1. They enter their email on `/refer` and get a link: `moonday.whop.site/?promoCode=MOON-XXXXXX`.
2. A friend who follows the link has the code applied at checkout (the store's own checkout keeps a `promoCode` from any page's address) and gets 10% off a first order. The code only works for new customers, once each.
3. Once a friend has ordered, the sharer comes back to `/refer` with the same email and finds a lifetime code, `OWN-XXXXXX`, worth 5% off every order, with a link that applies it.

Discounts don't combine: Whop takes one promo code per order, so the deepest discount any order can get is 10%.

## How it works underneath

Whop's hosted apps have no database, so Whop's promo codes are the store. A person's six-character key is worked out from their email with an HMAC and a secret (`REFERRAL_SECRET`, an app secret), so the same email always gets the same codes and nobody can work one out from another. Nothing keeps a list of emails.

- `MOON-<key>` is created the first time someone asks for a link.
- `OWN-<key>` is created when someone asks again after the friend code's `uses` count is above zero.

Code: `src/referral.server.ts` (the logic), `src/lib/referral.functions.ts` (the server function), `src/routes/refer.tsx` (the page), `src/lib/referral.ts` (shared constants). `bun run referral` tests it against the dev server and Whop and archives its test code.

## Is it still profitable?

`python3 scripts/printify.py margins --referral` applies the deepest discount to every variant and fails if any falls under the floor in `catalog/referral.json` ($4.00 and 20%). At 10% off the lowest is the mug at $6.71 (31%), before ad spend and refunds. Run it again after any price or percentage change.

## Limits you should know about

- **A lifetime code works for anyone who has it.** Whop can't tie a promo code to one email. The page tells the sharer to keep it private. At 5% the worst case is a public 5% coupon.
- **Self-referral is possible.** Someone can get a link, then order through it with a second email. That costs 10% on one order and gives them 5% afterwards. The margin check covers it.
- **Open to anyone.** Asking for a link needs only an email, not a past order, which makes the program a growth tool rather than a loyalty scheme. Each new email creates one promo code in Whop. A flood of fake emails would clutter the promo list; archive them there if it happens.
- **Whop can only list promo codes, not fetch one by its code,** so each request reads the account's active codes a hundred at a time. Fine for hundreds of customers. With many thousands, keep an index instead.
- **Changing a percentage only affects codes made afterwards.** To change an existing one, archive it in Whop and let it be made again.
- **Whop stores codes in lower case** and matches them regardless of case. The code compares that way.
