import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import {
	createRootRoute,
	HeadContent,
	Link,
	Outlet,
	Scripts,
	useRouterState,
} from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { MotionConfig } from "framer-motion";
import { CartDrawer } from "../components/cart/CartDrawer";
import { Footer } from "../components/layout/Footer";
import { MoonDisc } from "../components/moon/MoonDisc";
import { Header } from "../components/layout/Header";
import { OfferBar } from "../components/layout/OfferBar";
import { Button } from "../components/ui/button";
import { useCartStore } from "../lib/cart";
import { locatedOrUnknown } from "../lib/checkout/countries";
import { buyerCountry } from "../lib/checkout/order.server";
import { ORDER_COMPLETE_PATH } from "../lib/checkout/shared";
import { HOME_DESCRIPTION, HOME_SHARE_TITLE, HOME_TITLE, SHARE_IMAGE } from "../lib/seo";
import { SITE, VERIFICATION } from "../lib/site";
// This file replaces the one the scaffold generated, which is where the global
// stylesheet was imported: without this line Tailwind and the reset never load.
import styles from "../styles.css?url";
import fontUrl from "@fontsource-variable/rethink-sans/files/rethink-sans-latin-wght-normal.woff2?url";

function RootDocument({ children }: { children: ReactNode }) {
	return (
		<html lang="en">
			<head>
				<HeadContent />
			</head>
			{/* Scripts belongs inside body: as a sibling of body the browser moves
			    it on parse, and the relocated nodes no longer match hydration. */}
			<body>
				{children}
				<Scripts />
			</body>
		</html>
	);
}

// Read when the server renders the first page: Cloudflare places the buyer by
// IP, which doesn't change between pages, so navigating never reads it again.
const loadBuyerCountry = createServerFn({ method: "GET" }).handler(() => ({
	buyerCountry: buyerCountry() ?? null,
}));

// A page change in a single-page app makes no sound of its own. After each client-side
// navigation this puts keyboard focus at the start of the new page's content and says the
// new page's title through a polite live region.
function RouteAnnouncer() {
	// The resolved location changes when the new page's data has arrived and its title is set,
	// not when the click is made.
	const pathname = useRouterState({
		select: (state) => (state.resolvedLocation ?? state.location).pathname,
	});
	// Compared with the path the page last announced, so neither the first render nor React's
	// development double-run of effects counts as a navigation.
	const announced = useRef(pathname);
	const [title, setTitle] = useState("");
	useEffect(() => {
		if (announced.current === pathname) return;
		announced.current = pathname;
		// The route's head has set document.title by now.
		const timer = window.setTimeout(() => {
			setTitle(document.title);
			document.getElementById("main")?.focus({ preventScroll: true });
		}, 120);
		return () => window.clearTimeout(timer);
	}, [pathname]);
	return (
		<p role="status" className="sr-only">
			{title}
		</p>
	);
}

function RootLayout() {
	const cartOpen = useCartStore((state) => state.open);
	const openCart = useCartStore((state) => state.openCart);
	const closeCart = useCartStore((state) => state.closeCart);
	const cartCount = useCartStore((state) =>
		state.lines.reduce((total, line) => total + line.quantity, 0),
	);
	useEffect(() => {
		void useCartStore.persist.rehydrate();
	}, []);
	// Checkout and order confirmation draw their own header, and store links
	// there would pull the buyer away mid-purchase.
	const pathname = useRouterState({
		select: (state) => state.location.pathname,
	});
	const focused =
		pathname.startsWith("/checkout") ||
		pathname.startsWith(ORDER_COMPLETE_PATH);

	// One setting for every animation the EasyUI components run: with the
	// operating system's "reduce motion" on, movement and scaling are dropped
	// and only fades and colour changes remain.
	return (
		<MotionConfig reducedMotion="user">
			{focused ? (
				<Outlet />
			) : (
				<div className="flex min-h-svh flex-col">
					<a href="#main" className="skip-link">
						Skip to content
					</a>
					<OfferBar />
					<Header onCartOpen={openCart} cartCount={cartCount} />
					<main id="main" tabIndex={-1} className="flex-1 outline-none">
						<div key={pathname} className="page-in">
							<Outlet />
						</div>
					</main>
					<Footer />
					<CartDrawer open={cartOpen} onClose={closeCart} />
					<RouteAnnouncer />
				</div>
			)}
		</MotionConfig>
	);
}

function NotFound() {
	// The root's title would say this is the home page.
	useEffect(() => {
		const before = document.title;
		document.title = `Page not found | ${SITE.name}`;
		return () => {
			document.title = before;
		};
	}, []);
	return (
		<section className="wrap flex min-h-[50svh] flex-col items-start justify-center gap-6 py-20">
			<MoonDisc angle={0} size={72} shadow="var(--night)" ring="var(--night)" ringWidth={2} />
			<h1 className="t-display">This page isn't here.</h1>
			<p className="t-lead t-muted measure">
				The link may be old, or the product may have been removed.
			</p>
			<Button asChild size="lg" className="h-12 px-6 text-base">
				<Link to="/collections/$label" params={{ label: "all" }}>
					Shop all products
				</Link>
			</Button>
		</section>
	);
}

// What every page says unless its own route says otherwise (a route's tag replaces the one with the same name
// here): the home page's words, and the shared picture. The canonical address is never set here, so a page
// with no route of its own (a 404) has none.
export const Route = createRootRoute({
	head: () => ({
		meta: [
			{ charSet: "utf-8" },
			{ content: "width=device-width, initial-scale=1", name: "viewport" },
			{ title: HOME_TITLE },
			{ name: "description", content: HOME_DESCRIPTION },
			{ name: "theme-color", content: "#0f1730" },
			{ name: "color-scheme", content: "light" },
			// Lets a search engine show a page's picture large and quote it at length.
			{ name: "robots", content: "max-image-preview:large, max-snippet:-1, max-video-preview:-1" },
			...(VERIFICATION.google ? [{ name: "google-site-verification", content: VERIFICATION.google }] : []),
			...(VERIFICATION.bing ? [{ name: "msvalidate.01", content: VERIFICATION.bing }] : []),
			{ property: "og:site_name", content: SITE.name },
			{ property: "og:locale", content: "en_US" },
			{ property: "og:type", content: "website" },
			{ property: "og:title", content: HOME_SHARE_TITLE },
			{ property: "og:description", content: HOME_DESCRIPTION },
			// No size or description of the picture here: a page with a picture of its own would inherit the wrong ones.
			{ property: "og:image", content: SHARE_IMAGE.url },
			{ name: "twitter:card", content: "summary_large_image" },
			{ name: "twitter:title", content: HOME_SHARE_TITLE },
			{ name: "twitter:description", content: HOME_DESCRIPTION },
			{ name: "twitter:image", content: SHARE_IMAGE.url },
		],
		links: [
			// The one font file every page needs, asked for with the page rather than after the stylesheet names it.
			{ rel: "preload", as: "font", type: "font/woff2", href: fontUrl, crossOrigin: "anonymous" },
			{ rel: "stylesheet", href: styles },
			// The vector icon first, for browsers that take one; the .ico and the PNG for the rest (scripts/icons.mjs).
			{ rel: "icon", type: "image/svg+xml", href: "/favicon.svg?v=2" },
			{ rel: "icon", href: "/favicon.ico?v=2", sizes: "any" },
			{ rel: "icon", type: "image/png", href: "/favicon-32.png?v=2", sizes: "32x32" },
			{ rel: "apple-touch-icon", href: "/apple-touch-icon.png?v=2" },
		],
	}),
	loader: () => locatedOrUnknown(loadBuyerCountry()),
	staleTime: Number.POSITIVE_INFINITY,
	component: RootLayout,
	notFoundComponent: NotFound,
	shellComponent: RootDocument,
});
