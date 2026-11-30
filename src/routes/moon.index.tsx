import { createFileRoute, Link } from "@tanstack/react-router";
import { Sky } from "../components/fx/Sky";
import { DateLookup } from "../components/moon/DateLookup";
import { SweepMoon } from "../components/moon/SweepMoon";
import { Reveal } from "../components/fx/Reveal";
import { SplitWords } from "../components/fx/SplitWords";
import { dayKey, dayOf, FIRST_YEAR, LAST_YEAR, factsFor, mediumDate, parseDay } from "../lib/moon-day.ts";
import { breadcrumbNode, pageHead } from "../lib/seo";

// Days people look up, with what happened on them. A solar eclipse needs a new moon, so those two are a check.
const FAMOUS = [
	{ date: "1968-12-24", label: "Apollo 8 photographs the earth rising over the moon" },
	{ date: "1969-07-20", label: "Apollo 11 lands on the moon" },
	{ date: "1972-12-11", label: "Apollo 17, the last crewed landing, touches down" },
	{ date: "2017-08-21", label: "Total solar eclipse across the United States" },
	{ date: "2024-04-08", label: "Total solar eclipse across North America" },
] as const;

const YEARS = [2026, 2027, 2028] as const;

export const Route = createFileRoute("/moon/")({
	// Read once where the page is first made, so the server's HTML and the browser's first render agree.
	loader: () => ({ now: Date.now() }),
	head: () =>
		pageHead({
			title: `Moon phase on any date, ${FIRST_YEAR} to ${LAST_YEAR}`,
			description: "Pick a date and see the moon as it looked: its phase, how much of it was lit and how old it was. Worked out for any day from 1900 to 2100.",
			path: "/moon",
			jsonLd: [breadcrumbNode([{ name: "Moon by date", path: "/moon" }])],
		}),
	component: MoonIndex,
});

function MoonIndex() {
	const { now } = Route.useLoaderData();
	const today = dayOf(new Date(now));
	const todayFacts = factsFor(today);
	return (
		<>
			{/* z-10: the date picker hangs out of the hero over the next section. */}
			<Sky aria-labelledby="lookup-title" className="z-10">
				<div data-enter className="wrap grid items-center gap-x-8 gap-y-10 py-12 lg:grid-cols-12 lg:py-16">
					<div className="flex flex-col items-start gap-6 lg:col-span-7">
						<h1 id="lookup-title" className="t-display">
							<SplitWords text="The moon on any date" />
						</h1>
						<p className="t-lead t-muted max-w-[46ch]">
							Pick a day from {FIRST_YEAR} to {LAST_YEAR} and see how the moon looked: its phase, how much of it was lit and how old it was. A birthday, an anniversary, any day.
						</p>
						<DateLookup />
						<p className="t-small t-muted m-0">
							Today, {mediumDate(today)}:{" "}
							<Link to="/moon/$date" params={{ date: dayKey(today) }} className="link-draw">
								{todayFacts.phase.name.toLowerCase()}, {todayFacts.percent}% lit
							</Link>
						</p>
					</div>
					<div className="lg:col-span-5">
						{/* w-fit: the halo is drawn round this box, so the box has to be as wide as the moon. */}
						<div className="moon-stage mx-auto w-fit">
							<SweepMoon
								angle={todayFacts.phase.angle}
								label={`The moon today: ${todayFacts.phase.name}, ${todayFacts.percent}% lit`}
								className="mx-auto size-[min(70vw,20rem)]"
							/>
						</div>
					</div>
				</div>
			</Sky>

			<Reveal>
				<section aria-labelledby="years-title" className="wrap pt-16">
					<div className="grid gap-x-6 gap-y-6 lg:grid-cols-12">
						<h2 id="years-title" className="t-title lg:col-span-4">
							Phases by year
						</h2>
						<div className="flex flex-col gap-4 lg:col-span-8">
							<p className="t-muted measure">Every new moon, first quarter, full moon and last quarter of a year, with the date and time in UTC.</p>
							<ul className="m-0 flex list-none flex-wrap gap-x-8 gap-y-2 p-0 t-lead">
								{YEARS.map((year) => (
									<li key={year}>
										<Link to="/moon/$date" params={{ date: String(year) }} className="link-draw inline-flex min-h-11 items-center">
											Moon phases in {year}
										</Link>
									</li>
								))}
							</ul>
						</div>
					</div>
				</section>
			</Reveal>

			<Reveal>
				<section aria-labelledby="famous-title" className="wrap py-16">
					<div className="grid gap-x-6 gap-y-6 lg:grid-cols-12">
						<div className="flex flex-col gap-3 lg:col-span-4">
							<h2 id="famous-title" className="t-title">
								Days people look up
							</h2>
							<p className="t-muted measure">A solar eclipse can only happen at a new moon, and both eclipses here fall on one.</p>
						</div>
						<ul className="t-lead m-0 grid list-none gap-0 p-0 lg:col-span-8">
							{FAMOUS.map((entry) => {
								const day = parseDay(entry.date)!;
								const facts = factsFor(day);
								return (
									<li key={entry.date} className="border-t border-border py-4">
										<Link to="/moon/$date" params={{ date: entry.date }} className="link-draw inline-flex min-h-8 items-center font-medium">
											{mediumDate(day)}
										</Link>
										<span className="t-muted">
											{" · "}
											{entry.label}: {facts.phase.name.toLowerCase()}, {facts.percent}% lit
										</span>
									</li>
								);
							})}
						</ul>
					</div>
				</section>
			</Reveal>

			<Reveal>
				<section aria-labelledby="keep-index-title" className="bg-secondary">
					<div className="wrap grid gap-x-6 gap-y-6 py-16 lg:grid-cols-12">
						<h2 id="keep-index-title" className="t-title lg:col-span-4">
							Keep a day's moon
						</h2>
						<div className="flex flex-col items-start gap-4 lg:col-span-8">
							<p className="t-lead t-muted measure">
								Moonday makes any date's moon, with the date, on a poster, a mug, a tee, a candle and more. It is made once you order it, and shipping to the United States is included.
							</p>
							<Link to="/collections/$label" params={{ label: "birthday" }} className="link-draw inline-flex min-h-11 items-center text-base">
								See what is made for a date
							</Link>
						</div>
					</div>
				</section>
			</Reveal>
		</>
	);
}
