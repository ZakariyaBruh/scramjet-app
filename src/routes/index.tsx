import { createFileRoute, Link } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { motion } from "framer-motion";
import { PhaseRow } from "../components/fx/PhaseRow";
import { MoonDisc } from "../components/moon/MoonDisc";
import { Reveal } from "../components/fx/Reveal";
import { Sky } from "../components/fx/Sky";
import { SplitWords } from "../components/fx/SplitWords";
import { Ticker } from "../components/fx/Ticker";
import { MoonToday } from "../components/moon/MoonToday";
import { ProductCard } from "../components/product/ProductCard";
import { Button } from "../components/ui/button";
import { UnfoldAccordion } from "../components/ui/unfold-accordion";
import { INSTAGRAM_HANDLE } from "../lib/follow";
import { FOLLOW_PERCENT, FRIEND_LINK_DESCRIPTION, FRIEND_LINK_TITLE, FRIEND_PERCENT, isFriendCode, REFERRER_PERCENT } from "../lib/offers";
import { faqNode, HOME_DESCRIPTION, HOME_SHARE_TITLE, HOME_TITLE, organizationNode, pageHead, websiteNode } from "../lib/seo";
import { HERO_PICKS, SITE, sortProducts } from "../lib/site";
import { type CollectionStretch, loadCollectionStretch } from "../whop.server";

const loadShop = createServerFn({ method: "GET" }).handler(
	(): Promise<CollectionStretch> => loadCollectionStretch("all", null),
);

export const Route = createFileRoute("/")({
	// `now` is read once, where the page is first rendered, and travels with the page's data:
	// the server's HTML and the browser's first render then draw the same moon. (Each calling
	// new Date() itself would differ by the seconds between them, and so would the drawing.)
	loader: async () => ({ ...(await loadShop()), now: Date.now() }),
	// Whop hosting writes the app's name over this title on "/" (see docs/GROWTH.md); every other tag is ours.
	head: ({ match }) => {
		// A friend's link says what it gives in the message it is pasted into, before anyone opens it. Search
		// engines still read the plain page: the canonical address stays "/".
		const code = (match.search as { promoCode?: unknown } | undefined)?.promoCode;
		const friendCode = typeof code === "string" && isFriendCode(code) ? code : null;
		return pageHead({
			title: HOME_TITLE,
			shareTitle: friendCode ? FRIEND_LINK_TITLE : HOME_SHARE_TITLE,
			bare: true,
			description: friendCode ? FRIEND_LINK_DESCRIPTION : HOME_DESCRIPTION,
			path: "/",
			jsonLd: [organizationNode(), websiteNode(), faqNode(QUESTIONS)],
			// Apps that follow og:url to the page they preview (Facebook's, so Messenger and Instagram) would
			// otherwise read the plain front page and lose the friend's words. A later tag wins over an earlier one.
			extra: friendCode ? [{ property: "og:url", content: `${SITE.origin}/?promoCode=${encodeURIComponent(friendCode)}` }] : [],
		});
	},
	component: HomePage,
});

// What Moonday is, in three plain points: the first thing the front page has to say.
const ABOUT = [
	{
		angle: 100,
		title: "The real moon",
		text: "Every moon here is worked out for its day: the phase, and how much of it was lit, for any date from 1900 to 2100. None of it is a stock picture.",
	},
	{
		angle: 180,
		title: "Your date, made for you",
		text: "Pick a birthday or any day. We put that day's moon and the date on a poster, a mug, a tee, a candle and more, and make it once you order.",
	},
	{
		angle: 300,
		title: "Or the moon of the year",
		text: "Ready-made pieces too: a 2027 wall calendar and desk mat, every full moon of 2027, the eight phases, the moon the day Apollo 11 landed.",
	},
];

type ShelfItem = { id: string; title: string; slug: string; image: string | null; priceLabel: string | null };

// A grid of products that rise into view as the page scrolls to them.
function Shelf({ items }: { items: ShelfItem[] }) {
	return (
		<ul className="m-0 grid list-none grid-cols-2 gap-x-4 gap-y-8 p-0 md:gap-x-6 md:gap-y-10 lg:grid-cols-4">
			{items.map((item, index) => (
				<motion.li
					key={item.id}
					initial={{ opacity: 0, y: 24 }}
					whileInView={{ opacity: 1, y: 0 }}
					viewport={{ once: true, margin: "-60px" }}
					transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1], delay: (index % 4) * 0.08 }}
				>
					<ProductCard title={item.title} slug={item.slug} image={item.image ?? undefined} priceLabel={item.priceLabel ?? undefined} />
				</motion.li>
			))}
		</ul>
	);
}

const COUNT_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

// The lowest price on the shelf, read from the labels Whop returns.
function lowestPrice(labels: (string | null)[]): string | null {
	const amounts = labels.flatMap((label) => {
		const found = label?.match(/\d[\d,]*(?:\.\d+)?/);
		return found ? [Number(found[0].replace(/,/g, ""))] : [];
	});
	if (amounts.length === 0) return null;
	return new Intl.NumberFormat("en-US", {
		style: "currency",
		currency: "USD",
		maximumFractionDigits: 0,
	}).format(Math.min(...amounts));
}

// Each step is drawn as a moon that fills as the order goes on: a crescent, a
// half and a full moon. They are decoration; the list's own numbering stands.
const STEPS = [
	{
		angle: 50,
		title: "Choose a product",
		text: "Pick a size, and a color for the clothes. Color never changes the price.",
	},
	{
		angle: 100,
		title: "We make it for you",
		text: "Yours is made after you order, so nothing sits on a shelf. It usually leaves us in one to three business days.",
	},
	{
		angle: 180,
		title: "It ships to your address",
		text: "Shipping to the United States is already in the price. To Canada, the UK, Australia and Europe the extra is added at checkout.",
	},
];

const QUESTIONS = [
	{
		id: "delivery",
		title: "Delivery time",
		content: "Each item is made after you order. It usually leaves us in one to three business days, then the carrier's delivery time follows. We email tracking details once an order ships.",
	},
	{
		id: "shipping",
		title: "Where we ship",
		content: "The United States, Canada, the United Kingdom, Australia and the countries of the European Union. Prices include shipping to the United States. For every other country the same shipping is already in the price and the extra it costs to send it further is added as its own line at checkout, once you enter your address, so you see it before you pay. Duties and import taxes, where a country charges them, are paid by the buyer.",
	},
	{
		id: "returns",
		title: "Returns",
		content: "Not for a wrong size or a change of mind, because each item is made for you. If one arrives damaged or faulty, send us a message within 30 days of delivery and we'll replace it or refund you.",
	},
	{
		id: "sizing",
		title: "Sizing",
		content: "The sweatshirt and the tee each have a size guide on their page, with measurements in inches and centimeters. The cap is one size and adjusts with a buckle.",
	},
	{
		id: "materials",
		title: "Materials",
		content: "The sweatshirt is a 50/50 cotton and polyester blend. The tee and the tote are 100% cotton. The cap is 100% cotton. The mug is white ceramic, the posters are matte archival paper, and the desk mat is 3 mm neoprene. The candle is a soy wax blend in a glass jar with a cotton wick. The calendar is spiral-bound matte paper, the magnet is vinyl on a magnetic backing, the pin is metal with a glossy face, the puzzle is chipboard and the playing cards are 300 gsm card stock.",
	},
	{
		id: "accuracy",
		title: "Moon accuracy",
		content: "Phases are calculated from the moon's position using the method in Jean Meeus's Astronomical Algorithms. Checked against the new and full moons of five eclipses between 2025 and 2027, it matched to within 15 minutes. The four main phases are named on the day the moon is closest to them, and the days between are crescent or gibbous. On the calendar each day shows the moon at 12:00 UTC, so in your time zone a phase can fall a day either side.",
	},
	{
		id: "name",
		title: "The name",
		content: "Monday comes from Old English Mōnandæg, which means the moon's day.",
	},
];

function HomePage() {
	const shop = Route.useLoaderData();
	const items = sortProducts(shop.items);
	const from = lowestPrice(items.map((item) => item.priceLabel));
	// The shelf is two: what is made for a date the buyer picks, and what is ready-made.
	const forDate = items.filter((item) => item.slug.startsWith("birthday-moon-"));
	const ready = items.filter((item) => !item.slug.startsWith("birthday-moon-"));
	const count = COUNT_WORDS[ready.length] ?? String(ready.length);
	// What the poster costs, as Whop prices it, for the offer under the moon. Left out when Whop didn't return it.
	const posterPrice = lowestPrice([forDate.find((item) => item.slug === "birthday-moon-poster")?.priceLabel ?? null]);

	return (
		<>
			{/* z-10: the date picker hangs out of the hero over the ticker, whose animation would otherwise paint over it. */}
			<Sky aria-labelledby="hero-title" className="z-10">
				{/* The hero reads in the order of a visit. On a phone: the question, the moon with the date to pick, then the rest.
				    On a wide screen the question and the rest stand in the left column, the moon with its date on the right. */}
				<div
					data-enter
					className="wrap grid items-center gap-x-6 gap-y-5 py-8 lg:min-h-[calc(100svh-var(--bar-h)-var(--header-h)-1px)] lg:grid-cols-12 lg:gap-y-6 lg:py-10"
				>
					<div className="flex flex-col items-start gap-4 lg:col-span-6 lg:col-start-1 lg:row-start-1 lg:gap-6 lg:self-end">
						<h1 id="hero-title" className="t-display">
							<SplitWords text="What did the moon look like the day you were born?" />
						</h1>
						<p className="t-lead t-muted max-w-[40ch]">
							Pick your birthday, or any day, to see the real moon. We make it on a poster, a mug, a tee or a candle.
						</p>
					</div>
					<div className="lg:col-span-6 lg:col-start-7 lg:row-span-2 lg:row-start-1 lg:self-center">
						<MoonToday now={shop.now} posterPrice={posterPrice} />
					</div>
					<div className="mt-3 flex flex-col items-start gap-6 lg:col-span-6 lg:col-start-1 lg:row-start-2 lg:mt-0 lg:self-start">
						<Link to="/collections/$label" params={{ label: "all" }} className="link-draw inline-flex min-h-11 items-center">
							Shop all products
						</Link>
						<p className="t-small t-muted m-0">
							Good materials, fair prices, US shipping included. We ship to Canada, the UK, Australia and Europe too.
							{from ? ` From ${from}.` : ""}
						</p>
						{/* The goods, small, on the first screen: what the moon comes on. */}
						<ul
							aria-label="Products"
							className="m-0 grid w-full list-none grid-cols-6 gap-2 p-0"
						>
							{items
								.filter((item) => (HERO_PICKS as readonly string[]).includes(item.slug))
								.map((item) => (
								<li key={item.id}>
									<Link
										to="/products/$slug"
										params={{ slug: item.slug }}
										aria-label={item.title}
										className="frame zoom block aspect-square rounded-lg"
									>
										<img
											src={`/img/thumbs/${item.slug}.webp`}
											alt=""
											width={96}
											height={96}
										/>
									</Link>
								</li>
							))}
						</ul>
					</div>
				</div>
			</Sky>

			<Ticker now={shop.now} />

			<nav aria-label="Shop sections" className="wrap flex flex-wrap gap-3 pt-10">
				<a href="#for-your-date" className="inline-flex min-h-11 items-center rounded-full border border-border px-4">Made for your date</a>
				<a href="#ready-made" className="inline-flex min-h-11 items-center rounded-full border border-border px-4">Ready-made</a>
			</nav>

			<section aria-labelledby="about-title" className="wrap pt-20">
				<Reveal className="grid gap-x-6 gap-y-10 lg:grid-cols-12">
					<h2 id="about-title" className="t-title lg:col-span-4">
						What Moonday is
					</h2>
					<ol className="m-0 grid list-none gap-8 p-0 sm:grid-cols-3 lg:col-span-8">
						{ABOUT.map((point) => (
							<li key={point.title} className="flex flex-col gap-3">
								<MoonDisc angle={point.angle} size={40} lit="var(--moon)" shadow="var(--deep)" ring="var(--deep)" ringWidth={3} className="size-10" />
								<h3 className="t-h3">{point.title}</h3>
								<p className="t-muted m-0">{point.text}</p>
							</li>
						))}
					</ol>
					{/* Where the name comes from, in the order it can be checked: the Old English word, the Latin it translated, the languages that kept it. */}
					<div className="flex flex-col gap-2 lg:col-span-8 lg:col-start-5">
						<h3 className="t-h3">Why the name</h3>
						<p className="t-muted measure m-0">
							Monday is the moon's day. The word comes from Old English <i lang="ang">Mōnandæg</i>: <i lang="ang">mōna</i>, the moon, and{" "}
							<i lang="ang">dæg</i>, day, a translation of the Latin <i lang="la">dies Lunae</i>. The moon is still there in the French{" "}
							<i lang="fr">lundi</i>, the Spanish <i lang="es">lunes</i>, the German <i lang="de">Montag</i> and the Dutch <i lang="nl">maandag</i>.
							Moonday says it plainly, and it is what we make: a day, with its moon.
						</p>
					</div>
					<p className="t-muted m-0 lg:col-span-8 lg:col-start-5">
						Only want to look?{" "}
						<Link to="/moon" className="link-draw">
							See the moon on any date
						</Link>
						, or{" "}
						<Link to="/moon/$date" params={{ date: "2027" }} className="link-draw">
							every moon phase of 2027
						</Link>
						.
					</p>
				</Reveal>
			</section>

			<section id="for-your-date" aria-labelledby="date-title" className="wrap pb-10 pt-20">
				<h2 id="date-title" className="t-title mb-3">
					Made for your date
				</h2>
				<p className="t-lead t-muted mb-10 max-w-[48ch]">
					Birthdays, anniversaries, the day you met: any day that matters to someone. You see exactly what will be made before you order it, and it is made once you do.
				</p>
				<Shelf items={forDate} />
			</section>

			<section id="ready-made" aria-labelledby="products-title" className="wrap pb-10 pt-12">
				<h2 id="products-title" className="t-title mb-3">
					Ready-made
				</h2>
				<p className="t-lead t-muted mb-10 max-w-[48ch]">
					{count.charAt(0).toUpperCase() + count.slice(1)} pieces with the moon already chosen: the phases, every full moon of 2027, the Apollo 11 moon. Well made, fairly priced, shipping included.
				</p>
				<Shelf items={ready} />
			</section>

			{/* The two offers the shop makes people a reason to pass on, right after the goods: a friend's 8% and your 10%, and the follow code. */}
			<section aria-labelledby="offers-title" className="wrap pb-10 pt-16">
				<Reveal>
					<h2 id="offers-title" className="sr-only">
						Two ways to save
					</h2>
					<ul className="m-0 grid list-none divide-y divide-border border-y border-border p-0">
						<li className="grid items-center gap-x-6 gap-y-5 py-10 lg:grid-cols-12">
							<h3 className="t-title lg:col-span-5">
								Follow us.
								<br />
								Get {FOLLOW_PERCENT}% off.
							</h3>
							<p className="t-lead t-muted m-0 lg:col-span-5">
								Follow @{INSTAGRAM_HANDLE} on Instagram and get a one-time code: {FOLLOW_PERCENT}% off one purchase, your first.
							</p>
							<div className="lg:col-span-2 lg:justify-self-end">
								<Button asChild size="lg" className="btn-shine h-12 px-6 text-base">
									<Link to="/follow">Get my code</Link>
								</Button>
							</div>
						</li>
						<li className="grid items-center gap-x-6 gap-y-5 py-10 lg:grid-cols-12">
							<h3 className="t-title lg:col-span-5">
								Give {FRIEND_PERCENT}%.
								<br />
								Get {REFERRER_PERCENT}% for good.
							</h3>
							<p className="t-lead t-muted m-0 lg:col-span-5">
								Order once and you get a link. A friend who orders with it gets {FRIEND_PERCENT}% off their first
								order. Once they have, you get {REFERRER_PERCENT}% off everything you buy from us. One friend is
								enough.
							</p>
							<div className="lg:col-span-2 lg:justify-self-end">
								<Button asChild size="lg" className="btn-shine h-12 px-6 text-base">
									<Link to="/refer">How it works</Link>
								</Button>
							</div>
						</li>
					</ul>
				</Reveal>
			</section>

			<section aria-labelledby="year-title" className="wrap pb-20 pt-10">
				<Reveal className="grid items-center gap-x-6 gap-y-10 lg:grid-cols-12">
					<div className="flex flex-col items-start gap-5 lg:col-span-5">
						<h2 id="year-title" className="t-title">
							The 2027 moon calendar
						</h2>
						<p className="t-lead t-muted measure">
							Every day of 2027 is one moon, in twelve rows, one for each month. The
							diagonal bands are the lunar cycles, each a run from new moon to full
							moon and back. The whole year covers the desk mat.
						</p>
						<Button asChild size="lg" className="btn-shine h-12 px-6 text-base">
							<Link to="/products/$slug" params={{ slug: "moon-calendar-desk-mat-2027" }}>
								See the desk mat
							</Link>
						</Button>
					</div>
					<div className="lg:col-span-7">
						<div className="frame rounded-xl bg-[var(--deep)]">
							<img
								src="/img/moon-calendar-2027.webp"
								width={1800}
								height={943}
								loading="lazy"
								alt="A grid of moons, one for every day of 2027, with a row for each month. The lit parts form diagonal bands running from new moon to full moon."
								className="!h-auto"
							/>
						</div>
					</div>
				</Reveal>
			</section>

			<section aria-labelledby="order-title" className="bg-secondary">
				<Reveal className="wrap grid gap-x-6 gap-y-10 py-20 lg:grid-cols-12">
					<h2 id="order-title" className="t-title lg:col-span-5">
						How an order works
					</h2>
					<ol className="m-0 grid list-none gap-8 p-0 lg:col-span-7">
						{STEPS.map((step) => (
							<li key={step.title} className="grid grid-cols-[2.5rem_1fr] gap-4">
								<MoonDisc
									angle={step.angle}
									size={40}
									lit="var(--moon)"
									shadow="var(--deep)"
									ring="var(--deep)"
									ringWidth={3}
									className="mt-0.5 size-10"
								/>
								<div>
									<h3 className="t-h3">{step.title}</h3>
									<p className="t-muted measure mt-1">{step.text}</p>
								</div>
							</li>
						))}
					</ol>
				</Reveal>
			</section>

			<section aria-labelledby="faq-title" className="wrap py-20">
				<div className="grid gap-x-6 gap-y-10 lg:grid-cols-12">
					<h2 id="faq-title" className="t-title lg:col-span-5">
						Questions
					</h2>
					<div className="lg:col-span-7">
						<UnfoldAccordion items={QUESTIONS} />
					</div>
				</div>
			</section>

			<section aria-labelledby="close-title" className="night">
				<div className="wrap flex flex-col items-start gap-10 py-20">
					<PhaseRow />
					<h2 id="close-title" className="t-line max-w-[22ch]">
						Well made, fairly priced. Shipping to the US is included.
					</h2>
					<Button asChild size="lg" variant="secondary" className="btn-shine h-12 px-6 text-base">
						<Link to="/collections/$label" params={{ label: "all" }}>
							Shop all products
						</Link>
					</Button>
				</div>
			</section>
		</>
	);
}
