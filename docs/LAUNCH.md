# Before the first sale

Nothing here has been done on your behalf, because each item needs your accounts, your money or your say-so. The order is the order I'd do them in.

## 1. Things only you can do

- [ ] **Rename the Whop business and add the logo.** The business is still titled "Momentum" (route `momentum-f61f`). The CLI's key can't edit the business (the API answers 404), so do it in Whop's dashboard. Upload `brand/logo-square.png`. Whop's own pages, receipts and emails show this name; the storefront and the checkout page already say Moonday.
- [ ] **Complete Whop's identity verification.** Payouts are inactive on the account (`standard_payout: inactive`), so money from sales can't be withdrawn until it's done. Card and bank payments are active.
- [ ] **Set a real support address.** `src/lib/site.ts` holds `hello@moonday.example`, a placeholder. The footer, the contact page and the order-complete page read it from there.
- [ ] **Read the policies.** `src/lib/policies.ts` holds drafts of the shipping, refund, privacy, terms and contact pages. They describe how the shop is set up (US only, made to order, shipping included), but I'm not a lawyer and have not checked them against Printify's current terms on reprints and returns.
- [ ] **Keep the promises the site makes, or change the words.** It says production takes one to three business days, that tracking details are emailed once an order ships, that damaged or misprinted items are replaced or refunded within 30 days, and that there are no returns for size or a change of mind. Those lines are in the FAQ, the cart, the product pages, the order confirmation and `src/lib/policies.ts`.
- [ ] **Rotate the credentials that were pasted into the chat.** The Whop API key and the Printify token were both typed into the conversation, so they're in its history. Create new ones and sign in again (`whop login`; replace the Printify credential on the cloud environment).
- [ ] **Check sales tax.** I haven't configured it. Whop's `payment-quotes` include a tax line; look at how your account handles US sales tax before taking orders.
- [ ] **Look at payment methods.** Cards and bank payments are on, buy-now-pay-later is off. Turn on any wallets you want in Whop's settings. I haven't verified which are available to the account.

## 2. Proof the products

The pictures on the site are Printify's mockups, not photographs. Before launch, order one of each product to your own address (about $112 at today's costs, if each ships separately) and check:

- The poster's navy against the off-white, and the matte finish.
- The desk mat's 2027 grid at the edges: nothing near the hem, rows aligned.
- The mug: the art is printed twice, once each side of the handle. Check both sides and the seam.
- The sweatshirt and tee: print size and placement on S and 2XL as well as M, and both colours.
- The tote: placement and size.

Replace the mockups with photographs of these once you have them. Real photographs are the biggest single improvement left on the site.

## 3. Orders: nothing is automatic yet

When someone pays on Whop, nothing orders the item from Printify. This is the largest gap between here and a working shop. The options:

- **By hand.** For each paid order, create the order in Printify with the buyer's address. Each Whop variant has its Printify product and variant ids in its metadata (`printify_product_id`, `printify_variant_id`), so it's a lookup, not a guess. Fine for the first few orders.
- **Automatic, in two steps.** A Whop webhook on a successful payment calls Printify and creates the order. I'd build it to create the order as a draft and tell you, so you approve each one at first and don't pay for a mis-sized print. It needs the Printify token stored as a secret on the deployed app, so I'll ask before doing that. I haven't built it, because I can't test it against a real payment and I don't want to ship an order handler I haven't seen work.

Either way, add tracking numbers to the Whop order when Printify has them (`whop shipments`). Check on the test order whether buyers get an email from that.

## 4. Going live

Only after everything above:

```sh
python3 scripts/whop_sync.py live   # products visible, stock unlimited
whop apps deploy                    # publishes the storefront at moonday.whop.site
```

Then place a real order for the cheapest product yourself, follow it through to delivery and refund it. On that order, check three things that can't be tested while stock is zero: the cart shows each item's price and a subtotal (it reads them from a Whop quote), the product page lets you pick every size, and an out-of-stock size is marked unavailable. `python3 scripts/whop_sync.py hide` reverses the first command: hidden again, stock zero.

A custom domain is `whop domains`, and `SITE.origin` in `src/lib/site.ts` should change with it.

## Where things stand

| | |
| --- | --- |
| Products on Whop | 6, all hidden, all 26 variants at zero stock (verified) |
| Products on Printify | 6, created in the shop and never published to a sales channel; 0 orders (checked through the API) |
| Storefront | built, previewed locally, not deployed |
| Affiliates | off on every product. Commissions would cost more than the margin |
| Open items | everything above |
