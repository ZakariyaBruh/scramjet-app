import { FOLLOW_PERCENT, followCodeFor } from "./follow";
import { FRIEND_PERCENT, REFERRER_PERCENT, friendCodeFor, ownCodeFor } from "./referral";

// The two offers the shop makes people a reason to pass on, said the same way wherever they appear: the bar
// above every page, the front page, the product page, the footer and the order page.
export { FOLLOW_PERCENT, FRIEND_PERCENT, REFERRER_PERCENT };

// Codes carry what they are in their prefix (see referral.ts and follow.ts), so a visitor who arrives by a link
// can be told what it gave them without asking Whop.
const FRIEND_PREFIX = friendCodeFor("");
const OWN_PREFIX = ownCodeFor("");
const FOLLOW_PREFIX = followCodeFor("");

/** What a link's code gave the visitor, as one sentence; null for a code that is not one of ours. */
export function linkOfferText(code: string | null | undefined): string | null {
	const upper = code?.toUpperCase();
	if (!upper) return null;
	if (upper.startsWith(FRIEND_PREFIX)) return `A friend sent you ${FRIEND_PERCENT}% off your first order.`;
	if (upper.startsWith(FOLLOW_PREFIX)) return `Your ${FOLLOW_PERCENT}% off is ready.`;
	if (upper.startsWith(OWN_PREFIX)) return `Your ${REFERRER_PERCENT}% off is ready.`;
	return null;
}

/** The words a friend's link shows in a message or a link preview, before the page is even open. */
export const FRIEND_LINK_TITLE = `A friend sent you ${FRIEND_PERCENT}% off Moonday`;
export const FRIEND_LINK_DESCRIPTION = `Moonday puts the real moon on things you keep. Pick any day and we make its moon on a poster, mug, tee and more. This link takes ${FRIEND_PERCENT}% off your first order.`;
export const isFriendCode = (code: string | null | undefined): boolean => !!code && code.toUpperCase().startsWith(FRIEND_PREFIX);
