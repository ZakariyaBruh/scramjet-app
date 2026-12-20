# Launch

The shop went live on November 29, 2026 at the owner's request, with all 31 products on sale. **Paid orders go to Printify automatically** (section 3), but no real order has gone through yet. The items below need your accounts, your money or your say-so; the order is the order I'd do them in.

## 1. Things only you can do

- [ ] **Rename the Whop business and add the logo.** The business is still titled "Momentum" (route `momentum-f61f`). The CLI's key can't edit the business (the API answers 404), so do it in Whop's dashboard. Upload `brand/logo-square.png`. Whop's own pages, receipts and emails show this name; the storefront and the checkout page already say Moonday.
- [ ] **Complete Whop's identity verification.** Payouts are inactive on the account (`standard_payout: inactive`), so money from sales can't be withdrawn until it's done. Card and bank payments are active.
- [ ] **Check that contact messages reach you.** The site shows no email address; people use the form at `/contact`. Each message becomes a Whop notification to the business's team: the title is the topic and the sender's name, the second line has their email and order number, and the text ends with "Reply to:" and their address, so you answer from your own mail. I sent one test message from the live site (`bun run contact https://moonday.whop.site`) and Whop accepted it, but I can't see your notifications from here. Confirm that a message from "Test Sender" reading "AUTOMATED TEST from scripts/contact.mjs" reached you in Whop. If it didn't, or you'd rather read messages in your inbox, say so: the alternative is a form service whose access key you create (the key maps to your email, which still never appears on the site). Until it's confirmed, treat the form as unproven: a visitor has no other way to reach you.
- [ ] **Read the policies.** `src/lib/policies.ts` holds drafts of the shipping, refund, privacy, terms and contact pages. They describe how the shop is set up (US shipping included and extra shipping added elsewhere, made to order), but I'm not a lawyer and have not checked them against Printify's current terms on reprints and returns.
- [ ] **Keep the promises the site makes, or change the words.** It says production takes one to three business days, that tracking details are emailed once an order ships, that damaged or misprinted items are replaced or refunded within 30 days, and that there are no returns for size or a change of mind. Those lines are in the FAQ, the cart, the product pages, the order confirmation and `src/lib/policies.ts`.
- [ ] **Rotate the credentials that were pasted into the chat.** The Whop API key and the Printify token were both typed into the conversation, so they're in its history. Create new ones and sign in again (`whop login`; replace the Printify credential on the cloud environment).
- [ ] **Check sales tax.** Whop adds tax to a quote: a $24 mug shipped to Texas came to $25.98. I haven't configured anything, so look at what your account collects and where before you rely on it.
- [ ] **Look at payment methods.** Cards and bank payments are on, buy-now-pay-later is off. PayPal is not enabled: product pages ask Whop for it and get a 404, which does no harm but shows in the browser console. Turn on any wallets you want in Whop's settings.

## 2. Proof the products

The pictures on the site are Printify's mockups, not photographs, and nothing has been held in the hand: you chose to spend the money on ads rather than samples (about $112 for one of each). So the first real orders are the proof. Look at what arrives, ideally before it goes to the customer, and check:

- The poster's navy against the off-white, and the matte finish.
- The desk mat's 2027 grid at the edges: nothing near the hem, rows aligned.
- The mug: the art is printed twice, once each side of the handle. Check both sides and the seam.
- The sweatshirt and tee: print size and placement on S and 2XL as well as M, and both colours.
- The tote: placement and size.

Replace the mockups with photographs of these once you have them. Real photographs are the biggest single improvement left on the site. Until then the site does not claim anything about how a product looks in the flesh beyond what the mockup shows.

## 3. Orders: automatic, not yet seen with a real payment

When a payment succeeds, Whop posts `payment.succeeded` to `https://moonday.whop.site/api/whop-webhook` (webhook `hook_d7zwoJrtRGRSF`, "Moonday: order to Printify"). `src/fulfil.server.ts` checks the signature, reads the payment from Whop, creates the order on Printify from the buyer's shipping address and each item's Whop variant metadata (`printify_product_id`, `printify_variant_id`). **What happens next depends on the app secret `FULFIL_MODE`.** It is `send` (since a card was put on Printify; the other secrets are `WHOP_WEBHOOK_KEY`, `PRINTIFY_TOKEN`, `PRINTIFY_SHOP_ID` and `ART_SECRET`): the order is sent to production at once and the team gets "Order sent to Printify". Unset or anything else: the order is saved on Printify but not sent, nothing is charged, and the team gets "New order to send on Printify" to send by hand. Switch with `whop apps secrets set --secret FULFIL_MODE=draft` (or `send`).

It orders only if the payment is paid and not refunded, has a complete US address, every quantity is 1 to 10, every item has its Printify ids, and the amount charged for the goods is at least 80% of list price (a promo code takes at most 10%). If any check fails nothing is ordered and the team gets "Order needs attention" with the reason: place that one by hand. A repeated webhook can't order twice (Printify keeps the payment id as `metadata.shop_order_id` and the handler looks for it first). A passing problem, such as Printify being down, answers 503 so Whop sends the event again. Printify emails the buyer its tracking details (`send_shipping_notification`).

Secrets on the app: `WHOP_WEBHOOK_KEY` (the webhook's signing secret), `PRINTIFY_TOKEN` (the token pasted at the start of the chat, valid until about November 2027; rotate it and `whop apps secrets set --secret PRINTIFY_TOKEN=...` if it leaks) and `PRINTIFY_SHOP_ID`.

**Tested:** `bun run fulfil` against the dev server in test mode: a wrong signature is refused, other events ignored, a one-line and a two-line order created on Printify (not sent, then cancelled), the same payment twice makes one order, and an unpaid payment, a non-US address, an incomplete address and an unknown variant are refused. On the live site, Whop's own test event reached the handler, was verified and answered "payment not found" (one notification, "Order webhook for an unknown payment", is the sign it worked).

**Not tested, because it needs a real payment:** that a live payment carries the shipping address and line items the way Whop's types say, that Printify takes a real order into production, and the shipping email. Watch the first real order: it should appear on Printify as "in production" within a minute, with a notification. If it doesn't, check `whop webhooks deliveries hook_d7zwoJrtRGRSF` and `whop apps logs`, and place it by hand.

**Money:** Printify charges for an order the moment it is sent to production (one mug costs about $15 including shipping), and the buyer's payment reaches you through Whop later, and only after payouts are verified (section 1). The shop has a $50 buffer on a card saved at Printify: that covers about two to four orders before the Whop payouts arrive, and an order that Printify can't charge for is not sent (the team is told) rather than lost. Keep an eye on the balance: a birthday desk mat costs about $23 to make and ship, a large puzzle about $30. A customer who has paid for something you can't produce is owed a refund.

Still by hand: nothing in the normal path. Tracking numbers are not copied back to the Whop order (`whop shipments`); buyers get Printify's email instead.

## 4. The birthday products

Eleven products let the buyer pick a date: a poster, mug, tote, tee, sweatshirt, cap, candle, desk mat, puzzle, magnet and pin (slugs `birthday-moon-*`). The page asks for the date, shows exactly what will be made, and adding to the cart makes a Whop variant for that date.

How it fits together: each product on the shelf has template variants (one per size or colour) that carry the price, the picture and, in their metadata, `personalise: birthday`, the artwork `layout` and the Printify blueprint, provider and variant. Picking a date copies a template onto a hidden "orders" product of its own (`engine_product_id`; its variants carry a date as well as a size) and returns that variant for the cart. The receipt names the date. When the payment succeeds the order handler reads the date and layout from that variant and orders on Printify with a link to the artwork: a signed address on this site (`/api/art/...`, made by `src/art.server.ts` with the secret `ART_SECRET`) that draws the artwork on request with `src/lib/birthday-art.ts`, the same code as the preview, on a canvas the size of the product's print area. Printify fetches it and makes the item. No product is created on Printify. (If Printify refuses the link twice, the handler falls back to making a one-off product from an uploaded copy, named "Birthday moon DATE (PAYMENT ID)"; that has not been needed in testing.) The moon is at 12:00 UTC on the date, as on the calendar and desk mat.

Things to know:

- **Nothing can be changed or returned once made**, and the product pages say so. A date typed wrong is the buyer's to check in the preview; the shipping and refund text already excludes returns for anything made to order.
- **Whop holds a variant per add-to-cart**, hidden, under the "orders" products (twelve a visitor an hour at most). A nightly job (the app's schedule, `17 4 * * *` UTC, `src/cleanup.server.ts`, entered through `src/worker.ts`) deletes the ones older than a week that no one bought. A variant with a payment or a member is never deleted: it is the receipt's record of the date. Look for "Dated variants cleaned" in `whop apps logs`.
- **A date and size added before.** Whop allows one variant for a set of attribute values on a product (otherwise: "Another variant on this product already has these attributes"), and every variant of a product must carry the same attribute names. So the first add of a date and size is made with the plain date in the `date` attribute, and a repeat of it (the same buyer again, another buyer with that date, the same date with another message, or a date in an order made earlier, which stays as the receipt's record) is made again with four letters and digits after the date: `1996-03-10 K7QD` (`src/personalise.server.ts`). Each add is a variant of its own, so the cleanup and the carts treat them all alike. Nothing reads the attribute: an order is made from the date and message in the metadata. Until 2026-12-20 a repeat showed "We couldn't make that just now" (found by `bun run tracking` on the live site; the logs for the week before show no buyer hit it). `bun run repeat` tests it. In `whop apps logs`, "Personalised variant: that date and size were added before" counts the repeats and "Personalised variant not made" is a real failure.
- **A bought template (no date)** can only happen by someone going around the page. The order handler refuses it and tells the team.
- **Printify's product list does not grow**: birthday orders make no products there.
- **Pin and cap**: the pin shows a short date (it's small and round); the cap is embroidered, so it has only the moon and a short date, in pale thread on Navy or Black.
- `bun run birthday` tests the pages, the variants and the checkout; `bun run fulfil` orders one dated item of every birthday product on Printify without sending it (cancel those orders and delete the one-off products afterwards).

## 5. Shipping outside the US

The shop ships to the US, Canada, the UK, Australia and the EU (`SHIP_TO` in `src/lib/shipping.ts`; the checkout's address form offers only those). **Price tags have the US shipping inside them and nothing more.** For an address elsewhere the checkout adds the extra Printify charges to send the cart there, less what it charges to send it to the US, as its own line ("Shipping outside the US" in the summary), so profit per order is the same as in the US and can't go negative. The extra is padded 15% (a promo code can take up to a tenth off that line and Whop's fee takes a share) and rounded up to a whole dollar, and is capped at $100 a cart.

How: `quoteOrder` (`src/lib/checkout/order.functions.ts`) asks `src/shipping.server.ts` for the line when the address isn't in the US. That reads Printify's shipping rates for each item's blueprint and provider (kept six hours; the map from product to blueprint is `src/lib/printify-routes.ts`), works out the extra, and adds one variant from a ladder of 100 on a hidden Whop product, "International shipping" (one per dollar, `src/lib/shipping-ladder.ts`). Because the line is in the quote, the buyer sees it, pays it, and Whop's receipt names it. An item a country has no rate for is refused with its name, though Printify's "rest of world" rate covers almost everything. The order handler orders a non-US address only when that line was paid, and never counts it as an item.

Things to know:

- **Run `python3 scripts/shipping_setup.py routes` after adding a product** (the quote needs its blueprint) and redeploy. Without it a cart containing that product can't be priced for an address abroad.
- **Heavy things cost a lot to send abroad**: a candle to Germany adds $34, a mug to Canada $11. The buyer sees it before paying. If you'd rather not ship an item abroad at all, say so and I'll refuse it by country.
- **Duties and import taxes** are the buyer's, collected by the carrier. The shipping policy says so. Whop adds sales tax or VAT by address as it does in the US: on the live checkout a UK address showed 20% VAT on the goods and the shipping line ($8.40 on a $24 mug plus $18 shipping), Canada showed none for an Ontario address. Which countries it collects for depends on your Whop tax settings, which I haven't configured, so check them before promoting abroad.
- **The delivery times on the site are for the US.** Abroad it is longer, and Printify's estimates vary by country.
- `bun run shipping` checks the sums against Printify's real rates, a Whop quote with the extra line, and that every product earns at least as many dollars abroad as in the US. `bun run fulfil` checks the order handler's rules for non-US addresses.

## 6. Pausing and resuming

The shop is live: products are visible with unlimited stock and the storefront is deployed. The commands that did it, and the one that undoes it:

```sh
python3 scripts/whop_sync.py live   # products visible, stock unlimited
whop apps deploy                    # publishes the storefront at moonday.whop.site
python3 scripts/whop_sync.py hide   # hidden again, stock zero
```

No real order has been placed yet. When the first one comes in, follow it through to delivery, and check what couldn't be tested before: the cart shows each item's price and a subtotal (it reads them from a Whop quote), the product page lets you pick every size, an out-of-stock size is marked unavailable, the order page shows the referral link (see [REFERRALS.md](REFERRALS.md)), and the buyer gets the emails the site promises.

A custom domain is `whop domains`, and `SITE.origin` in `src/lib/site.ts` should change with it.

## Where things stand

| | |
| --- | --- |
| Products on Whop | 31, all visible with unlimited stock |
| Products on Printify | 31 (plus one one-off product per birthday order), created in the shop and never published to a sales channel; 0 orders (checked through the API) |
| Storefront | deployed at moonday.whop.site |
| Referrals | on, after a first order: a friend gets 8% off, the customer 10% for good ([REFERRALS.md](REFERRALS.md)) |
| Contact | a form at `/contact`, delivered as a Whop notification to the team. Accepted by Whop in a live test; arrival in your Whop not yet confirmed |
| Affiliates | off on every product. Commissions would cost more than the margin |
| Orders | automatic (`FULFIL_MODE=send`): a signed Whop webhook places the Printify order and sends it to production. Tested except with a real payment |
| Birthday products | 11, each made for a date the buyer picks (section 4). Tested to the Printify order, not with a real payment |
| Search and sharing | every page has its own title, description, canonical address, preview and structured data; `/sitemap.xml` and `/robots.txt`; free moon pages (`/moon`, `/moon/<date>`, `/moon/<year>`) with a share picture for every date. What you do next is in [GROWTH.md](GROWTH.md): verify Search Console (the file is on the site), submit the sitemap, Bing, Pinterest, post your own moon |
| Open items | funds on the Printify account, the first real order, sales tax check, payouts verification, confirming contact messages reach you, the first real order (referral link, emails, print quality) |
