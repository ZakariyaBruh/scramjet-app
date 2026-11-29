# Dropshipping with CJdropshipping

**Status: not connected, and no dropshipped product has been added.**

## What I checked

- The Whop CLI has no CJdropshipping integration. Its command list covers products, variants, payments, shipments, domains and apps, but no supplier or dropshipping source, and nothing in its manifest mentions CJ.
- The Whop business has no linked external accounts (`whop external-accounts list` returns an empty list).
- No CJ credential exists in this environment. CJ's API needs a key from a CJ account, which only the account's owner can create.

So the "access to CJdropshipping via Whop" didn't turn out to exist. Printify and Whop are connected and working; CJ is not.

## Why nothing was added without it

Adding a product I can't see, price, order a sample of or get a real delivery time for would put an unknown on the shop. Moonday's one claim is that everything it sells is made to be right about the moon. A generic item with a moon on it, shipped from a warehouse I can't inspect, can't back that claim.

## If you want CJ products

1. Create a CJdropshipping account (or sign in to yours).
2. Generate an API key. The developer documentation ([Authentication](https://developers.cjdropshipping.com/en/api/api2/api/auth.html)) describes it this way: install the API app (Apps, Install App, API tab), choose Add API, give it a name, set the type to API Key, confirm, then copy the key from the API Key column. CJ's screens change, so follow what your account shows.
3. Give me the key through the secure credential form (I ask for it for the host `developers.cjdropshipping.com`), not in chat. The host also has to be allowed on the cloud environment's network.
4. I then list moon-related candidates, order a sample of each and look at it before anything is listed.

## Candidates to look at, not recommendations

These are categories I would check once there is access. I haven't seen any of them on CJ, so none is a recommendation.

- A moon phase lamp or night light. The easiest to find, the hardest to trust: check the size shown, whether the moon texture matches a real moon and the battery or USB spec.
- A lunar calendar or moon phase wall hanging.
- Moon phase jewellery.

For each one, before it goes on the site: a sample in hand, the delivery time to a US address, whether the supplier offers US warehouse stock, a photo that is not a stock render, and a price that still leaves a margin after Whop's fees.

## How a CJ product would be sold

The same way as the others: a hidden Whop product with a checkout link, stock at zero until launch. The difference is fulfilment: a paid order has to be sent to CJ, either by hand in CJ's dashboard or through its API, in the same step as the Printify orders ([docs/LAUNCH.md](LAUNCH.md), "Orders").
