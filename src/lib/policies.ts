import { SITE } from "./site";

export type PolicyPage = {
	slug: string;
	title: string;
	description: string;
	sections: { heading?: string; paragraphs: string[] }[];
};

// Plain-language policies written from how a made-to-order shop works.
// The owner confirms them before launch (see docs/LAUNCH.md).
export const POLICIES: PolicyPage[] = [
	{
		slug: "shipping-policy",
		title: "Shipping policy",
		description: "Where Moonday ships, how long it takes and what it costs.",
		sections: [
			{
				heading: "Where we ship",
				paragraphs: [
					"We ship to addresses in the United States only.",
					"Shipping is included in the price you see. There is no separate shipping fee at checkout.",
				],
			},
			{
				heading: "How long it takes",
				paragraphs: [
					"Every item is made after you order it. Production usually takes one to three business days. Delivery time comes on top of that and depends on the carrier and your address.",
					"An order with more than one item can ship in more than one parcel, because different items are made in different places.",
				],
			},
			{
				heading: "Tracking",
				paragraphs: [
					"We email tracking details once an order ships. If nothing has arrived after ten business days, email us with your order number.",
				],
			},
		],
	},
	{
		slug: "refund-policy",
		title: "Refund policy",
		description: "When Moonday replaces or refunds an order.",
		sections: [
			{
				heading: "Returns and exchanges",
				paragraphs: [
					"Every item is made to order, so we can't accept returns or exchanges for a wrong size, a change of mind, or a color that looks different on your screen. The size guide on each apparel page helps you choose.",
				],
			},
			{
				heading: "Damaged or faulty items",
				paragraphs: [
					"If an item arrives damaged or faulty, email us within 30 days of delivery with your order number and a photo. We'll send a replacement or refund you, whichever you prefer.",
					"Refunds go back to the payment method you used.",
				],
			},
			{
				heading: "Canceling an order",
				paragraphs: [
					"Email us as soon as you can. We can cancel an order only before it goes into production, which is usually within a day.",
				],
			},
		],
	},
	{
		slug: "privacy-policy",
		title: "Privacy policy",
		description: "What this site stores and who handles your payment details.",
		sections: [
			{
				heading: "On this site",
				paragraphs: [
					"This site has no accounts, and it adds no analytics or advertising trackers of its own. It keeps your cart in your browser so it is still there when you come back.",
					"If you ask for a referral link, your email is turned into a code on our server so the same email gets the same link next time. We don't keep a list of emails.",
				],
			},
			{
				heading: "At checkout",
				paragraphs: [
					"Whop processes payments for this store. The name, email, address and payment details you enter at checkout go to Whop and are handled under Whop's own privacy policy.",
					"We use your name and address to make and ship your order, and your email to send a receipt and tracking details. Our production and shipping partners receive your name and shipping address so they can make and post your order.",
				],
			},
			{
				heading: "Questions",
				paragraphs: [
					`To ask what we hold about you, or to have it deleted, email ${SITE.supportEmail}.`,
				],
			},
		],
	},
	{
		slug: "terms-of-service",
		title: "Terms of service",
		description: "The terms that apply when you order from Moonday.",
		sections: [
			{
				paragraphs: [
					"By placing an order you agree to these terms and to the shipping and refund policies.",
					"Prices are in US dollars and include shipping to the United States. Tax is added at checkout where it applies.",
					"Photos on this site are product previews. Colors and placement vary slightly between screens and between production runs.",
					"The designs and the Moonday name belong to the store. You may not copy or resell them.",
					"Referral discounts: a friend's code is for a new customer's first order, and the discount code a referrer earns is for their own orders. One code applies to each order. We may change or end the program for new codes at any time.",
					"Payments are processed by Whop under Whop's terms. We may cancel and refund an order we can't fulfil.",
				],
			},
		],
	},
	{
		slug: "contact-information",
		title: "Contact",
		description: "How to reach Moonday.",
		sections: [
			{
				paragraphs: [
					`Email ${SITE.supportEmail} with your order number and a short description of the problem.`,
					"We ship to the United States only.",
				],
			},
		],
	},
];

export function policyBySlug(slug: string): PolicyPage | undefined {
	return POLICIES.find((policy) => policy.slug === slug);
}
