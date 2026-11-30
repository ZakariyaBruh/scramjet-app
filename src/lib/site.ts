// Facts the whole site repeats. One place, so a change reaches every page.
export const SITE = {
	name: "Moonday",
	origin: "https://moonday.whop.site",
	year: 2026,
	// What the shop sells, in the words every page uses for it.
	range: "posters, mugs, clothes, caps, totes, desk mats, candles, calendars, magnets, pins, puzzles and playing cards",
} as const;

// Codes the search engines' webmaster tools give to prove the site is yours (docs/GROWTH.md, step 1). Each shows
// as a meta tag on every page once it is filled in. Empty means no tag.
export const VERIFICATION = {
	google: "",
	bing: "",
} as const;

// The order products appear in on the home page. Slugs the list doesn't name
// follow, in the order Whop returns them.
export const PRODUCT_ORDER = [
	"moon-phases-poster",
	"apollo-11-moon-poster",
	"full-moons-2027-poster",
	"moon-phases-night-poster",
	"moon-calendar-desk-mat-2027",
	"moon-phases-desk-mat",
	"moon-phases-mug",
	"moon-phases-sweatshirt",
	"full-moon-sweatshirt",
	"triple-moon-tee",
	"full-moon-tee",
	"triple-moon-cap",
	"crescent-moon-tote",
	"moon-phases-tote",
	"birthday-moon-poster",
	"birthday-moon-mug",
	"birthday-moon-tote",
	"birthday-moon-tee",
	"birthday-moon-sweatshirt",
	"birthday-moon-cap",
	"birthday-moon-candle",
	"birthday-moon-desk-mat",
	"birthday-moon-puzzle",
	"birthday-moon-magnet",
	"birthday-moon-pin",
	"moon-phases-candle",
	"moon-calendar-2027",
	"lunar-month-puzzle",
	"moon-phases-playing-cards",
	"moon-phases-magnet",
	"crescent-moon-pin",
] as const;

// The six shown as small pictures on the first screen: one of each kind of thing.
export const HERO_PICKS = [
	"moon-phases-poster",
	"apollo-11-moon-poster",
	"moon-calendar-desk-mat-2027",
	"moon-phases-mug",
	"moon-phases-sweatshirt",
	"triple-moon-tee",
] as const;

export function sortProducts<T extends { slug: string }>(items: T[]): T[] {
	const rank = (slug: string) => {
		const at = (PRODUCT_ORDER as readonly string[]).indexOf(slug);
		return at === -1 ? PRODUCT_ORDER.length : at;
	};
	return [...items].sort((a, b) => rank(a.slug) - rank(b.slug));
}
