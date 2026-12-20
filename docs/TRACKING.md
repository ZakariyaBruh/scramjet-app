# What the site tells Whop's pixel

Whop hosting puts the Whop pixel on every page. The site sends it the steps of a visit that Whop could not otherwise see: the pixel guide is at https://docs.whop.com/developer/ads/pixel. Its rules are the ones the code follows: fire a conversion after the action and once per action, never because a page loaded that a visitor can open without the action, and give an event that could arrive twice an `event_id` of its own, which Whop counts once for each event name.

| Event | Sent when | Carries |
| --- | --- | --- |
| `view_content` | a product page opens, and again when the buyer picks another variant | variant, product, price |
| `add_to_cart` | Add to cart is pressed (a birthday item: once the variant for its date is made) | variant, product, price |
| `initiate_checkout` | the cart's Check out is pressed, once the checkout page has its first amount | variant and product (a cart of one item only), value, currency, `event_id` |
| `initiate_checkout` | a wallet button (Apple Pay, Google Pay) is pressed on a product page | variant, product, price |

`purchase` is not sent: Whop processes the payment and reports the sale itself, and the guide says never to send one for a sale Whop processed.

## Started checkouts

One started checkout is one press of the cart's Check out. The code is in `src/lib/checkout/pixel.ts`.

1. The cart marks the press (`markCheckoutStart`): a new id, kept in memory and in the tab's storage.
2. The checkout page takes the mark as it opens (`takeCheckoutStart`) and, once its opening quote has come, sends `initiate_checkout` with that id. The value is the amount the page shows first, in its currency. A cart of one item names its variant and product; a larger one sends only the total.

The mark can be taken once, so:

- a refresh of the checkout page, or opening its link cold, sends nothing: before this, every load of the page sent a start, and each refresh added another;
- going back and pressing Check out again is a new press: it sends another, with a new id;
- a press whose page reloads on the way (a new build loading while the buyer pressed Check out) is carried by the tab's storage and sent once;
- a mark older than five minutes is ignored: it belongs to a press that led nowhere, such as a link opened in another tab.

The checkout page has no cart button, so a press cannot come from inside it. `bun run tracking` checks that, so if a cart is ever put on that page the test fails and says why it matters.

## Testing

`bun run tracking` (the dev server running) replaces the pixel with a recorder in the page and walks the steps: add to cart, Check out, back and Check out again, refresh, a cold visit, a cart of two products, and a birthday item with its date picked. Nothing reaches Whop's ad data. The birthday step makes one variant on Whop, for a date it picks at random each run (Whop refuses a second variant for the same item and date, see docs/LAUNCH.md), which the nightly cleanup removes once it is a week old; `NO_BIRTHDAY=1` leaves it out and `BIRTHDAY_DATE=YYYY-MM-DD` sets the date. Pass the live address to run it against the live site, where the recorder also keeps the real pixel from loading.

## The ads

The campaign's ad group, Moonday | US | Broad, optimizes for purchases. When started checkouts reach the ads about 50 times a week, duplicate the ad group in Whop's ads dashboard with started checkout as its goal and pause the original once the copy runs. Until then purchases are too rare for the ads to learn from, and an earlier step in the funnel is what the guide says to optimize for.
