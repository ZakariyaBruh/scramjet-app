import { PRINTIFY_ROUTES } from "./lib/printify-routes";
import { type Deps, extraShipping, type Profile, SHIP_TO, type Unit } from "./lib/shipping";
import { SHIPPING_LADDER } from "./lib/shipping-ladder";
import { whopClient } from "./whop.server";

// What the checkout adds to a quote for an address outside the US (src/lib/shipping.ts says how much). Lookups are
// kept for a while: a variant's Printify ids and a blueprint's shipping rates do not change by the minute.

const HOUR = 60 * 60 * 1000;
const variants = new Map<string, { at: number; unit: Omit<Unit, "quantity"> | "shipping" | null }>();
const rates = new Map<string, { at: number; profiles: Profile[] }>();

async function printifyProfiles(blueprint: number, provider: number): Promise<Profile[] | null> {
	const key = `${blueprint}/${provider}`;
	const kept = rates.get(key);
	if (kept && Date.now() - kept.at < 6 * HOUR) return kept.profiles;
	const token = process.env.PRINTIFY_TOKEN;
	if (!token) return null;
	const response = await fetch(`https://api.printify.com/v1/catalog/blueprints/${blueprint}/print_providers/${provider}/shipping.json`, {
		headers: { Authorization: `Bearer ${token}`, "User-Agent": "moonday-shipping" },
		signal: AbortSignal.timeout(10_000),
	}).catch(() => null);
	if (!response?.ok) return kept?.profiles ?? null;
	const profiles = ((await response.json()) as { profiles?: Profile[] }).profiles ?? [];
	rates.set(key, { at: Date.now(), profiles });
	return profiles;
}

async function unitOf(planId: string): Promise<Omit<Unit, "quantity"> | "shipping" | null> {
	const kept = variants.get(planId);
	if (kept && Date.now() - kept.at < HOUR) return kept.unit;
	const variant = await whopClient({ timeoutInSeconds: 8, maxRetries: 1 }).variants.retrieve({ id: planId });
	const meta = (variant.metadata ?? {}) as Record<string, unknown>;
	let unit: Omit<Unit, "quantity"> | "shipping" | null = null;
	if (meta.kind === "shipping") unit = "shipping";
	else {
		const route = PRINTIFY_ROUTES[String(meta.printify_product_id ?? "")];
		const id = Number(meta.printify_variant_id);
		if (route && Number.isInteger(id)) unit = { blueprint: route[0], provider: route[1], variant: id, name: variant.title ?? planId };
	}
	variants.set(planId, { at: Date.now(), unit });
	return unit;
}

const deps: Deps = { profiles: printifyProfiles };

export type ShippingLine = { variant_id: string; quantity: 1 };
export type ShippingAnswer = { line: ShippingLine | null } | { refusal: string };

/**
 * The extra-shipping line to add to a quote of `items` for an address in `country`: none for the US, a line
 * from the ladder for the rest, or a plain-words refusal when something in the cart can't go there.
 */
export async function shippingLineFor(items: readonly { planId: string; quantity: number }[], rawCountry: string | undefined): Promise<ShippingAnswer> {
	const country = (rawCountry ?? "").trim().toUpperCase();
	if (country === "US" || !country) return { line: null };
	if (!(SHIP_TO as readonly string[]).includes(country)) return { refusal: "We don't ship to that country yet." };
	const units: Unit[] = [];
	for (const item of items) {
		const unit = await unitOf(item.planId);
		if (unit === "shipping") continue;
		if (!unit) return { refusal: "We can't work out shipping for something in your cart. Try again in a minute." };
		units.push({ ...unit, quantity: item.quantity });
	}
	const extra = await extraShipping(units, country, deps);
	if (!extra.ok) {
		return {
			refusal: extra.reason === "item" ? `${extra.name ?? "An item in your cart"} can't be shipped to that country. Remove it, or ship to the US.` : "That order is too large to ship in one go. Split it into two.",
		};
	}
	if (extra.dollars === 0) return { line: null };
	const id = SHIPPING_LADDER[extra.dollars];
	return id ? { line: { variant_id: id, quantity: 1 } } : { refusal: "We can't price shipping for that order right now." };
}
