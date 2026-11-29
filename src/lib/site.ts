// Facts the whole site repeats. One place, so a change reaches every page.
export const SITE = {
	name: "Moonday",
	origin: "https://moonday.whop.site",
	// A placeholder on .example. Replace it with the store's real support
	// address before launch: the footer, the contact page and the order-complete
	// page all read this one value.
	supportEmail: "hello@moonday.example",
	year: 2026,
	// What the shop sells, in the words every page uses for it.
	range: "posters, mugs, clothes, totes and desk mats",
} as const;

// The order products appear in on the home page. Slugs the list doesn't name
// follow, in the order Whop returns them.
export const PRODUCT_ORDER = [
	"moon-phases-poster",
	"moon-calendar-desk-mat-2027",
	"moon-phases-mug",
	"moon-phases-sweatshirt",
	"triple-moon-tee",
	"crescent-moon-tote",
] as const;

export function sortProducts<T extends { slug: string }>(items: T[]): T[] {
	const rank = (slug: string) => {
		const at = (PRODUCT_ORDER as readonly string[]).indexOf(slug);
		return at === -1 ? PRODUCT_ORDER.length : at;
	};
	return [...items].sort((a, b) => rank(a.slug) - rank(b.slug));
}
