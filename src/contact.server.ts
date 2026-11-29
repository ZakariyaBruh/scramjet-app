import { getRequestHeader } from "./lib/request.server";
import { CONTACT_LIMITS, topicLabel } from "./lib/contact";
import { emailOk } from "./lib/referral";
import { storefrontAccountId, whopClient } from "./whop.server";

// The contact form has no mailbox and no database behind it. A message becomes a notification to
// the Whop business's team (the owner sees it in Whop), with the sender's email in the text so the
// owner can answer from their own mail.
//
// Spam is kept off in three cheap ways: a hidden field a person never fills, a signed timestamp
// (`CONTACT_SECRET`) that has to be between three seconds and two hours old, and a per-visitor
// limit. The limit lives in this server's memory, so it is a brake, not a wall.

const MIN_AGE_MS = 3_000;
const MAX_AGE_MS = 2 * 60 * 60 * 1000;
const PER_VISITOR = 5;
const PER_HOUR_ALL = 60;
const HOUR = 60 * 60 * 1000;

const visits = new Map<string, number[]>();
let everyone: number[] = [];

async function sign(text: string): Promise<string> {
	const secret = process.env.CONTACT_SECRET;
	if (!secret) throw new Error("CONTACT_SECRET is not set");
	const encoder = new TextEncoder();
	const key = await crypto.subtle.importKey(
		"raw",
		encoder.encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
	const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(`contact:${text}`)));
	return Array.from(bytes.slice(0, 12), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function contactToken(now = Date.now()): Promise<string> {
	return `${now}.${await sign(String(now))}`;
}

async function tokenAgeOk(token: unknown, now: number): Promise<boolean> {
	if (typeof token !== "string") return false;
	const [stamp, signature] = token.split(".");
	if (!stamp || !signature || !/^\d{10,16}$/.test(stamp)) return false;
	if ((await sign(stamp)) !== signature) return false;
	const age = now - Number(stamp);
	return age >= MIN_AGE_MS && age <= MAX_AGE_MS;
}

function underLimit(visitor: string, now: number): boolean {
	everyone = everyone.filter((at) => now - at < HOUR);
	const mine = (visits.get(visitor) ?? []).filter((at) => now - at < HOUR);
	if (mine.length >= PER_VISITOR || everyone.length >= PER_HOUR_ALL) {
		visits.set(visitor, mine);
		return false;
	}
	mine.push(now);
	everyone.push(now);
	visits.set(visitor, mine);
	if (visits.size > 5000) visits.clear();
	return true;
}

// Control characters out, runs of blank lines folded, and a hard length.
const clean = (value: unknown, max: number): string =>
	typeof value === "string"
		? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, max)
		: "";

export type ContactResult = "sent" | "invalid" | "slow" | "busy" | "unavailable";

export async function sendContact(input: Record<string, unknown>, now = Date.now()): Promise<ContactResult> {
	// A person never sees this field. A bot that fills every field does.
	if (clean(input.website, 200) !== "") return "sent";
	if (!(await tokenAgeOk(input.token, now))) return "slow";

	const name = clean(input.name, CONTACT_LIMITS.name);
	const email = clean(input.email, CONTACT_LIMITS.email).toLowerCase();
	const order = clean(input.order, CONTACT_LIMITS.order);
	const message = clean(input.message, CONTACT_LIMITS.message);
	const topic = topicLabel(clean(input.topic, 20));
	if (!name || !emailOk(email) || message.length < CONTACT_LIMITS.messageMin) return "invalid";

	const visitor = getRequestHeader("cf-connecting-ip") ?? "unknown";
	if (!underLimit(visitor, now)) return "busy";

	try {
		await whopClient({ timeoutInSeconds: 8, maxRetries: 1 }).notifications.create({
			account_id: storefrontAccountId(),
			title: `${topic}: ${name}`.slice(0, 120),
			subtitle: [email, order && `order ${order}`].filter(Boolean).join(" · ").slice(0, 160),
			content: `${message}\n\nReply to: ${email}`.slice(0, 1800),
		});
		return "sent";
	} catch (failure) {
		const body = failure instanceof Error && "body" in failure ? JSON.stringify((failure as { body: unknown }).body) : "";
		console.error("Contact message not delivered", failure instanceof Error ? failure.message : failure, body.slice(0, 300));
		return "unavailable";
	}
}
