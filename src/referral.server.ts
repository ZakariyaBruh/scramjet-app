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
import { FOLLOW_PERCENT, followCodeFor } from "./lib/follow";
import { classifyPayment } from "./lib/checkout/payment-state";
import { readPayment } from "./lib/checkout/order.server";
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

type Found = { uses: number; stock: number; unlimited: boolean };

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
			found.set(norm(item.code), { uses: item.uses, stock: item.stock, unlimited: item.unlimited_stock });
			if (found.size === wanted.length) break;
		}
		if (++pages > 5000) break;
	}
	return found;
}

/** "made" when the code is new, "existed" when Whop already had it. `singleUse` limits it to one purchase in all. */
async function createCode(code: string, percent: number, firstOrderOnly: boolean, singleUse = false): Promise<"made" | "existed"> {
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
			// The Instagram code is for one purchase: its stock is one, so a code that gets passed around
			// works once, whoever uses it. The friend's and the sharer's codes are not used up.
			unlimited_stock: !singleUse,
			...(singleUse ? { stock: 1 } : {}),
			// Everything here is bought once, not subscribed to, so the duration never applies.
			promo_duration_months: 1,
		});
		return "made";
	} catch (failure) {
		// Whop answers a code that exists with 400 "already been taken" (or 409): that is what
		// "ensure" wants.
		if (
			failure instanceof WhopError &&
			(failure.statusCode === 409 || /already been taken/i.test(failure.message))
		) {
			return "existed";
		}
		throw failure;
	}
}

// Only someone who has bought something gets a link. Whop searches payments by email when the
// credential may read emails; if it may not, nothing is found and the page says so.
// REFERRAL_TEST_MODE (never set in production) lets the automated test use `@referral.test` addresses.
async function hasPaidOrder(email: string): Promise<boolean> {
	if (process.env.REFERRAL_TEST_MODE && email.endsWith("@referral.test")) return true;
	const client = whopClient({ timeoutInSeconds: 8, maxRetries: 1 });
	const page = await client.payments.list({
		account_id: storefrontAccountId(),
		query: email,
		statuses: ["paid"],
		first: 10,
	});
	// A search by the full address that finds a paid payment is taken as a match: the results don't
	// carry the buyer's email to compare.
	for await (const _payment of page) return true;
	return false;
}

export type ReferralOutcome =
	| { ok: true; status: ReferralStatus }
	| { ok: false; reason: "email" | "no-order" | "unpaid" };

/** The link for someone who has bought something (found by their email). */
export async function referralForEmail(rawEmail: string): Promise<ReferralOutcome> {
	const email = rawEmail.trim().toLowerCase();
	if (!emailOk(email)) return { ok: false, reason: "email" };
	if (!(await hasPaidOrder(email))) return { ok: false, reason: "no-order" };
	return { ok: true, status: await referralStatus(email) };
}

/**
 * The link for the buyer of one order, read straight from the payment: the order page asks as soon
 * as the payment has gone through, so the link is there the moment someone has bought.
 */
export async function referralForPayment(paymentId: string): Promise<ReferralOutcome> {
	const read = await readPayment(paymentId);
	if (!read || !("payment" in read)) return { ok: false, reason: "no-order" };
	if (classifyPayment(read.state) !== "settled") return { ok: false, reason: "unpaid" };
	const email = read.payment.customer_email?.trim().toLowerCase();
	if (!email || !emailOk(email)) return { ok: false, reason: "no-order" };
	return { ok: true, status: await referralStatus(email) };
}

/**
 * The sharing link for an email, made if it doesn't exist yet, and the sharer's lifetime code once
 * a friend has ordered with it. Safe to call again and again for the same email.
 */
async function referralStatus(email: string): Promise<ReferralStatus> {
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

// Short-lived, per server instance: a brake on someone asking for codes in bulk, not a wall.
const asks: number[] = [];

export type FollowOutcome =
	| { ok: true; code: string; link: string }
	| { ok: false; reason: "email" | "busy" | "used" };

/** The one-time code for following on Instagram: FOLLOW_PERCENT off one purchase, a new customer's first, one per email. */
export async function followCodeForEmail(rawEmail: string): Promise<FollowOutcome> {
	const email = rawEmail.trim().toLowerCase();
	if (!emailOk(email)) return { ok: false, reason: "email" };
	const now = Date.now();
	while (asks.length > 0 && now - asks[0]! > 3600_000) asks.shift();
	if (asks.length >= 120) return { ok: false, reason: "busy" };
	asks.push(now);
	const code = followCodeFor(await referralKey(email));
	const made = await createCode(code, FOLLOW_PERCENT, true, true);
	// This email has had its code before. Once it has bought something with it the code is spent: say so
	// instead of handing back one that checkout will refuse.
	if (made === "existed") {
		const mine = (await findCodes([code])).get(norm(code));
		if (mine && !mine.unlimited && mine.uses >= mine.stock) return { ok: false, reason: "used" };
	}
	return { ok: true, code, link: codeLink(SITE.origin, code) };
}
