import { WhopError } from "@whop/sdk";
import {
	codeLink,
	emailOk,
	FRIEND_PERCENT,
	friendCodeFor,
	ownCodeFor,
	REFERRER_PERCENT,
	type ReferralStatus,
} from "./lib/referral";
import { SITE } from "./lib/site";
import { storefrontAccountId, whopClient } from "./whop.server";

// Whop's hosted apps have no database, so this program keeps its state in Whop's promo codes.
//
//   MOON-<key>  the link a person shares. FRIEND_PERCENT off a first order, new customers only.
//   OWN-<key>   the sharer's own lifetime code: REFERRER_PERCENT off, no limit. It exists only once
//               a friend has ordered with MOON-<key> (the code's `uses` is above zero).
//
// <key> is six characters worked out from the person's email with a secret (REFERRAL_SECRET), so
// the same email always lands on the same codes and nobody can work one out from another.

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export async function referralKey(email: string): Promise<string> {
	const secret = process.env.REFERRAL_SECRET;
	if (!secret) throw new Error("REFERRAL_SECRET is not set");
	const encoder = new TextEncoder();
	const key = await crypto.subtle.importKey(
		"raw",
		encoder.encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
	const signed = new Uint8Array(
		await crypto.subtle.sign("HMAC", key, encoder.encode(email.trim().toLowerCase())),
	);
	return Array.from(signed.slice(0, 6), (byte) => ALPHABET[byte % ALPHABET.length]).join("");
}

type Found = { uses: number };

// Whop keeps codes in lower case and matches them without regard to case, so everything here
// compares lower-cased.
const norm = (code: string) => code.toLowerCase();

// Whop can't fetch a promo code by its code, only list them, so this reads the account's active
// codes (a hundred a page) until it has both of the ones it wants. Fine for a young store; with
// many thousands of codes, keep an index instead.
async function findCodes(wantedCodes: string[]): Promise<Map<string, Found>> {
	const wanted = wantedCodes.map(norm);
	const client = whopClient({ timeoutInSeconds: 8, maxRetries: 1 });
	const found = new Map<string, Found>();
	let pages = 0;
	const page = await client.promoCodes.list({
		account_id: storefrontAccountId(),
		status: "active",
		first: 100,
	});
	for await (const item of page) {
		if (item.code && wanted.includes(norm(item.code))) {
			found.set(norm(item.code), { uses: item.uses });
			if (found.size === wanted.length) break;
		}
		if (++pages > 5000) break;
	}
	return found;
}

async function createCode(code: string, percent: number, firstOrderOnly: boolean) {
	const client = whopClient({ timeoutInSeconds: 8, maxRetries: 1 });
	try {
		await client.promoCodes.create({
			account_id: storefrontAccountId(),
			code,
			promo_type: "percentage",
			amount_off: percent,
			base_currency: "usd",
			// A friend's code is for people who haven't ordered, once each. The sharer's own code
			// is for someone who has, as often as they like.
			new_users_only: firstOrderOnly,
			one_per_customer: firstOrderOnly,
			unlimited_stock: true,
			// Everything here is bought once, not subscribed to, so the duration never applies.
			promo_duration_months: 1,
		});
	} catch (failure) {
		// Whop answers a code that exists with 400 "already been taken" (or 409): that is what
		// "ensure" wants.
		if (
			failure instanceof WhopError &&
			(failure.statusCode === 409 || /already been taken/i.test(failure.message))
		) {
			return;
		}
		throw failure;
	}
}

/**
 * The sharing link for an email, made if it doesn't exist yet, and the sharer's lifetime code once
 * a friend has ordered with it. Safe to call again and again for the same email.
 */
export async function referralStatus(rawEmail: string): Promise<ReferralStatus> {
	const email = rawEmail.trim().toLowerCase();
	if (!emailOk(email)) throw new Error("not an email");
	const key = await referralKey(email);
	const friend = friendCodeFor(key);
	const own = ownCodeFor(key);

	const found = await findCodes([friend, own]);
	if (!found.has(norm(friend))) await createCode(friend, FRIEND_PERCENT, true);
	const shared = found.get(norm(friend));
	let lifetime: ReferralStatus["lifetime"] = null;
	if (shared && shared.uses > 0) {
		if (!found.has(norm(own))) await createCode(own, REFERRER_PERCENT, false);
		lifetime = { code: own, link: codeLink(SITE.origin, own) };
	}
	return { code: friend, link: codeLink(SITE.origin, friend), lifetime };
}
