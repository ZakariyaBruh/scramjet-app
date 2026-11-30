import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { ProductCard } from "../components/product/ProductCard";
import { Button } from "../components/ui/button";
import { isRecord } from "../lib/checkout/shared";
import {
	type CollectionPages,
	createCollectionPages,
	firstPages,
} from "../lib/collection-pages";
import { FOLLOW_PERCENT } from "../lib/follow";
import { breadcrumbNode, collectionNode, pageHead } from "../lib/seo";
import { SITE, sortProducts } from "../lib/site";
import {
	type CollectionItem,
	type CollectionStretch,
	loadCollectionStretch,
} from "../whop.server";

const loadCollection = createServerFn({ method: "GET" })
	.validator((input: { label: string; after?: string }): unknown => input)
	.handler(async ({ data }): Promise<CollectionStretch> => {
		const request = isRecord(data) ? data : {};
		return loadCollectionStretch(
			typeof request.label === "string" ? request.label : "",
			typeof request.after === "string" ? request.after : null,
		);
	});

export const Route = createFileRoute("/collections/$label")({
	loader: ({ params }) => loadCollection({ data: { label: params.label } }),
	// Its first stretch reads up to 15 seconds of Whop's catalog and variants:
	// too much to spend on a hover the buyer may not follow. The click loads it.
	preload: false,
	head: ({ loaderData, params }) => {
		const label = (loaderData?.label ?? params.label).toLowerCase();
		const known = COLLECTION_META[label];
		const path = `/collections/${label}`;
		const items = sortProducts(loaderData?.items ?? []);
		return pageHead({
			title: known?.title ?? titleFor(label),
			description: known?.description ?? `${titleFor(label)} from ${SITE.name}: the real moon on things you keep. Made to order, US shipping included.`,
			path,
			// A label nothing is filed under is an empty shelf, not a page to send anyone to.
			noindex: items.length === 0,
			jsonLd: [
				breadcrumbNode([{ name: "Shop", path: "/collections/all" }, ...(label === "all" ? [] : [{ name: titleFor(label), path }])]),
				...collectionNode(titleFor(label), path, items),
			],
		});
	},
	component: CollectionPage,
});

const LEADS: Record<string, string> = {
	birthday: "Pick a birthday, an anniversary, any day. We draw the moon as it looked that day and make it on the thing you choose.",
};

// What search results and shared links say about the two collections people arrive at.
const COLLECTION_META: Record<string, { title: string; description: string }> = {
	all: {
		title: "Shop moon phase posters, mugs, tees and more",
		description: "Every Moonday product: posters, mugs, tees, sweatshirts, caps, totes, desk mats, candles, calendars and more. Made to order, US shipping included.",
	},
	birthday: {
		title: "Birthday moon gifts, made for your date",
		description: "Pick a birthday, anniversary or any day. We draw the moon as it looked then and make it on a poster, mug, tee, candle, puzzle and more. Made to order.",
	},
};

function titleFor(label: string): string {
	if (label === "all") return "All products";
	if (label === "birthday") return "Made for your date";
	const words = label.replace(/-/g, " ");
	return words.charAt(0).toUpperCase() + words.slice(1);
}

function CollectionPage() {
	const first = Route.useLoaderData();
	const [pages, setPages] = useState<CollectionPages<CollectionItem> | null>(
		null,
	);
	const [stretches] = useState(() =>
		createCollectionPages<CollectionItem>(
			(label, after) => loadCollection({ data: { label, after } }),
			setPages,
		),
	);
	// The pager starts on each first stretch once its render is committed, so a
	// render React throws away never moves its generation on and drops a load.
	useEffect(() => {
		setPages(stretches.start(first));
	}, [stretches, first]);
	const shown = pages?.first === first ? pages : firstPages(first);
	const { items, next, loading, failed, ended } = shown;
	const router = useRouter();
	const ordered = sortProducts(items);
	const custom = ordered.filter((item) => item.slug.startsWith("birthday-moon-"));
	const ready = ordered.filter((item) => !item.slug.startsWith("birthday-moon-"));

	return (
		<section aria-labelledby="collection-title" className="wrap py-10 md:py-16">
			<div className="mb-8 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 rounded-xl bg-secondary px-5 py-3 md:mb-12">
				<p className="m-0 font-medium">Follow us on Instagram, get {FOLLOW_PERCENT}% off.</p>
				<Link to="/follow" className="link-draw inline-flex min-h-11 items-center font-medium">
					Get my code
				</Link>
			</div>
			<h1 id="collection-title" className={`t-display ${LEADS[first.label] ? "mb-4" : "mb-10 md:mb-14"}`}>
				{titleFor(first.label)}
			</h1>
			{LEADS[first.label] ? <p className="t-lead t-muted mb-10 max-w-[48ch] md:mb-14">{LEADS[first.label]}</p> : null}
			{ordered.length === 0 && !failed ? (
				<p className="t-lead t-muted">Nothing is on the shelf in this collection yet.</p>
			) : (
first.label === "all" ? (
				<div className="flex flex-col gap-14">
					<nav aria-label="Sections" className="flex flex-wrap gap-3">
						<a href="#made-for-date" className="rounded-full border border-border px-4 py-2 min-h-11 inline-flex items-center">Made for your date</a>
						<a href="#ready-made" className="rounded-full border border-border px-4 py-2 min-h-11 inline-flex items-center">Ready-made</a>
					</nav>
					<section id="made-for-date" aria-labelledby="made-for-date-title" className="scroll-mt-24">
						<h2 id="made-for-date-title" className="t-title mb-3">Made for your date</h2>
						<p className="t-muted mb-8 max-w-[48ch]">Pick a birthday or any day. We make it once you order.</p>
						<ul className="m-0 grid list-none grid-cols-2 gap-x-4 gap-y-8 p-0 md:gap-x-6 md:gap-y-10 lg:grid-cols-4">
						{custom.map((item) => (
							<li key={item.id}>
								<ProductCard title={item.title} slug={item.slug} image={item.image ?? undefined} priceLabel={item.priceLabel ?? undefined} />
							</li>
						))}
					</ul>
					</section>
					<section id="ready-made" aria-labelledby="ready-made-title" className="scroll-mt-24">
						<h2 id="ready-made-title" className="t-title mb-3">Ready-made</h2>
						<p className="t-muted mb-8 max-w-[48ch]">The moon already chosen: phases, the 2027 year, Apollo 11.</p>
						<ul className="m-0 grid list-none grid-cols-2 gap-x-4 gap-y-8 p-0 md:gap-x-6 md:gap-y-10 lg:grid-cols-4">
						{ready.map((item) => (
							<li key={item.id}>
								<ProductCard title={item.title} slug={item.slug} image={item.image ?? undefined} priceLabel={item.priceLabel ?? undefined} />
							</li>
						))}
					</ul>
					</section>
				</div>
			) : (
				<ul className="m-0 grid list-none grid-cols-2 gap-x-4 gap-y-8 p-0 md:gap-x-6 md:gap-y-10 lg:grid-cols-4">
						{ordered.map((item) => (
							<li key={item.id}>
								<ProductCard title={item.title} slug={item.slug} image={item.image ?? undefined} priceLabel={item.priceLabel ?? undefined} />
							</li>
						))}
					</ul>
				)
			)}
			{next !== null ? (
				<Button
					type="button"
					variant="outline"
					size="lg"
					className="mt-12 h-12 px-6 text-base aria-disabled:cursor-default aria-disabled:opacity-50"
					// aria-disabled, not disabled: a disabled button under the keyboard's focus drops it to the page.
					aria-disabled={loading || undefined}
					onClick={() => {
						if (!loading) void stretches.more();
					}}
				>
					{loading ? "Loading…" : "Show more products"}
				</Button>
			) : null}
			{failed ? (
				<p role="alert" className="mt-8">
					These products didn't load.{" "}
					{next === null ? (
						<button
							type="button"
							className="link-draw font-medium"
							onClick={() => void router.invalidate()}
						>
							Try again
						</button>
					) : (
						"Try again."
					)}
				</p>
			) : null}
			{ended ? (
				<p role="alert" className="mt-8">
					The rest of this collection didn't load.
				</p>
			) : null}
		</section>
	);
}
