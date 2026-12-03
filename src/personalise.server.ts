import { getRequestHeader } from "./lib/request.server";
import { cleanMessage, LAYOUTS, type LayoutName, parseBirthday, shortDate } from "./lib/birthday-art.ts";
import { storefrontAccountId, whopClient } from "./whop.server";

// A birthday product is bought as a variant made for one date. The product on the shelf has a template
// variant per size (price, picture, Printify ids). When a buyer picks a date this makes a copy of the
// template for that date on a hidden product of its own (the "engine" product: its variants all carry a date as
// well as a size), and hands back its id for the cart. Everything after that, the cart, the quote, the payment
// and the receipt, is the shop's ordinary path, and the receipt names the date. The order handler reads the
// date and the Printify ids back from the variant's metadata.
//
// Nothing here is a database: a variant per add-to-cart is the record. A brake on how many one visitor can
// make keeps a bot from filling Whop with them.

const PER_VISITOR = 12;
const PER_HOUR_ALL = 400;
const HOUR = 60 * 60 * 1000;
const visits = new Map<string, number[]>();
let everyone: number[] = [];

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

export type PersonalisedPlan =
	| { ok: true; planId: string; title: string; lineTitle: string }
	| { ok: false; reason: "date" | "product" | "busy" | "unavailable" };

export async function personalisedPlan(templateId: unknown, date: unknown, message: unknown = null, now = Date.now()): Promise<PersonalisedPlan> {
	const birthday = parseBirthday(date);
	if (!birthday || typeof templateId !== "string" || !/^plan_[A-Za-z0-9]{6,40}$/.test(templateId)) return { ok: false, reason: "date" };
	const iso = date as string;
	if (!underLimit(getRequestHeader("cf-connecting-ip") ?? "unknown", now)) return { ok: false, reason: "busy" };
	try {
		const client = whopClient({ timeoutInSeconds: 8, maxRetries: 1 });
		const template = await client.variants.retrieve({ id: templateId });
		const meta = (template.metadata ?? {}) as Record<string, unknown>;
		const engine = String(meta.engine_product_id ?? "");
		// Only a template made for this can be copied: not any variant of the shop.
		if (meta.personalise !== "birthday" || meta.birthday || !engine) return { ok: false, reason: "product" };
		// An optional line printed under the date, on the things that have room for one. It travels on the variant, which is
		// the record of the order, and is read back with the date when the order is made.
		const layout = String(meta.layout ?? "") as LayoutName;
		const note = layout in LAYOUTS && LAYOUTS[layout].message ? cleanMessage(message) : null;
		const attributes = Object.fromEntries(Object.entries(template.attributes ?? {}).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
		// What the cart shows says everything ("Navy / S, Mar 10, 1996"). Whop's own title is at most 30
		// characters: when that is too long the label is cut and the date written in numbers.
		const label = Object.values(attributes).join(" / ");
		const lineTitle = `${label}, ${shortDate(birthday)}`;
		const numeric = `${birthday.month}/${birthday.day}/${birthday.year}`;
		const title = lineTitle.length <= 30 ? lineTitle : `${label.slice(0, 28 - numeric.length)}, ${numeric}`;
		const made = await client.variants.create({
			account_id: storefrontAccountId(),
			product_id: engine,
			title,
			attributes: { ...attributes, date: iso },
			billing_type: "one_time",
			initial_price: template.initial_price,
			currency: "usd",
			sku: `${String(meta.slug ?? "birthday")}-${iso}${note ? "-msg" : ""}`,
			unlimited_stock: true,
			allow_multiple_quantity: true,
			visibility: "hidden",
			metadata: { ...meta, birthday: iso, ...(note ? { message: note } : {}), template_variant_id: templateId },
		} as never);
		return { ok: true, planId: made.id, title, lineTitle };
	} catch (failure) {
		console.error("Personalised variant not made", failure instanceof Error ? failure.message : failure);
		return { ok: false, reason: "unavailable" };
	}
}
