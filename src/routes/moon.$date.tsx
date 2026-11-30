import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import type React from "react";
import { SweepMoon } from "../components/moon/SweepMoon";
import { Reveal } from "../components/fx/Reveal";
import { SplitWords } from "../components/fx/SplitWords";
import { ShareMoon } from "../components/moon/ShareMoon";
import { Sky } from "../components/fx/Sky";
import { Button } from "../components/ui/button";
import {
	type Day,
	dayKey,
	dayOf,
	FIRST_YEAR,
	factsFor,
	LAST_YEAR,
	longDate,
	mediumDate,
	monthsOfYear,
	MONTHS,
	noonOf,
	parseDay,
	parseYear,
	phaseSentence,
	returns,
	shiftDay,
	shortDate,
	stampOf,
} from "../lib/moon-day.ts";
import { moonPhase, type MoonPhase } from "../lib/moon.ts";
import { breadcrumbNode, clip, pageHead, urlOf } from "../lib/seo";
import { SITE } from "../lib/site";

// A day's page and a year's page share an address shape: /moon/1996-03-10 and /moon/2027.
type Near = { key: string; name: string; percent: number };

type DayData = {
	kind: "day";
	key: string;
	day: Day;
	past: boolean;
	phase: MoonPhase;
	percent: number;
	age: number;
	previousNew: string;
	nextNew: string;
	previousFull: string;
	nextFull: string;
	returns: { key: string; name: string; percent: number; years: number }[];
	before: Near | null;
	after: Near | null;
};

type YearData = {
	kind: "year";
	year: number;
	months: { month: number; events: { at: string; label: string }[] }[];
};

const near = (day: Day | null): Near | null => {
	if (!day) return null;
	const phase = moonPhase(noonOf(day));
	return { key: dayKey(day), name: phase.name, percent: Math.round(phase.lit * 100) };
};

function dayData(day: Day): DayData {
	const facts = factsFor(day);
	return {
		kind: "day",
		key: dayKey(day),
		day,
		// "was" or "will be" is read once where the page is first made and travels with its data.
		past: Date.now() > noonOf(day).getTime(),
		phase: facts.phase,
		percent: facts.percent,
		age: facts.age,
		previousNew: facts.previousNew.toISOString(),
		nextNew: facts.nextNew.toISOString(),
		previousFull: facts.previousFull.toISOString(),
		nextFull: facts.nextFull.toISOString(),
		returns: returns(day).map((row) => ({ key: dayKey(row.day), name: row.phase.name, percent: row.percent, years: row.years })),
		before: near(shiftDay(day, -1)),
		after: near(shiftDay(day, 1)),
	};
}

function yearData(year: number): YearData {
	return {
		kind: "year",
		year,
		months: monthsOfYear(year).map((group) => ({
			month: group.month,
			events: group.events.map((event) => ({ at: event.at.toISOString(), label: event.label })),
		})),
	};
}

export const Route = createFileRoute("/moon/$date")({
	loader: ({ params }): DayData | YearData => {
		const year = parseYear(params.date);
		if (year !== null) return yearData(year);
		const day = parseDay(params.date);
		if (!day) throw notFound();
		return dayData(day);
	},
	head: ({ loaderData }) => {
		if (!loaderData) return {};
		if (loaderData.kind === "year") {
			const { year } = loaderData;
			return pageHead({
				title: `Moon phases in ${year}: new moon and full moon dates`,
				description: `Every new moon, first quarter, full moon and last quarter of ${year}, with the date and time in UTC, and the traditional name of each full moon.`,
				path: `/moon/${year}`,
				jsonLd: [breadcrumbNode([{ name: "Moon by date", path: "/moon" }, { name: `Moon phases ${year}`, path: `/moon/${year}` }])],
			});
		}
		const name = loaderData.phase.name.toLowerCase();
		const when = mediumDate(loaderData.day);
		return pageHead({
			title: `Moon phase on ${when}: ${name}, ${loaderData.percent}% lit`,
			bare: true,
			description: clip(
				`On ${longDate(loaderData.day)} the moon ${loaderData.past ? "was" : "will be"} ${phaseSentence(loaderData.phase)}, ${loaderData.percent}% lit. See it drawn, the phases around it and when it comes back, or put it on a poster.`,
			),
			path: `/moon/${loaderData.key}`,
			image: {
				url: `${SITE.origin}/og/moon/${loaderData.key}.png`,
				width: 1200,
				height: 630,
				alt: `The moon on ${when}: ${name}, ${loaderData.percent}% lit.`,
			},
			jsonLd: [breadcrumbNode([{ name: "Moon by date", path: "/moon" }, { name: when, path: `/moon/${loaderData.key}` }])],
		});
	},
	component: MoonPage,
});

function MoonPage() {
	const data = Route.useLoaderData();
	return data.kind === "year" ? <YearPage data={data} /> : <DayPage data={data} />;
}

/** The day a moment falls on, as a page address, when that day is one the site has a page for. */
function keyOf(iso: string): string | null {
	const key = dayKey(dayOf(new Date(iso)));
	return parseDay(key) ? key : null;
}

function DayLink({ iso, children }: { iso: string; children: React.ReactNode }) {
	const key = keyOf(iso);
	return key ? (
		<Link to="/moon/$date" params={{ date: key }} className="link-draw inline-flex min-h-8 items-center">
			{children}
		</Link>
	) : (
		<span>{children}</span>
	);
}

// What is made for a date: the same four things the front page leads with.
const KEEPSAKES = [
	{ slug: "birthday-moon-poster", label: "Poster" },
	{ slug: "birthday-moon-mug", label: "Mug" },
	{ slug: "birthday-moon-tee", label: "Tee" },
	{ slug: "birthday-moon-candle", label: "Candle" },
] as const;

function DayPage({ data }: { data: DayData }) {
	const when = mediumDate(data.day);
	const long = longDate(data.day);
	const url = urlOf(`/moon/${data.key}`);
	const sentence = phaseSentence(data.phase);
	return (
		<>
			{/* z-10: the sky's stars are clipped to their own box, but a later section would paint over anything that hangs out of it. */}
			<Sky aria-labelledby="moon-title" className="z-10">
				<div data-enter className="wrap grid items-center gap-x-8 gap-y-10 py-12 lg:grid-cols-12 lg:py-16">
					<div className="flex flex-col items-start gap-5 lg:col-span-7">
						<p className="t-small t-muted m-0">
							<Link to="/moon" className="link-draw">
								Moon by date
							</Link>
						</p>
						<h1 id="moon-title" className="t-display">
							<SplitWords text={`The moon on ${when}`} />
						</h1>
						<p className="t-title m-0">
							{data.phase.name}, {data.percent}% lit
						</p>
						<p className="t-lead t-muted max-w-[46ch]">
							On {long} the moon {data.past ? "was" : "will be"} {sentence}, {data.percent}% lit and {data.age} days old, counting from the last new moon.
						</p>
						<div className="flex flex-wrap items-center gap-x-6 gap-y-3">
							<Button asChild size="lg" variant="secondary" className="btn-shine h-12 px-6 text-base">
								<Link to="/products/$slug" params={{ slug: "birthday-moon-poster" }} search={{ date: data.key } as never}>
									Put this moon on a poster
								</Link>
							</Button>
							<ShareMoon url={url} title={`The moon on ${when}`} text={`The moon on ${when}: ${data.phase.name.toLowerCase()}, ${data.percent}% lit.`} variant="ghost" />
						</div>
					</div>
					<div className="lg:col-span-5">
						{/* w-fit: the halo is drawn round this box, so the box has to be as wide as the moon. */}
						<div className="moon-stage mx-auto w-fit">
							<SweepMoon
								angle={data.phase.angle}
								label={`The moon on ${long}: ${data.phase.name}, ${data.percent}% lit`}
								className="mx-auto size-[min(78vw,22rem)]"
							/>
						</div>
					</div>
				</div>
			</Sky>

			<Reveal>
				<section aria-labelledby="facts-title" className="wrap pt-16">
					<div className="grid gap-x-6 gap-y-8 lg:grid-cols-12">
						<h2 id="facts-title" className="t-title lg:col-span-4">
							The moon that day
						</h2>
						<dl className="t-lead m-0 grid max-w-xl grid-cols-[auto_1fr] gap-x-8 gap-y-3 lg:col-span-8">
							<dt className="t-muted">Phase</dt>
							<dd className="m-0 text-right">{data.phase.name}</dd>
							<dt className="t-muted">Lit</dt>
							<dd className="m-0 text-right">{data.percent}%</dd>
							<dt className="t-muted">Age</dt>
							<dd className="m-0 text-right">{data.age} days</dd>
							<dt className="t-muted">Last new moon</dt>
							<dd className="m-0 text-right">
								<DayLink iso={data.previousNew}>{stampOf(new Date(data.previousNew))}</DayLink>
							</dd>
							<dt className="t-muted">Last full moon</dt>
							<dd className="m-0 text-right">
								<DayLink iso={data.previousFull}>{stampOf(new Date(data.previousFull))}</DayLink>
							</dd>
							<dt className="t-muted">Next new moon</dt>
							<dd className="m-0 text-right">
								<DayLink iso={data.nextNew}>{stampOf(new Date(data.nextNew))}</DayLink>
							</dd>
							<dt className="t-muted">Next full moon</dt>
							<dd className="m-0 text-right">
								<DayLink iso={data.nextFull}>{stampOf(new Date(data.nextFull))}</DayLink>
							</dd>
						</dl>
					</div>
					<nav aria-label="Neighboring days" className="mt-10 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
						{data.before ? (
							<Link to="/moon/$date" params={{ date: data.before.key }} className="link-draw inline-flex min-h-11 items-center">
								{"← "}
								{shortDate(parseDay(data.before.key)!)} · {data.before.name}, {data.before.percent}%
							</Link>
						) : (
							<span />
						)}
						{data.after ? (
							<Link to="/moon/$date" params={{ date: data.after.key }} className="link-draw inline-flex min-h-11 items-center">
								{shortDate(parseDay(data.after.key)!)} · {data.after.name}, {data.after.percent}%{" →"}
							</Link>
						) : null}
					</nav>
				</section>
			</Reveal>

			{data.returns.length > 0 ? (
				<Reveal>
				<section aria-labelledby="returns-title" className="wrap pt-16">
						<div className="grid gap-x-6 gap-y-8 lg:grid-cols-12">
							<div className="flex flex-col gap-3 lg:col-span-4">
								<h2 id="returns-title" className="t-title">
									The moon comes back
								</h2>
								<p className="t-muted measure">
									The moon returns to nearly the same phase on the same date every 19 years, give or take a day. This is how it looked on {data.day.month === 2 && data.day.day === 29 ? "February 29" : `${MONTHS[data.day.month - 1]} ${data.day.day}`} in other years.
								</p>
							</div>
							<table className="t-lead m-0 w-full max-w-xl border-collapse lg:col-span-8">
								<thead className="sr-only">
									<tr>
										<th scope="col">Date</th>
										<th scope="col">Moon</th>
									</tr>
								</thead>
								<tbody>
									{data.returns.map((row) => (
										<tr key={row.key} className="border-t border-border">
											<th scope="row" className="py-3 text-left font-normal">
												<Link to="/moon/$date" params={{ date: row.key }} className="link-draw inline-flex min-h-8 items-center">
													{mediumDate(parseDay(row.key)!)}
												</Link>
											</th>
											<td className="py-3 text-right t-muted">
												{row.name}, {row.percent}%
											</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
					</section>
				</Reveal>
				) : null}

			<Reveal>
				<section aria-labelledby="keep-title" className="wrap py-16">
					<h2 id="keep-title" className="t-title mb-3">
						Keep this moon
					</h2>
					<p className="t-lead t-muted mb-10 max-w-[52ch]">
						Made once you order it, with the moon of {when} and the date. Shipping to the United States is included.
					</p>
					<ul className="m-0 grid list-none grid-cols-2 gap-x-4 gap-y-8 p-0 md:gap-x-6 lg:grid-cols-4">
						{KEEPSAKES.map((item) => (
							<li key={item.slug}>
								<Link
									to="/products/$slug"
									params={{ slug: item.slug }}
									search={{ date: data.key } as never}
									className="zoom lift block rounded-xl no-underline"
									aria-label={`${item.label} with the moon of ${when}`}
								>
									<div className="frame aspect-square rounded-xl">
										<img src={`/img/thumbs/${item.slug}.webp`} alt="" width={600} height={600} loading="lazy" />
									</div>
									<p className="pt-3 font-semibold tracking-tight">{item.label}</p>
								</Link>
							</li>
						))}
					</ul>
					<p className="t-small t-muted mt-6">
						Pictured with March 10, 1996.{" "}
						<Link to="/collections/$label" params={{ label: "birthday" }} className="link-draw">
							See everything made for a date
						</Link>
					</p>
				</section>
			</Reveal>

			<Reveal>
				<section aria-labelledby="how-title" className="bg-secondary">
					<div className="wrap grid gap-x-6 gap-y-6 py-16 lg:grid-cols-12">
						<h2 id="how-title" className="t-title lg:col-span-4">
							How this is worked out
						</h2>
						<div className="flex flex-col gap-4 lg:col-span-8">
							<p className="t-muted measure">
								The phase comes from the moon's position, using the method in Jean Meeus's Astronomical Algorithms. Checked against the new and full moons of five eclipses between 2025 and 2027, it matched to within 15 minutes. It is exact enough for any day from {FIRST_YEAR} to {LAST_YEAR}.
							</p>
							<p className="t-muted measure">
								A day means 12:00 UTC on that date, so in your time zone a phase can fall a day either side. The moon is shown as seen from the northern hemisphere; in the southern hemisphere the lit side is the other way round.
							</p>
						</div>
					</div>
				</section>
			</Reveal>
		</>
	);
}

// Products made for one year's moon, shown on that year's page.
const YEAR_PRODUCTS: Record<number, { slug: string; label: string }[]> = {
	2027: [
		{ slug: "moon-calendar-2027", label: "2027 moon calendar, wall" },
		{ slug: "moon-calendar-desk-mat-2027", label: "2027 moon calendar desk mat" },
		{ slug: "full-moons-2027-poster", label: "Full moons of 2027 poster" },
	],
};

function YearPage({ data }: { data: YearData }) {
	const products = YEAR_PRODUCTS[data.year];
	return (
		<>
			<Reveal>
				<section aria-labelledby="year-title" className="wrap pb-6 pt-12 md:pt-16">
					<p className="t-small t-muted mb-3">
						<Link to="/moon" className="link-draw">
							Moon by date
						</Link>
					</p>
					<h1 id="year-title" className="t-display mb-5">
						Moon phases in {data.year}
					</h1>
					<p className="t-lead t-muted max-w-[52ch]">
						Every new moon, first quarter, full moon and last quarter of {data.year}, with the date and time in UTC. Each full moon has the name its month has had in the almanacs; a second full moon in one month is a blue moon.
					</p>
				</section>
			</Reveal>

			<Reveal>
				<section aria-label={`Phases by month, ${data.year}`} className="wrap py-10">
					<div className="grid gap-x-8 gap-y-10 md:grid-cols-2 lg:grid-cols-3">
						{data.months.map((group) => (
							<div key={group.month}>
								<h2 id={`month-${group.month}`} className="t-h3 mb-2">
									{MONTHS[group.month]}
								</h2>
								<table aria-labelledby={`month-${group.month}`} className="t-small w-full border-collapse">
									<thead className="sr-only">
										<tr>
											<th scope="col">Phase</th>
											<th scope="col">Date and time</th>
										</tr>
									</thead>
									<tbody>
										{group.events.map((event) => (
											<tr key={event.at} className="border-t border-border">
												<th scope="row" className="py-2 pr-3 text-left font-normal">
													{event.label}
												</th>
												<td className="py-2 text-right">
													<DayLink iso={event.at}>{stampOf(new Date(event.at))}</DayLink>
												</td>
											</tr>
										))}
									</tbody>
								</table>
							</div>
						))}
					</div>
				</section>
			</Reveal>

			<Reveal>
				<section aria-labelledby="year-keep-title" className="wrap pb-16 pt-6">
					<h2 id="year-keep-title" className="t-title mb-3">
						{products ? `The ${data.year} moon, on something` : "Any day's moon, on something"}
					</h2>
					{products ? (
						<ul className="m-0 mt-8 grid list-none grid-cols-2 gap-x-4 gap-y-8 p-0 md:gap-x-6 lg:grid-cols-4">
							{products.map((item) => (
								<li key={item.slug}>
									<Link to="/products/$slug" params={{ slug: item.slug }} className="zoom lift block rounded-xl no-underline">
										<div className="frame aspect-square rounded-xl">
											<img src={`/img/thumbs/${item.slug}.webp`} alt="" width={600} height={600} loading="lazy" />
										</div>
										<p className="pt-3 font-semibold tracking-tight">{item.label}</p>
									</Link>
								</li>
							))}
						</ul>
					) : (
						<p className="t-lead t-muted max-w-[52ch]">
							Pick a birthday or any day and we make that day's moon on a poster, a mug, a tee and more.{" "}
							<Link to="/collections/$label" params={{ label: "birthday" }} className="link-draw">
								See what is made for a date
							</Link>
						</p>
					)}
					<nav aria-label="Other years" className="mt-10 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
						{data.year > FIRST_YEAR ? (
							<Link to="/moon/$date" params={{ date: String(data.year - 1) }} className="link-draw inline-flex min-h-11 items-center">
								{"← "}
								{data.year - 1}
							</Link>
						) : (
							<span />
						)}
						{data.year < LAST_YEAR ? (
							<Link to="/moon/$date" params={{ date: String(data.year + 1) }} className="link-draw inline-flex min-h-11 items-center">
								{data.year + 1}
								{" →"}
							</Link>
						) : null}
					</nav>
				</section>
			</Reveal>
		</>
	);
}
