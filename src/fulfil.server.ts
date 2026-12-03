import { unwrapWebhook } from "@whop/sdk/helpers";
import { birthdayArt, cleanMessage, LAYOUTS, type LayoutName, parseBirthday } from "./lib/birthday-art.ts";
import { artName } from "./art.server";
import { SHIP_TO } from "./lib/shipping";
import { SITE } from "./lib/site";
import { storefrontAccountId, whopClient } from "./whop.server";

// Automatic orders. When a payment succeeds on Whop, Whop posts `payment.succeeded` to
// /api/whop-webhook. This reads the payment from Whop (never trusting the posted body), checks it, creates
// the order on Printify with the buyer's address and sends it to production, and tells the shop's team in
// Whop either way. A payment that fails a check is NOT ordered: the team is told why instead.
//
// Secrets (app secrets): WHOP_WEBHOOK_KEY (the webhook's signing secret), PRINTIFY_TOKEN, PRINTIFY_SHOP_ID.
// Each Whop variant carries `printify_product_id` and `printify_variant_id` in its metadata, so what to
// order is looked up, not guessed. Printify's `external_id` is the Whop payment id: asking twice finds the
// first order, so a repeated webhook can't order twice.
//
// FULFIL_MODE decides what happens after the order is created on Printify. Unset or "draft": it is saved
// there but NOT sent to production, so nothing is charged, and the team is told to send it when they can pay.
// "send": it is sent to production at once, which charges the Printify account.
//
// FULFIL_TEST_MODE (never set in production) reads the payment from the posted event instead of Whop and
// creates the Printify order WITHOUT sending it to production, so the automated test costs nothing.

const PRINTIFY = "https://api.printify.com";
const MAX_QUANTITY = 10;

export type Outcome =
	| { status: "ordered"; printifyOrderId: string }
	| { status: "drafted"; printifyOrderId: string }
	| { status: "ignored"; reason: string }
	| { status: "refused"; reason: string } // a permanent problem: told to the team, not retried
	| { status: "retry"; reason: string }; // a passing problem: Whop should send it again

type Address = {
	name?: string | null;
	line1?: string | null;
	line2?: string | null;
	city?: string | null;
	state?: string | null;
	postal_code?: string | null;
	country?: string | null;
};
type Line = { variant_id?: string | null; quantity?: number | null; product_title?: string | null; variant_title?: string | null };
export type PaymentLike = {
	id: string;
	status?: string | null;
	customer_email?: string | null;
	customer_phone?: string | null;
	shipping_address?: Address | null;
	line_items?: Line[] | null;
	variant_id?: string | null;
	refunded_at?: string | null;
	subtotal?: unknown;
};

async function printify(method: string, path: string, body?: unknown): Promise<{ ok: boolean; status: number; json: any }> {
	const token = process.env.PRINTIFY_TOKEN;
	if (!token) throw new Error("PRINTIFY_TOKEN is not set");
	const response = await fetch(PRINTIFY + path, {
		method,
		headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "User-Agent": "moonday-fulfilment" },
		body: body === undefined ? undefined : JSON.stringify(body),
		signal: AbortSignal.timeout(15_000),
	});
	const text = await response.text();
	let json: any = {};
	try {
		json = text ? JSON.parse(text) : {};
	} catch {
		json = { raw: text.slice(0, 300) };
	}
	return { ok: response.ok, status: response.status, json };
}

async function notify(title: string, subtitle: string, content: string) {
	if (process.env.FULFIL_TEST_MODE) {
		console.log("Notification (test mode, not sent):", title, subtitle, content);
		return;
	}
	try {
		await whopClient({ timeoutInSeconds: 8, maxRetries: 1 }).notifications.create({
			account_id: storefrontAccountId(),
			title: title.slice(0, 120),
			subtitle: subtitle.slice(0, 160),
			content: content.slice(0, 1800),
		});
	} catch (failure) {
		console.error("Order notification not delivered", failure instanceof Error ? failure.message : failure);
	}
}

const splitName = (full: string): { first_name: string; last_name: string } => {
	const parts = full.trim().split(/\s+/);
	return { first_name: parts[0] ?? "", last_name: parts.slice(1).join(" ") || "-" };
};

// The Printify ids kept on a Whop variant, and the price the shop asked for it (dollars).
type Personal = { birthday: string; layout: LayoutName; blueprint: number; provider: number; message: string | null };
type Ids = { product: string; variant: number; price: number; personal: Personal | null; shipping?: true };

async function printifyIdsOf(variantId: string): Promise<Ids | null> {
	let variant;
	try {
		variant = await whopClient({ timeoutInSeconds: 8, maxRetries: 2 }).variants.retrieve({ id: variantId });
	} catch (failure) {
		// A variant Whop doesn't know won't turn up on a retry: that is for a person to look at.
		if (failure instanceof Error && failure.name === "NotFoundError") return null;
		throw failure;
	}
	const meta = (variant.metadata ?? {}) as Record<string, unknown>;
	// The extra shipping the checkout adds for an address outside the US (src/shipping.server.ts) is paid for, not made.
	if (meta.kind === "shipping") return { product: "", variant: 0, price: 0, personal: null, shipping: true };
	const product = String(meta.printify_product_id ?? "");
	const id = Number(meta.printify_variant_id);
	if (!product || !Number.isInteger(id)) return null;
	// A birthday variant (made for one date by src/personalise.server.ts) carries the date, the layout of its
	// artwork and what Printify needs to make a one-off product from it.
	let personal: Personal | null = null;
	if (meta.personalise === "birthday") {
		const layout = String(meta.layout ?? "") as LayoutName;
		const blueprint = Number(meta.printify_blueprint_id);
		const provider = Number(meta.printify_provider_id);
		// A template (no date) can't be made: it is a variant someone bought around the page.
		if (!parseBirthday(meta.birthday) || !(layout in LAYOUTS) || !Number.isInteger(blueprint) || !Number.isInteger(provider)) return null;
		personal = { birthday: String(meta.birthday), layout, blueprint, provider, message: LAYOUTS[layout].message ? cleanMessage(meta.message) : null };
	}
	return { product, variant: id, price: Number(variant.initial_price), personal };
}

/** Everything that stops an order being placed, or null when the payment is fit to order. */
export function problemWith(payment: PaymentLike): string | null {
	if (payment.status !== "paid") return `the payment is "${payment.status}", not paid`;
	if (payment.refunded_at) return "the payment has been refunded";
	const to = payment.shipping_address;
	if (!to) return "there is no shipping address";
	if (!to.name?.trim() || !to.line1?.trim() || !to.city?.trim() || !to.state?.trim() || !to.postal_code?.trim()) {
		return "the shipping address is incomplete";
	}
	if (!(SHIP_TO as readonly string[]).includes((to.country ?? "").toUpperCase())) return `the shipping country is ${to.country ?? "missing"}, which the shop doesn't ship to`;
	return null;
}

// The size of the print area a product's artwork goes on (Printify's catalog): a canvas for the picture.
const areas = new Map<string, { width: number; height: number }>();
async function printArea(blueprint: number, provider: number, variant: number): Promise<{ width: number; height: number }> {
	const key = `${blueprint}/${provider}`;
	if (!areas.has(`${key}/${variant}`)) {
		const listed = await printify("GET", `/v1/catalog/blueprints/${blueprint}/print_providers/${provider}/variants.json`);
		if (!listed.ok) throw new Error(`Printify answered ${listed.status} for the print areas`);
		for (const entry of listed.json.variants ?? []) {
			const front = (entry.placeholders ?? []).find((place: any) => place.position === "front");
			if (front) areas.set(`${key}/${entry.id}`, { width: front.width, height: front.height });
		}
	}
	const found = areas.get(`${key}/${variant}`);
	if (!found) throw new Error(`No print area known for variant ${variant}`);
	return found;
}

// A birthday line the cheap way: no product is made. Printify is given the link of the artwork (src/art.server.ts
// draws it on request, on a canvas the size of the print area) and makes the item from that.
async function artLine(ids: Ids, quantity: number): Promise<Record<string, unknown>> {
	const { birthday, layout, blueprint, provider, message } = ids.personal!;
	const area = await printArea(blueprint, provider, ids.variant);
	const url = `${process.env.ART_ORIGIN ?? SITE.origin}/api/art/${await artName(layout, birthday, area.width, area.height, message)}`;
	return { print_provider_id: provider, blueprint_id: blueprint, variant_id: ids.variant, print_areas: { front: url }, quantity };
}

// Unsent orders: Printify prices a new one for a few seconds first ("cost-calculation"), and only then will it send it.
const UNSENT = ["cost-calculation", "pending", "on-hold"];
async function waitUntilReady(shop: string, orderId: string): Promise<boolean> {
	for (let look = 0; look < 12; look += 1) {
		const order = await printify("GET", `/v1/shops/${shop}/orders/${orderId}.json`);
		if (order.ok && (order.json.status === "pending" || order.json.status === "on-hold")) return true;
		await new Promise((done) => setTimeout(done, 2000));
	}
	return false;
}

const toBase64 = (text: string) => {
	let binary = "";
	for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
	return btoa(binary);
};

// One line of the Printify order. An ordinary item is the product already in the shop. A birthday item has
// no product yet: its artwork is drawn for the date, uploaded (Printify turns the SVG into a picture), and a
// one-off product is made from it, which the order then names. The one-off product stays in the shop as the
// record of what was made.
async function orderLine(shop: string, paymentId: string, ids: Ids, quantity: number, index: number): Promise<{ product_id: string; variant_id: number; quantity: number }> {
	if (!ids.personal) return { product_id: ids.product, variant_id: ids.variant, quantity };
	const { birthday, layout, blueprint, provider, message } = ids.personal;
	const art = birthdayArt(layout, birthday, message);
	if (!art) throw new Error(`No artwork for ${layout} on ${birthday}`);
	const upload = await printify("POST", "/v1/uploads/images.json", { file_name: `birthday-${paymentId}-${index}.svg`, contents: toBase64(art.svg) });
	if (!upload.ok) throw new Error(`Printify refused the artwork (${upload.status}: ${JSON.stringify(upload.json).slice(0, 200)})`);
	const made = await printify("POST", `/v1/shops/${shop}/products.json`, {
		title: `Birthday moon ${birthday} (${paymentId})`.slice(0, 100),
		description: `One-off order ${paymentId}: the moon on ${birthday}.`,
		blueprint_id: blueprint,
		print_provider_id: provider,
		variants: [{ id: ids.variant, price: Math.round(ids.price * 100), is_enabled: true }],
		print_areas: [
			{
				variant_ids: [ids.variant],
				placeholders: [{ position: "front", images: LAYOUTS[layout].placements.map((at) => ({ id: upload.json.id, x: at.x, y: at.y, scale: at.scale, angle: 0 })) }],
			},
		],
	});
	if (!made.ok) throw new Error(`Printify refused the one-off product (${made.status}: ${JSON.stringify(made.json).slice(0, 300)})`);
	return { product_id: made.json.id, variant_id: ids.variant, quantity };
}

export async function fulfil(payment: PaymentLike): Promise<Outcome> {
	const test = Boolean(process.env.FULFIL_TEST_MODE);
	const shop = process.env.PRINTIFY_SHOP_ID;
	if (!shop) throw new Error("PRINTIFY_SHOP_ID is not set");
	const who = payment.customer_email ?? "unknown buyer";
	const refuse = async (reason: string): Promise<Outcome> => {
		await notify("Order needs attention", `${who} · ${payment.id}`, `Not ordered from Printify: ${reason}. Place it by hand if it is a real order.`);
		return { status: "refused", reason };
	};

	const problem = problemWith(payment);
	if (problem) return refuse(problem);

	// What was bought: the payment's lines, or its one variant.
	const lines = (payment.line_items?.length ? payment.line_items : [{ variant_id: payment.variant_id, quantity: 1 }]).filter((l) => l.variant_id);
	if (lines.length === 0) return refuse("the payment has no items");

	const items: { ids: Ids; quantity: number }[] = [];
	let shippingPaid = false;
	let expected = 0;
	const names: string[] = [];
	for (const line of lines) {
		const quantity = Number(line.quantity ?? 1);
		if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) return refuse(`an item has the quantity ${line.quantity}`);
		const ids = await printifyIdsOf(String(line.variant_id));
		if (!ids) return refuse(`${line.product_title ?? line.variant_id} has no Printify ids on its Whop variant`);
		if (ids.shipping) {
			shippingPaid = true;
			continue;
		}
		items.push({ ids, quantity });
		expected += ids.price * quantity;
		names.push(`${quantity} x ${line.product_title ?? ""} ${line.variant_title ?? ""}`.trim());
	}

	// Prices have the US shipping inside them. An address elsewhere must have come with the extra shipping, or this
	// order would sell at a loss: it is not made, and the team is told.
	if ((payment.shipping_address?.country ?? "").toUpperCase() !== "US" && !shippingPaid) {
		return refuse(`the address is in ${payment.shipping_address?.country} but no extra shipping was paid`);
	}
	if (items.length === 0) return refuse("the payment has nothing to make");

	// The subtotal is what was charged for the goods, after any promo code (at most 10% off). Far under the
	// list price means something is wrong (a wrong variant, a 100% code): look before paying for the item.
	const paid = Number((payment.subtotal as { value?: unknown } | null)?.value ?? NaN);
	if (!test && Number.isFinite(paid) && paid < expected * 0.8) {
		return refuse(`the payment is $${paid.toFixed(2)} for goods listed at $${expected.toFixed(2)}`);
	}

	// Already ordered? (Whop repeats a webhook it didn't hear back on.)
	const known = await printify("GET", `/v1/shops/${shop}/orders.json?limit=50`);
	if (!known.ok) return { status: "retry", reason: `Printify answered ${known.status} when listing orders` };
	// Printify keeps our external_id under metadata.shop_order_id.
	const existing = (known.json.data ?? []).find((o: any) => (o.metadata?.shop_order_id ?? o.external_id) === payment.id);
	let orderId: string;
	if (existing) {
		orderId = existing.id;
		if (!UNSENT.includes(existing.status)) return { status: "ignored", reason: `already on Printify (${existing.status})` };
	} else {
		const to = payment.shipping_address!;
		const address = {
			...splitName(to.name!),
			email: payment.customer_email ?? undefined,
			phone: payment.customer_phone ?? undefined,
			country: (to.country ?? "US").toUpperCase(),
			region: to.state,
			address1: to.line1,
			address2: to.line2 ?? undefined,
			city: to.city,
			zip: to.postal_code,
		};
		const place = (lineItems: unknown[]) =>
			printify("POST", `/v1/shops/${shop}/orders.json`, {
				external_id: payment.id,
				label: `${test ? "TEST " : ""}Moonday ${payment.id}`,
				line_items: lineItems,
				shipping_method: 1,
				send_shipping_notification: true,
				address_to: address,
			});
		const personal = items.some((item) => item.ids.personal);
		let created: Awaited<ReturnType<typeof printify>>;
		try {
			// A birthday item is a link to its artwork. Should Printify refuse that, the old way (a one-off product
			// made from the artwork) is tried before giving up.
			const cheap = await Promise.all(items.map((item) => (item.ids.personal ? artLine(item.ids, item.quantity) : Promise.resolve({ product_id: item.ids.product, variant_id: item.ids.variant, quantity: item.quantity }))));
			created = await place(cheap);
			// Printify fetches the link as it takes the order. A link that fails once (the site waking up) is asked
			// for again before the one-off product is made.
			if (!created.ok && personal && created.status >= 400 && created.status < 500 && created.status !== 429) {
				await new Promise((done) => setTimeout(done, 3000));
				created = await place(cheap);
			}
			if (!created.ok && personal && created.status >= 400 && created.status < 500 && created.status !== 429) {
				console.error("Printify refused the artwork link; making one-off products instead", created.status, JSON.stringify(created.json).slice(0, 200));
				const old = await Promise.all(items.map((item, index) => orderLine(shop, payment.id, item.ids, item.quantity, index)));
				created = await place(old);
			}
		} catch (failure) {
			const reason = failure instanceof Error ? failure.message : String(failure);
			// Printify saying no, or no artwork, won't change on a retry; anything else (a timeout) might.
			return /refused|No artwork|No print area/.test(reason) ? refuse(reason) : { status: "retry", reason };
		}
		if (!created.ok) {
			if (created.status >= 500 || created.status === 429) return { status: "retry", reason: `Printify answered ${created.status}` };
			return refuse(`Printify refused the order (${created.status}: ${JSON.stringify(created.json).slice(0, 300)})`);
		}
		orderId = created.json.id;
	}

	if (test) return { status: "ordered", printifyOrderId: `${orderId} (test: not sent to production)` };

	if (process.env.FULFIL_MODE !== "send") {
		await notify(
			"New order to send on Printify",
			`${who} · ${payment.id}`,
			`${names.join("; ")}\nShips to ${payment.shipping_address?.city}, ${payment.shipping_address?.state}.\nPrintify order ${orderId} is saved but NOT sent, so nothing has been charged. Open it in Printify and send it to production once you have been paid and can cover it.`,
		);
		return { status: "drafted", printifyOrderId: orderId };
	}

	if (!(await waitUntilReady(shop, orderId))) return { status: "retry", reason: `Printify is still pricing order ${orderId}` };
	const sent = await printify("POST", `/v1/shops/${shop}/orders/${orderId}/send_to_production.json`);
	if (!sent.ok) {
		if (sent.status >= 500 || sent.status === 429) return { status: "retry", reason: `Printify answered ${sent.status} when sending to production` };
		return refuse(`the order ${orderId} is on Printify but could not be sent to production (${sent.status}: ${JSON.stringify(sent.json).slice(0, 300)})`);
	}
	await notify("Order sent to Printify", `${who} · ${payment.id}`, `${names.join("; ")}\nShips to ${payment.shipping_address?.city}, ${payment.shipping_address?.state}.\nPrintify order ${orderId}.`);
	return { status: "ordered", printifyOrderId: orderId };
}

export async function handleWebhook(rawBody: string, headers: Record<string, string>): Promise<{ code: number; text: string }> {
	let event: any;
	try {
		event = unwrapWebhook(rawBody, { headers, key: process.env.WHOP_WEBHOOK_KEY });
	} catch {
		return { code: 401, text: "bad signature" };
	}
	const type = String(event?.type ?? event?.action ?? "");
	if (type !== "payment.succeeded") return { code: 200, text: `ignored ${type}` };
	const posted = event?.data as PaymentLike | undefined;
	if (!posted?.id) return { code: 200, text: "no payment" };

	try {
		let payment: PaymentLike;
		if (process.env.FULFIL_TEST_MODE) {
			payment = posted;
		} else {
			try {
				payment = (await whopClient({ timeoutInSeconds: 8, maxRetries: 2 }).payments.retrieve({ id: posted.id })) as unknown as PaymentLike;
			} catch (failure) {
				if (failure instanceof Error && failure.name === "NotFoundError") {
					// Whop doesn't know the payment (a test event, or a deleted one): nothing to order. Say so once.
					await notify("Order webhook for an unknown payment", posted.id, "Whop sent a payment.succeeded event for a payment it can't find, so nothing was ordered. Ignore it if it was a test.");
					return { code: 200, text: "payment not found" };
				}
				throw failure;
			}
		}
		const outcome = await fulfil(payment);
		console.log("Fulfilment", posted.id, outcome.status, "reason" in outcome ? outcome.reason : "printifyOrderId" in outcome ? outcome.printifyOrderId : "");
		if (outcome.status === "retry") return { code: 503, text: outcome.reason };
		return { code: 200, text: outcome.status };
	} catch (failure) {
		console.error("Fulfilment failed", posted.id, failure instanceof Error ? failure.message : failure);
		return { code: 503, text: "try again" };
	}
}
