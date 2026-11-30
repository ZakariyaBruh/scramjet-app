
export type PolicyPage = {
	slug: string;
	title: string;
	description: string;
	sections: { heading?: string; paragraphs: string[] }[];
	/** A button after the text, for pages that end with "get in touch". */
	action?: { label: string; to: "/contact" };
};

// Plain-language policies written from how a made-to-order shop works.
// The owner confirms them before launch (see docs/LAUNCH.md).
export const POLICIES: PolicyPage[] = [
	{
		slug: "shipping-policy",
		title: "Shipping policy",
		description: "Where Moonday ships, how long it takes and what it costs, in the United States and in other countries.",
		sections: [
			{
				heading: "Where we ship",
				paragraphs: [
					"We ship to addresses in the United States, Canada, the United Kingdom, Australia and the countries of the European Union.",
					"In the United States, shipping is included in the price you see. To every other country, the price you see has the same shipping in it as a US order, and the extra it costs to send it further is added as its own line at checkout, before you pay. Checkout shows it once you've entered your address.",
					"Duties and import taxes, where a country charges them, are the buyer's to pay. They are collected by the carrier or the post office, not by us."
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
					"We email tracking details once an order ships. If nothing has arrived after ten business days, send us a message with your order number.",
				],
			},
		],
		action: { label: "Contact us", to: "/contact" },
	},
	{
		slug: "refund-policy",
		title: "Refund policy",
		description: "When Moonday replaces or refunds an order: what is covered, how long you have and how to ask us.",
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
					"If an item arrives damaged or faulty, send us a message within 30 days of delivery with your order number. We may ask for a photo. We'll send a replacement or refund you, whichever you prefer.",
					"Refunds go back to the payment method you used.",
				],
			},
			{
				heading: "Canceling an order",
				paragraphs: [
					"Send us a message as soon as you can. We can cancel an order only before it goes into production, which is usually within a day.",
				],
			},
		],
		action: { label: "Contact us", to: "/contact" },
	},
	{
		slug: "privacy-policy",
		title: "Privacy policy",
		description: "What this site stores, what our production and shipping partners receive, and who handles your payment details.",
		sections: [
			{
				heading: "On this site",
				paragraphs: [
					"This site has no accounts, and it adds no analytics or advertising trackers of its own. It keeps your cart in your browser so it is still there when you come back.",
					"If you ask for a referral link, we check Whop for a paid order under your email and turn the email into a code on our server, so the same email gets the same link next time. We don't keep a list of emails.",
					"If you send a message through the contact form, we receive your name, your email address, your message and the order number if you give one. We use them to reply and to look into your order. We don't add you to a mailing list.",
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
					"To ask what we hold about you, or to have it deleted, send us a message.",
				],
			},
		],
		action: { label: "Contact us", to: "/contact" },
	},
	{
		slug: "terms-of-service",
		title: "Terms of service",
		description: "The terms that apply when you order from Moonday: prices and tax, shipping, our designs and referral discounts.",
		sections: [
			{
				paragraphs: [
					"By placing an order you agree to these terms and to the shipping and refund policies.",
					"Prices are in US dollars and include shipping to the United States. Shipping to other countries is added at checkout. Tax is added at checkout where it applies.",
					"Photos on this site are product previews. Colors and placement vary slightly between screens and between production runs.",
					"The designs and the Moonday name belong to the store. You may not copy or resell them.",
					"Referral discounts: a referral link is for customers who have placed an order. A friend's code is for a new customer's first order, and the discount code a referrer earns once a friend has ordered is for the referrer's own orders. One code applies to each order. We may change or end the program for new codes at any time.",
					"Instagram discount: following @the.moonday.shop on Instagram earns a one-time code for one purchase by a new customer, one code per email. It can't be combined with another code, and one code applies to each order. We may change or end the offer for new codes at any time.",
					"Payments are processed by Whop under Whop's terms. We may cancel and refund an order we can't fulfil.",
				],
			},
		],
	},
	{
		slug: "contact-information",
		title: "Contact",
		description: "How to reach Moonday about an order, and the countries we ship to: send a message through the contact form.",
		sections: [
			{
				paragraphs: [
					"Send us a message with your order number and a short description of the problem. We reply by email.",
					"We ship to the United States, Canada, the United Kingdom, Australia and the countries of the European Union.",
				],
			},
		],
		action: { label: "Open the contact form", to: "/contact" },
	},
];

export function policyBySlug(slug: string): PolicyPage | undefined {
	return POLICIES.find((policy) => policy.slug === slug);
}
