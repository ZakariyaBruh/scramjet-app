import { createFileRoute, Link, notFound, useRouter } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { preloadHints } from "@whop/elements";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ShoppingBagIcon } from "lucide-react";
import { AnimatedNumber } from "../components/ui/animated-number";
import { Button } from "../components/ui/button";
import { MorphingButton, type ButtonStatusState } from "../components/ui/morphing-button";
import { BirthdayBuy } from "../components/product/BirthdayBuy";
import { ProductOffers } from "../components/product/ProductOffers";
import { layoutFor } from "../lib/birthday-art.ts";
import { feelingFor } from "../lib/feelings";
import { UnfoldAccordion } from "../components/ui/unfold-accordion";
import { ToggleGroup, ToggleGroupItem } from "../components/ui/toggle-group";
import { breadcrumbNode, clip, pageHead, priceRange, productMeta, productNode } from "../lib/seo";
import { BusyRegion } from "../components/checkout/BusyRegion";
import { ExpressBuy } from "../components/checkout/ExpressBuy";
import { ENVIRONMENT } from "../lib/checkout/environment";
import { logFailure } from "../lib/checkout/order.handlers";
import {
	type Amount,
	money,
	type MoneyFormat,
	type PageQuote,
	quotedPrice,
} from "../lib/checkout/order";
import { trackPixel } from "../lib/checkout/pixel";
import { CHECKOUT_SETTINGS } from "../lib/checkout/settings";
import { useCartStore } from "../lib/cart";
import type { PlanChoice } from "../lib/storefront-account";
import {
	type ProductView,
	useVariantSelection,
} from "../lib/variant-selection";
import { loadProductView } from "../whop.server";

const loadProduct = createServerFn({ method: "GET" })
	.validator((slug: string): unknown => slug)
	.handler(async ({ data }): Promise<ProductView> => {
		let product: ProductView | null;
		try {
			product = await loadProductView(data);
		} catch (failure) {
			logFailure("Loading a product", failure);
			throw failure;
		}
		if (!product) throw notFound();
		return product;
	});

export const Route = createFileRoute("/products/$slug")({
	loader: ({ params }) => loadProduct({ data: params.slug }),
	head: ({ loaderData, params }) => {
		const preload = CHECKOUT_SETTINGS.requireTermsAgreement
			? []
			: [...preloadHints({ environment: ENVIRONMENT })];
		if (!loaderData) return { meta: [], links: preload };
		const path = `/products/${params.slug}`;
		const range = priceRange(loaderData.plans);
		const lead = (loaderData.headline ?? loaderData.description?.split(/(?<=\.)\s/)[0] ?? loaderData.title).replace(/[.\s]+$/, "");
		const from = range
			? new Intl.NumberFormat("en-US", { style: "currency", currency: range.currency, maximumFractionDigits: Number.isInteger(range.low) ? 0 : 2 }).format(range.low)
			: null;
		const description = clip(`${lead}. ${from ? `From ${from}. ` : ""}Made to order, US shipping included.`);
		const head = pageHead({
			title: loaderData.title,
			description,
			path,
			type: "product",
			// The pictures are square: "summary" shows one whole, where the wide card would crop it to a strip.
			card: "summary",
			image: loaderData.image ? { url: loaderData.image, alt: loaderData.title } : undefined,
			extra: productMeta(range),
			jsonLd: [
				breadcrumbNode([{ name: "Shop", path: "/collections/all" }, { name: loaderData.title, path }]),
				productNode({
					slug: params.slug,
					title: loaderData.title,
					description: loaderData.description ?? description,
					images: loaderData.gallery,
					plans: loaderData.plans,
				}),
			],
		});
		return { meta: head.meta, links: [...head.links, ...preload] };
	},
	component: ProductPage,
	errorComponent: ProductLoadFailed,
});

// A product the store couldn't read right now (Whop slow or refusing, another
// request's catalog listing failing) is offered again, never shown as gone.
function ProductLoadFailed() {
	const router = useRouter();
	return (
		<section className="wrap py-16">
			<p role="alert" className="t-lead">
				This product didn't load.{" "}
				<button
					type="button"
					className="link-draw font-medium"
					onClick={() => void router.invalidate()}
				>
					Try again
				</button>
			</p>
		</section>
	);
}

// With adaptive pricing the variant's quote prices the line, in the buyer's
// currency, as the wallet sheet shows it. Until it comes, or when none does,
// the price the server read in that currency (`shownPrice`) shows.
// A price whose digits roll to the new figure when the variant changes.
function PriceFigure({ units, format }: { units: number; format: MoneyFormat }) {
	const symbol =
		new Intl.NumberFormat("en-US", { style: "currency", currency: format.currency })
			.formatToParts(0)
			.find((part) => part.type === "currency")?.value ?? "";
	return (
		<AnimatedNumber
			value={units / 10 ** format.decimals}
			decimals={format.displayDecimals}
			prefix={symbol}
			className="text-2xl font-semibold"
		/>
	);
}

// With adaptive pricing the variant's quote prices the line, in the buyer's
// currency, as the wallet sheet shows it. Until it comes, or when none does,
// the price the server read in that currency (`shownPrice`) shows.
function PriceLine({
	price,
	quoted,
}: {
	price: Amount | null;
	quoted: ReturnType<typeof quotedPrice>;
}) {
	if (quoted) {
		return (
			<p className="flex items-baseline gap-2">
				{quoted.struck ? (
					<s className="t-muted">{money(quoted.struck.units, quoted.struck.money)}</s>
				) : null}
				<PriceFigure units={quoted.price.units} format={quoted.price.money} />
			</p>
		);
	}
	return price ? (
		<p>
			<PriceFigure units={price.units} format={price.money} />
		</p>
	) : null;
}

// The price the page shows for a variant, as a decimal in its currency: the
// variant's quote once it has come, as PriceLine shows it.
function variantPrice(plan: PlanChoice, quote: PageQuote | null) {
	const price =
		quotedPrice(quote, plan.id)?.price ?? plan.shownPrice ?? plan.price;
	return price
		? {
				value: price.units / 10 ** price.money.decimals,
				currency: price.money.currency.toUpperCase(),
			}
		: null;
}

function trackProduct(
	event: "view_content" | "add_to_cart" | "initiate_checkout",
	productId: string,
	plan: PlanChoice,
	quote: PageQuote | null,
) {
	trackPixel(event, {
		variant_id: plan.id,
		product_id: productId,
		...variantPrice(plan, quote),
	});
}

// Printify's size charts for the two garments (Gildan 18000 and 5000), in inches as the charts
// give them. Centimeters are worked out from the inches here so the two always agree. The charts
// allow 1.5 in (3.8 cm) either way for manufacturing tolerance.
type SizeRow = { size: string; width: number; length: number; sleeve: number };
const SIZE_TABLES: Record<string, SizeRow[]> = {
	"moon-phases-sweatshirt": [
		{ size: "S", width: 20, length: 27, sleeve: 33.5 },
		{ size: "M", width: 22, length: 28, sleeve: 34.5 },
		{ size: "L", width: 24, length: 29, sleeve: 35.5 },
		{ size: "XL", width: 26, length: 30, sleeve: 36.5 },
		{ size: "2XL", width: 28, length: 31, sleeve: 37.5 },
	],
	"triple-moon-tee": [
		{ size: "S", width: 18, length: 28, sleeve: 15.1 },
		{ size: "M", width: 20, length: 29, sleeve: 16.5 },
		{ size: "L", width: 22, length: 30, sleeve: 18 },
		{ size: "XL", width: 24, length: 31, sleeve: 19.5 },
		{ size: "2XL", width: 26, length: 32, sleeve: 21 },
	],
};

function SizeTable({ rows }: { rows: SizeRow[] }) {
	const cell = (inches: number) => (
		<td className="py-2 pr-3 align-top tabular-nums">
			{inches} in
			<span className="block">{(inches * 2.54).toFixed(1)} cm</span>
		</td>
	);
	return (
		<div className="flex flex-col gap-3">
			<p>
				Measured flat on the garment: width across the chest, length from the neckline to
				the hem, sleeve length from the center of the back to the cuff. Allow up to 1.5 in
				(3.8 cm) either way.
			</p>
			<table className="w-full border-collapse text-left">
				<caption className="sr-only">Garment measurements by size, in inches and centimeters</caption>
				<thead>
					<tr className="border-b border-border text-foreground">
						<th scope="col" className="py-2 pr-3 font-medium">Size</th>
						<th scope="col" className="py-2 pr-3 font-medium">Width</th>
						<th scope="col" className="py-2 pr-3 font-medium">Length</th>
						<th scope="col" className="py-2 pr-3 font-medium">Sleeve</th>
					</tr>
				</thead>
				<tbody>
					{rows.map((row) => (
						<tr key={row.size} className="border-b border-border last:border-0">
							<th scope="row" className="py-2 pr-3 text-left align-top font-medium text-foreground">
								{row.size}
							</th>
							{cell(row.width)}
							{cell(row.length)}
							{cell(row.sleeve)}
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

function ProductPage() {
	const product = Route.useLoaderData();
	const addLine = useCartStore((state) => state.addLine);
	const openCart = useCartStore((state) => state.openCart);
	const { options, selected, select, plan, isBuyable } =
		useVariantSelection(product);
	const [buying, setBuying] = useState(false);
	const [quote, setQuote] = useState<PageQuote | null>(null);
	useEffect(() => {
		if (plan) trackProduct("view_content", product.id, plan, null);
	}, [product.id, plan?.id]);
	const lineTitle =
		options.length > 0 && plan?.title
			? `${product.title} – ${plan.title}`
			: product.title;

	const price = plan ? variantPrice(plan, quote) : null;

	// A colour with a picture of its own shows it: the page opens on the opening colour's picture
	// and picking another colour switches to that one.
	const pictureFor = (value: string) =>
		product.galleryTags.findIndex(
			(tag) => tag !== "" && tag.toLowerCase() === value.toLowerCase(),
		);
	const [shown, setShown] = useState(() => {
		for (const value of Object.values(selected)) {
			const at = pictureFor(value);
			if (at >= 0) return at;
		}
		return 0;
	});
	const tagOf = (index: number) => product.galleryTags[index] ?? "";
	const [added, setAdded] = useState<ButtonStatusState>("idle");
	const [info, setInfo] = useState<string[]>(["details"]);
	const slug = Route.useParams().slug;
	const feeling = feelingFor(slug);
	const opened = Route.useSearch() as Record<string, unknown>;
	const sizeRows = SIZE_TABLES[slug];
	// Opens the Sizing panel and brings it into view, for the Size guide link by the size options.
	const showSizeGuide = () => {
		setInfo(["sizing"]);
		window.requestAnimationFrame(() => {
			const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
			document
				.getElementById("product-info")
				?.scrollIntoView({ block: "nearest", behavior: calm ? "auto" : "smooth" });
		});
	};
	const gallery =
		product.gallery.length > 0
			? product.gallery
			: product.image
				? [product.image]
				: [];
	// The shipping sentence Whop's own page needs is already said above and in "Shipping and returns".
	const details = (product.description ?? "")
		.split(/\n{2,}/)
		.map((part) => part.trim())
		.filter((part) => part && !part.startsWith("Prices include shipping to the United States"));

	return (
		<section
			data-whop-product-id={product.id}
			data-whop-variant-id={plan?.id}
			data-whop-price={price?.value}
			data-whop-currency={price?.currency}
			aria-labelledby="product-title"
			className="wrap py-8 md:py-14"
		>
			<div className="grid gap-8 lg:grid-cols-12 lg:gap-14">
				<div className="lg:col-span-7">
					{gallery.length > 0 ? (
						<>
							<div className="frame aspect-square rounded-xl">
								<AnimatePresence initial={false} mode="popLayout">
								<motion.img
									key={gallery[shown] ?? gallery[0]}
									initial={{ opacity: 0, scale: 1.04 }}
									animate={{ opacity: 1, scale: 1 }}
									exit={{ opacity: 0 }}
									transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
									src={gallery[shown] ?? gallery[0]}
									alt={`${product.title}${tagOf(shown) ? `, ${tagOf(shown)}` : ""}: picture ${shown + 1} of ${gallery.length}`}
									width={1200}
									height={1200}
									fetchPriority="high"
									className="absolute inset-0"
								/>
								</AnimatePresence>
							</div>
							{gallery.length > 1 ? (
								<ul className="m-0 mt-3 grid list-none grid-cols-4 gap-2 p-0 min-[30rem]:grid-cols-6">
									{gallery.map((src, index) => (
										<li key={src}>
											<button
												type="button"
												onClick={() => setShown(index)}
												aria-label={`Show picture ${index + 1} of ${gallery.length}${tagOf(index) ? `, ${tagOf(index)}` : ""}`}
												aria-current={shown === index}
												className="frame block aspect-square w-full rounded-md border-2 border-transparent aria-[current=true]:border-foreground"
											>
												<img
													src={src}
													alt=""
													width={160}
													height={160}
													loading="lazy"
													className="absolute inset-0"
												/>
											</button>
										</li>
									))}
								</ul>
							) : null}
						</>
					) : null}
				</div>

				<div className="flex flex-col gap-7 self-start lg:sticky lg:top-[calc(var(--header-h)+1.5rem)] lg:col-span-5">
					<div className="flex flex-col gap-3">
						<h1 id="product-title" className="t-title">
							{product.title}
						</h1>
						{/* What it is for, in a few words, before what it is made of: the ad's own words when an ad sent the visitor here. */}
						{feeling ? <p className="t-lead m-0 font-medium">{feeling}</p> : null}
						{product.headline ? (
							<p className="t-muted">{product.headline}</p>
						) : null}
					</div>

					<BusyRegion busy={buying} style={{ display: "grid", gap: "1.75rem" }}>
						{options.map((option, index) =>
							// One value is no choice, and the title already says it ("11 oz").
							option.values.length < 2 ? null : (
							<div key={option.name} className="flex flex-col gap-2">
								<div className="flex items-baseline justify-between gap-4">
									<p id={`option-${option.name}`} className="t-small font-medium">
										{option.label}
										{selected[option.name] ? (
											<span className="t-muted font-normal">
												: {selected[option.name]}
											</span>
										) : null}
									</p>
									{sizeRows && option.name.toLowerCase() === "size" ? (
										<button
											type="button"
											className="link-draw t-small inline-flex min-h-8 items-center font-medium"
											onClick={showSizeGuide}
										>
											Size guide
										</button>
									) : null}
								</div>
								<ToggleGroup
									type="single"
									variant="outline"
									spacing={2}
									className="flex-wrap"
									aria-labelledby={`option-${option.name}`}
									value={selected[option.name] ?? ""}
									onValueChange={(value) => {
										if (!value) return;
										select(option.name, value);
										const at = pictureFor(value);
										if (at >= 0) setShown(at);
									}}
								>
									{option.values.map((value) => {
										const buyable = isBuyable(index, value);
										return (
											<ToggleGroupItem
												key={value}
												value={value}
												data-unavailable={buyable ? undefined : "true"}
												className="h-11 min-w-12 px-4 text-base data-[unavailable=true]:text-muted-foreground data-[unavailable=true]:line-through data-[state=on]:data-[unavailable=true]:text-background/75"
											>
												{value}
												{buyable ? null : (
													<span className="sr-only"> (unavailable)</span>
												)}
											</ToggleGroupItem>
										);
									})}
								</ToggleGroup>
							</div>
							),
						)}

						{plan ? (
							<div className="flex flex-col gap-4">
								<PriceLine
									price={plan.shownPrice}
									quoted={quotedPrice(quote, plan.id)}
								/>
								{plan.available ? (
									product.personalise === "birthday" ? (
										<BirthdayBuy
											layout={layoutFor(slug, plan.attributes)}
											templatePlanId={plan.id}
											productTitle={product.title}
											image={product.image}
											initialDate={typeof opened.date === "string" ? opened.date : undefined}
											onAdd={() => trackProduct("add_to_cart", product.id, plan, quote)}
										/>
									) : (
									<>
										<MorphingButton
											type="button"
											status={added}
											disabled={added !== "idle"}
											idleText="Add to cart"
											loadingText="Adding"
											successText="Added to cart"
											idleIcon={<ShoppingBagIcon className="size-4" />}
											className="w-full"
											onClick={() => {
												trackProduct("add_to_cart", product.id, plan, quote);
												addLine({
													planId: plan.id,
													title: lineTitle,
													quantity: 1,
													image: product.image ?? undefined,
												});
												setAdded("success");
												// Show the confirmation, then open the cart.
												window.setTimeout(() => {
													openCart();
													setAdded("idle");
												}, 400);
											}}
										/>
										<span role="status" className="sr-only">
											{added === "success" ? `${lineTitle} added to cart` : ""}
										</span>
										{plan.checkout ? (
											<ExpressBuy
												planId={plan.id}
												title={lineTitle}
												plan={plan.checkout}
												onBusyChange={setBuying}
												onQuote={setQuote}
												onWalletStart={() =>
													trackProduct(
														"initiate_checkout",
														product.id,
														plan,
														quote,
													)
												}
											/>
										) : null}
									</>
									)
								) : (
									<Button type="button" size="lg" className="h-12 w-full text-base" disabled>
										Sold out
									</Button>
								)}
							</div>
						) : options.length > 0 ? (
							<p role="status" className="t-muted">
								This combination is not available. Try another {options[0]?.label.toLowerCase()}.
							</p>
						) : (
							<Button type="button" size="lg" className="h-12 w-full text-base" disabled>
								Not available
							</Button>
						)}
					</BusyRegion>

					{/* The promise that matters most to someone buying a made-to-order thing they can't send back for size, said
					    beside the button where the choice is made, not only in the questions: it is the refund policy's own. */}
					<div className="flex flex-col gap-2">
						<p className="t-small m-0 font-medium">
							If it arrives damaged or faulty, message us within 30 days and we'll replace it or refund you.
						</p>
						<p className="t-small t-muted m-0">
							{sizeRows
								? "Unisex fit. Made to order, so we can't take returns for size. "
								: "Made to order. "}
							Prices include shipping to the United States. To other countries the extra shipping is added at checkout.
						</p>
					</div>

					<ProductOffers />

					<div id="product-info">
					<UnfoldAccordion
						headingLevel={2}
						open={info}
						onOpenChange={setInfo}
						items={[
							...(details.length > 0
								? [
										{
											id: "details",
											title: "Details",
											content: (
												<div className="flex flex-col gap-3">
													{details.map((part) => (
														<p key={part}>{part}</p>
													))}
												</div>
											),
										},
									]
								: []),
							...(sizeRows
								? [
										{
											id: "sizing",
											title: "Sizing",
											content: <SizeTable rows={sizeRows} />,
										},
									]
								: []),
							{
								id: "shipping",
								title: "Shipping and returns",
								content: (
									<div className="flex flex-col gap-3">
										<p>
											Each item is made after you order. It usually leaves us in
											one to three business days, then the carrier delivers.
										</p>
										<p>
											We can't take returns for size or a change of mind. If an
											item arrives damaged or faulty, we replace it or refund
											you. Read the{" "}
											<Link
												to="/policies/$slug"
												params={{ slug: "refund-policy" }}
												className="link-draw font-medium text-foreground"
											>
												refund policy
											</Link>
											.
										</p>
									</div>
								),
							},
						]}
					/>
					</div>
				</div>
			</div>
		</section>
	);
}
