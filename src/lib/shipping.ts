// Shipping outside the US. Prices include shipping to the US (it is inside every price tag), so a buyer
// elsewhere pays only the EXTRA: what Printify charges to send the cart to their country, less what it charges to
// send it to the US. Profit then comes out the same as on a US order. The extra is rounded up to whole dollars and
// padded a little (a promo code can take a tenth off the line, and Whop's fee takes a share), and goes into the quote
// as a line of its own, from a ladder of one Whop variant per dollar (scripts/shipping_setup.py).
//
// Pure: the lookups are handed in, so the same code runs in the server and in scripts/shipping.mjs.

/** Where the shop ships to, by Printify's country codes: the US, Canada, the UK, Australia and the EU. */
export const SHIP_TO = [
	"US", "CA", "GB", "AU",
	"AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
] as const;

export const MOST_DOLLARS = 100;
const PADDING = 1.15;

export type Profile = {
	countries: string[];
	variant_ids: number[];
	first_item: { cost: number };
	additional_items: { cost: number };
};

export type Unit = { blueprint: number; provider: number; variant: number; quantity: number; name: string };

export type Deps = {
	/** Printify's shipping profiles for a blueprint and print provider, or null when they can't be read. */
	profiles(blueprint: number, provider: number): Promise<Profile[] | null>;
};

/** The first-item and additional-item prices (cents) for one variant going to one country, or null if it can't go. */
export function rateFor(profiles: Profile[], country: string, variant: number): { first: number; more: number } | null {
	const has = (profile: Profile) => profile.variant_ids.includes(variant);
	const found = profiles.find((profile) => profile.countries.includes(country) && has(profile)) ?? profiles.find((profile) => profile.countries.includes("REST_OF_THE_WORLD") && has(profile));
	return found ? { first: found.first_item.cost, more: found.additional_items.cost } : null;
}

/** What Printify charges to send these units to a country (cents), or the unit that can't go there. */
export async function shippingCost(units: Unit[], country: string, deps: Deps): Promise<{ ok: true; cents: number } | { ok: false; name: string }> {
	// One shipment per print provider: its dearest first item, then the additional-item price for every other unit.
	const groups = new Map<string, { first: number; more: number }[]>();
	for (const unit of units) {
		const profiles = await deps.profiles(unit.blueprint, unit.provider);
		const rate = profiles ? rateFor(profiles, country, unit.variant) : null;
		if (!rate) return { ok: false, name: unit.name };
		const key = `${unit.blueprint}/${unit.provider}`;
		const list = groups.get(key) ?? [];
		for (let each = 0; each < unit.quantity; each += 1) list.push(rate);
		groups.set(key, list);
	}
	let cents = 0;
	for (const list of groups.values()) {
		const dearest = Math.max(...list.map((rate) => rate.first));
		cents += dearest + (list.length - 1) * Math.max(...list.map((rate) => rate.more));
	}
	return { ok: true, cents };
}

export type Extra = { ok: true; dollars: number } | { ok: false; reason: "item" | "too-much"; name?: string };

/** The extra whole dollars to charge for sending these units to `country` (0 for the US). */
export async function extraShipping(units: Unit[], country: string, deps: Deps): Promise<Extra> {
	if (country === "US") return { ok: true, dollars: 0 };
	const there = await shippingCost(units, country, deps);
	if (!there.ok) return { ok: false, reason: "item", name: there.name };
	const here = await shippingCost(units, "US", deps);
	const base = here.ok ? here.cents : 0;
	const dollars = Math.ceil((Math.max(0, there.cents - base) * PADDING) / 100);
	if (dollars > MOST_DOLLARS) return { ok: false, reason: "too-much" };
	return { ok: true, dollars };
}
