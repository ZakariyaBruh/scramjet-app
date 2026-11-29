# Launch

The shop went live on November 29, 2026 at the owner's request, with all 20 products on sale. **Orders do not reach Printify automatically** (section 3), so fulfil each paid order by hand until that is built. The items below need your accounts, your money or your say-so; the order is the order I'd do them in.

## 1. Things only you can do

- [ ] **Rename the Whop business and add the logo.** The business is still titled "Momentum" (route `momentum-f61f`). The CLI's key can't edit the business (the API answers 404), so do it in Whop's dashboard. Upload `brand/logo-square.png`. Whop's own pages, receipts and emails show this name; the storefront and the checkout page already say Moonday.
- [ ] **Complete Whop's identity verification.** Payouts are inactive on the account (`standard_payout: inactive`), so money from sales can't be withdrawn until it's done. Card and bank payments are active.
- [ ] **Check that contact messages reach you.** The site shows no email address; people use the form at `/contact`. Each message becomes a Whop notification to the business's team: the title is the topic and the sender's name, the second line has their email and order number, and the text ends with "Reply to:" and their address, so you answer from your own mail. I sent one test message from the live site (`bun run contact https://moonday.whop.site`) and Whop accepted it, but I can't see your notifications from here. Confirm that a message from "Test Sender" reading "AUTOMATED TEST from scripts/contact.mjs" reached you in Whop. If it didn't, or you'd rather read messages in your inbox, say so: the alternative is a form service whose access key you create (the key maps to your email, which still never appears on the site). Until it's confirmed, treat the form as unproven: a visitor has no other way to reach you.
- [ ] **Read the policies.** `src/lib/policies.ts` holds drafts of the shipping, refund, privacy, terms and contact pages. They describe how the shop is set up (US only, made to order, shipping included), but I'm not a lawyer and have not checked them against Printify's current terms on reprints and returns.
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

## 3. Orders: nothing is automatic yet

When someone pays on Whop, nothing orders the item from Printify. This is the largest gap between here and a working shop. The options:

- **By hand.** For each paid order, create the order in Printify with the buyer's address. Each Whop variant has its Printify product and variant ids in its metadata (`printify_product_id`, `printify_variant_id`), so it's a lookup, not a guess. Fine for the first few orders.
- **Automatic, in two steps.** A Whop webhook on a successful payment calls Printify and creates the order. I'd build it to create the order as a draft and tell you, so you approve each one at first and don't pay for a mis-sized print. It needs the Printify token stored as a secret on the deployed app, so I'll ask before doing that. I haven't built it, because I can't test it against a real payment and I don't want to ship an order handler I haven't seen work.

Either way, add tracking numbers to the Whop order when Printify has them (`whop shipments`). Check on the test order whether buyers get an email from that.

## 4. Pausing and resuming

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
| Products on Whop | 20, all visible with unlimited stock |
| Products on Printify | 20, created in the shop and never published to a sales channel; 0 orders (checked through the API) |
| Storefront | deployed at moonday.whop.site |
| Referrals | on, after a first order: a friend gets 8% off, the customer 10% for good ([REFERRALS.md](REFERRALS.md)) |
| Contact | a form at `/contact`, delivered as a Whop notification to the team. Accepted by Whop in a live test; arrival in your Whop not yet confirmed |
| Affiliates | off on every product. Commissions would cost more than the margin |
| Open items | order automation, sales tax check, payouts verification, confirming contact messages reach you, the first real order (referral link, emails, print quality) |
