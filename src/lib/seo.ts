// What search engines and the apps people share links in read from a page: its title, description, canonical
// address, preview picture and structured data. Every route builds its head with `pageHead`, so a page can't
// forget one of them and the tags always agree with each other.
import { SITE } from "./site";

export type ShareImage = { url: string; width?: number; height?: number; alt?: string };

/** The picture shown when a page with no picture of its own is shared: public/og.png, 1200 by 630. */
export const SHARE_IMAGE: ShareImage = {
	url: `${SITE.origin}/og.png`,
	width: 1200,
	height: 630,
	alt: "The word moonday beside a waxing moon on deep blue.",
};

/**
 * The home page's own title. Whop hosting writes the app's name over the title of "/", so this is also the app's
 * name (see docs/GROWTH.md), and Whop allows 30 characters at most for it.
 */
export const HOME_TITLE = "Moonday: birthday moon gifts";
/** What a link to the front page says when it is shared: the same, with room to say what is sold. */
export const HOME_SHARE_TITLE = "Moonday: custom birthday moon phase posters, mugs and gifts";
export const HOME_DESCRIPTION =
	"See the moon as it looked on your birthday or any date, then keep it on a poster, mug, tee, candle and more. Made to order, US shipping included.";

type Meta = Record<string, string>;

export type JsonLd = Record<string, unknown>;

export type PageHeadInput = {
	/** The page's own title. " | Moonday" is added unless `bare` is set. */
	title: string;
	/** The title exactly as given (the home page's). */
	bare?: boolean;
	/** What a shared link says when it should differ from the title. */
	shareTitle?: string;
	/** About 150 characters: what the page is and why to open it. */
	description: string;
	/** The page's address without the origin or a query: "/products/moon-phases-mug". */
	path: string;
	image?: ShareImage;
	type?: "website" | "product" | "article";
	/** Square product pictures show whole on "summary"; "summary_large_image" crops to a wide strip. */
	card?: "summary" | "summary_large_image";
	/** Checkout and order pages: kept out of search and not followed. */
	noindex?: boolean;
	/** More meta tags, such as a product's price. */
	extra?: Meta[];
	/** Structured data. One or more nodes: they are written as a single graph. */
	jsonLd?: JsonLd[];
};

export const urlOf = (path: string): string => `${SITE.origin}${path === "/" ? "/" : path}`;

export function pageHead(input: PageHeadInput) {
	const url = urlOf(input.path);
	const image = input.image ?? SHARE_IMAGE;
	const title = input.bare ? input.title : `${input.title} | ${SITE.name}`;
	const meta: Meta[] = [
		{ title },
		{ name: "description", content: input.description },
		...(input.noindex ? [{ name: "robots", content: "noindex, nofollow" }] : []),
		{ property: "og:type", content: input.type ?? "website" },
		{ property: "og:url", content: url },
		{ property: "og:title", content: input.shareTitle ?? input.title },
		{ property: "og:description", content: input.description },
		{ property: "og:image", content: image.url },
		...(image.width ? [{ property: "og:image:width", content: String(image.width) }] : []),
		...(image.height ? [{ property: "og:image:height", content: String(image.height) }] : []),
		...(image.alt ? [{ property: "og:image:alt", content: image.alt }] : []),
		{ name: "twitter:card", content: input.card ?? "summary_large_image" },
		{ name: "twitter:title", content: input.shareTitle ?? input.title },
		{ name: "twitter:description", content: input.description },
		{ name: "twitter:image", content: image.url },
		...(image.alt ? [{ name: "twitter:image:alt", content: image.alt }] : []),
		...(input.extra ?? []),
	];
	// TanStack Router writes a meta entry with this key as a <script type="application/ld+json">, escaping
	// "<", ">" and "&" so the data can't close the tag.
	if (input.jsonLd && input.jsonLd.length > 0) {
		meta.push({ "script:ld+json": { "@context": "https://schema.org", "@graph": input.jsonLd } } as unknown as Meta);
	}
	return {
		meta,
		links: input.noindex ? [] : [{ rel: "canonical", href: url }],
	};
}

// ----- structured data -----

export const ORGANIZATION_ID = `${SITE.origin}/#organization`;
export const WEBSITE_ID = `${SITE.origin}/#website`;

export function organizationNode(): JsonLd {
	return {
		"@type": "Organization",
		"@id": ORGANIZATION_ID,
		name: SITE.name,
		url: `${SITE.origin}/`,
		logo: `${SITE.origin}/favicon-512.png`,
		description: HOME_DESCRIPTION,
		sameAs: ["https://www.instagram.com/the.moonday.shop/"],
		contactPoint: { "@type": "ContactPoint", contactType: "customer support", url: urlOf("/contact"), availableLanguage: "English" },
	};
}

export function websiteNode(): JsonLd {
	return { "@type": "WebSite", "@id": WEBSITE_ID, url: `${SITE.origin}/`, name: SITE.name, inLanguage: "en-US", publisher: { "@id": ORGANIZATION_ID } };
}

export type Crumb = { name: string; path: string };

/** Home, then each step down to the page. */
export function breadcrumbNode(trail: Crumb[]): JsonLd {
	const all: Crumb[] = [{ name: SITE.name, path: "/" }, ...trail];
	return {
		"@type": "BreadcrumbList",
		itemListElement: all.map((crumb, index) => ({
			"@type": "ListItem",
			position: index + 1,
			name: crumb.name,
			item: urlOf(crumb.path),
		})),
	};
}

export function faqNode(questions: { title: string; content: string }[]): JsonLd {
	return {
		"@type": "FAQPage",
		mainEntity: questions.map((question) => ({
			"@type": "Question",
			name: question.title,
			acceptedAnswer: { "@type": "Answer", text: question.content },
		})),
	};
}

/** The listing of a collection: each product's name and address, in the order the page shows them. */
export function collectionNode(name: string, path: string, items: { title: string; slug: string }[]): JsonLd[] {
	return [
		{ "@type": "CollectionPage", "@id": `${urlOf(path)}#page`, url: urlOf(path), name, isPartOf: { "@id": WEBSITE_ID } },
		{
			"@type": "ItemList",
			itemListElement: items.map((item, index) => ({
				"@type": "ListItem",
				position: index + 1,
				name: item.title,
				url: urlOf(`/products/${item.slug}`),
			})),
		},
	];
}

type PricedPlan = { available: boolean; price: { units: number; money: { currency: string; decimals: number } } | null };

/** The lowest and highest price a product is sold at, as decimals, in its own currency; null when none is for sale. */
export function priceRange(plans: PricedPlan[]): { low: number; high: number; currency: string; count: number } | null {
	const sold = plans.filter((plan) => plan.available && plan.price);
	if (sold.length === 0) return null;
	const currency = sold[0]!.price!.money.currency.toUpperCase();
	const prices = sold.filter((plan) => plan.price!.money.currency.toUpperCase() === currency).map((plan) => plan.price!.units / 10 ** plan.price!.money.decimals);
	return { low: Math.min(...prices), high: Math.max(...prices), currency, count: prices.length };
}

// Shipping to the US is in every price, and a made-to-order item leaves in one to three business days
// (docs and the shipping policy say the same).
function shippingDetails(currency: string): JsonLd {
	return {
		"@type": "OfferShippingDetails",
		shippingRate: { "@type": "MonetaryAmount", value: 0, currency },
		shippingDestination: { "@type": "DefinedRegion", addressCountry: "US" },
		deliveryTime: {
			"@type": "ShippingDeliveryTime",
			handlingTime: { "@type": "QuantitativeValue", minValue: 1, maxValue: 3, unitCode: "DAY" },
		},
	};
}

export function productNode(input: {
	slug: string;
	title: string;
	description: string;
	images: string[];
	plans: PricedPlan[];
}): JsonLd {
	const url = urlOf(`/products/${input.slug}`);
	const range = priceRange(input.plans);
	const base: JsonLd = {
		"@type": "Product",
		"@id": `${url}#product`,
		name: input.title,
		description: input.description,
		url,
		brand: { "@type": "Brand", name: SITE.name },
		...(input.images.length > 0 ? { image: input.images.slice(0, 6) } : {}),
	};
	if (!range) return base;
	const common = {
		url,
		priceCurrency: range.currency,
		availability: "https://schema.org/InStock",
		itemCondition: "https://schema.org/NewCondition",
		// Spelled out: a page's data stands alone, and the full organization is written only on the front page.
		seller: { "@type": "Organization", name: SITE.name, url: `${SITE.origin}/` },
		shippingDetails: shippingDetails(range.currency),
	};
	return {
		...base,
		offers:
			range.low === range.high
				? { "@type": "Offer", price: range.low.toFixed(2), ...common }
				: { "@type": "AggregateOffer", lowPrice: range.low.toFixed(2), highPrice: range.high.toFixed(2), offerCount: range.count, ...common },
	};
}

/** The meta tags Facebook and Pinterest read to show a price on a shared product. */
export function productMeta(range: { low: number; currency: string } | null): Meta[] {
	if (!range) return [];
	return [
		{ property: "product:price:amount", content: range.low.toFixed(2) },
		{ property: "product:price:currency", content: range.currency },
		{ property: "og:price:amount", content: range.low.toFixed(2) },
		{ property: "og:price:currency", content: range.currency },
		{ property: "product:availability", content: "in stock" },
	];
}

/** A sentence for a meta description: the text cut at a word end, no longer than `max`. */
export function clip(text: string, max = 155): string {
	const flat = text.replace(/\s+/g, " ").trim();
	if (flat.length <= max) return flat;
	const cut = flat.slice(0, max - 1);
	const space = cut.lastIndexOf(" ");
	return `${cut.slice(0, space > 60 ? space : cut.length).replace(/[,;:.\s]+$/, "")}…`;
}
