import { createFileRoute, useRouter } from "@tanstack/react-router";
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
	head: ({ loaderData }) => ({
		meta: [
			{
				title: `${titleFor(loaderData?.label ?? "all")} | ${SITE.name}`,
			},
		],
	}),
	component: CollectionPage,
});

const LEADS: Record<string, string> = {
	birthday: "Pick a birthday, an anniversary, any day. We draw the moon as it looked that day and make it on the thing you choose.",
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

	return (
		<section aria-labelledby="collection-title" className="wrap py-10 md:py-16">
			<h1 id="collection-title" className={`t-display ${LEADS[first.label] ? "mb-4" : "mb-10 md:mb-14"}`}>
				{titleFor(first.label)}
			</h1>
			{LEADS[first.label] ? <p className="t-lead t-muted mb-10 max-w-[48ch] md:mb-14">{LEADS[first.label]}</p> : null}
			{ordered.length === 0 && !failed ? (
				<p className="t-lead t-muted">Nothing is on the shelf in this collection yet.</p>
			) : (
				<ul className="m-0 grid list-none grid-cols-2 gap-x-4 gap-y-8 p-0 md:gap-x-6 md:gap-y-10 lg:grid-cols-4">
					{ordered.map((item) => (
						<li key={item.id}>
							<ProductCard
								title={item.title}
								slug={item.slug}
								image={item.image ?? undefined}
								priceLabel={item.priceLabel ?? undefined}
							/>
						</li>
					))}
				</ul>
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
