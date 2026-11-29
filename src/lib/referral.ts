import referral from "../../catalog/referral.json";

// The referral program, in one place the site and the margin check
// (`printify.py margins --referral`) both read: catalog/referral.json.
//
// A friend who follows someone's link gets FRIEND_PERCENT off a first order.
// Once a friend has ordered, the person who shared the link gets REFERRER_PERCENT
// off every order they place. Whop takes one promo code per order, so the two
// never combine: the deepest discount any order can get is the larger of them.
export const FRIEND_PERCENT = referral.friend_percent;
export const REFERRER_PERCENT = referral.referrer_percent;

// Whop promo codes are the only store this program has: Whop's hosted apps have no
// database. A person's code is worked out from their email, so no lookup table is needed.
const FRIEND_PREFIX = "MOON-";
const OWN_PREFIX = "OWN-";

export const friendCodeFor = (key: string) => `${FRIEND_PREFIX}${key}`;
export const ownCodeFor = (key: string) => `${OWN_PREFIX}${key}`;

// The store's own checkout reads `promoCode` from any page's address and keeps it for the
// visit, so a link to the home page carries the discount to checkout.
export function codeLink(origin: string, code: string): string {
	return `${origin}/?promoCode=${encodeURIComponent(code)}`;
}

export function emailOk(email: string): boolean {
	return email.length <= 120 && /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email);
}

export type ReferralStatus = {
	/** The link to share. A friend who follows it gets FRIEND_PERCENT off a first order. */
	link: string;
	code: string;
	/** Set once a friend has ordered with the link: the sharer's own lifetime discount. */
	lifetime: { link: string; code: string } | null;
};
