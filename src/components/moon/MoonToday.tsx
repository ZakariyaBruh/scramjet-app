import { animate, useMotionValue, useMotionValueEvent, useReducedMotion } from "framer-motion";
import { Link } from "@tanstack/react-router";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { elongation, moonPhase, nextPhaseAt, phaseAt } from "#/lib/moon";
import { previousPhaseAt } from "#/lib/moon-day";
import { SITE } from "#/lib/site";
import { AnimatedNumber } from "../ui/animated-number";
import { Button } from "../ui/button";
import { DatePicker } from "../ui/date-picker";
import { MoonDisc } from "./MoonDisc";
import { ShareMoon } from "./ShareMoon";

// Dates are written in the visitor's time zone. The server doesn't know it, so until the page
// has mounted they are written in UTC, the same on the server and in the browser's first render,
// and then rewritten in local time. (A text that differs between the two can't be hydrated.)
function formats(local: boolean) {
	const timeZone = local ? undefined : "UTC";
	return {
		long: new Intl.DateTimeFormat("en-US", {
			weekday: "long",
			month: "long",
			day: "numeric",
			year: "numeric",
			timeZone,
		}),
		short: new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone }),
	};
}

// The one thing the date is offered on first: the poster, drawn for the day the visitor chose. Then the other
// things it goes on, one tap away with the date already filled in.
const POSTER = "birthday-moon-poster";
const OTHERS = [
	{ slug: "birthday-moon-mug", label: "mug" },
	{ slug: "birthday-moon-tee", label: "tee" },
	{ slug: "birthday-moon-candle", label: "candle" },
] as const;

// A date as the shop writes it ("1996-03-10"): the day the visitor sees, in their own time zone.
const isoOf = (day: Date) => `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;

// How old the moon is on the day shown, counted from the last new moon, in the words a person would use for it. The day
// pages (/moon/<date>) give the same figure to a tenth of a day.
function ageText(days: number): string {
	const whole = Math.round(days);
	if (whole <= 0) return "Under a day old";
	if (whole === 1) return "About a day old";
	if (whole >= 30) return "Almost 30 days old";
	return `About ${whole} days old`;
}

// A picked date means that day at noon; "now" is the current moment.
function noonOf(day: Date): Date {
	return new Date(day.getFullYear(), day.getMonth(), day.getDate(), 12);
}

function addDays(date: Date, days: number): Date {
	return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, 12);
}

// The moon for a date the visitor chooses, drawn with the same geometry as the printed goods.
export function MoonToday({ now, posterPrice }: { now: number; posterPrice: string | null }) {
	const [date, setDate] = useState<Date>(() => new Date(now));
	const [local, setLocal] = useState(false);
	const { long: longDate, short: shortDate } = useMemo(() => formats(local), [local]);
	// Once mounted, the time is the browser's own, and dates are written in its time zone.
	useEffect(() => {
		setLocal(true);
		setDate(new Date());
	}, []);
	const reduced = useReducedMotion();
	const phase = useMemo(() => moonPhase(date), [date]);
	const next = useMemo(
		() => ({ fresh: nextPhaseAt(0, date), full: nextPhaseAt(180, date) }),
		[date],
	);
	const age = useMemo(() => (date.getTime() - previousPhaseAt(0, date).getTime()) / 86400000, [date]);

	// The drawn angle follows the chosen date, taking the short way round the cycle.
	const angle = useMotionValue(phase.angle);
	const [drawn, setDrawn] = useState(phase.angle);
	useMotionValueEvent(angle, "change", (value) => setDrawn(value));

	// On arrival the moon runs through a whole cycle and settles on today's phase, the readout counting
	// along. (The first paint is the server's, hidden by the hero's entrance, so the jump back to new
	// moon is never seen.) With "reduce motion" on it simply starts in place.
	const [introDone, setIntroDone] = useState(false);
	useLayoutEffect(() => {
		if (reduced) {
			setIntroDone(true);
			return;
		}
		const target = angle.get();
		angle.jump(target - 340);
		const controls = animate(angle, target, {
			duration: 2.8,
			ease: [0.22, 1, 0.36, 1],
			onComplete: () => setIntroDone(true),
		});
		return () => controls.stop();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	useEffect(() => {
		if (!introDone) return;
		const target = elongation(date);
		const from = angle.get();
		const delta = ((target - from + 540) % 360) - 180;
		// A spring, not a fixed curve: stepping day after day interrupts the
		// motion mid-way, and a spring carries its speed into the next step.
		// It settles in about 300ms, so stepping never waits on the animation.
		const controls = animate(
			angle,
			from + delta,
			reduced ? { duration: 0 } : { type: "spring", visualDuration: 0.3, bounce: 0 },
		);
		return () => controls.stop();
	}, [date, angle, reduced, introDone]);

	// While the intro runs, the readout follows the moon; afterwards it follows the date.
	const shown = introDone ? phase : phaseAt(drawn);
	const percent = Math.round(shown.lit * 100);
	const today = new Date();
	const isToday = date.toDateString() === today.toDateString();
	// The day the picker and the links show. The server reads the calendar in UTC, so until the page has mounted
	// so does the browser: a visitor whose local date is already another day would otherwise see the picker's
	// text differ from the server's, and React would draw the whole page again.
	const shownDay = useMemo(
		() => (local ? date : new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())),
		[local, date],
	);

	// The poster for the day shown, drawn with the same code that makes the print file, so what the visitor sees is what
	// would be made. The drawing (and the lettering it carries) is loaded once the page is up, not with it, and the
	// last poster stays on show while the next one is drawn. Only after mount, when the day is the visitor's own.
	const inRange = shownDay.getFullYear() >= 1900 && shownDay.getFullYear() <= 2100;
	const posterDay = local && inRange ? isoOf(shownDay) : null;
	const [poster, setPoster] = useState<{ day: string; src: string } | null>(null);
	useEffect(() => {
		if (!posterDay) return;
		let current = true;
		void import("../../lib/birthday-art.ts").then((art) => {
			const made = art.birthdayArt("poster-12x18", posterDay, null);
			if (current && made) setPoster({ day: posterDay, src: art.svgDataUrl(made.svg) });
		});
		return () => {
			current = false;
		};
	}, [posterDay]);

	return (
		// On a phone the moon is small and sits beside its readout, so the date to pick is on the first screen, not two screens down.
		// From `sm` up the moon is large and the readout and the controls stand under it.
		<div id="your-moon" className="grid grid-cols-[auto_1fr] items-center gap-x-5 gap-y-5 sm:grid-cols-1 sm:items-stretch sm:gap-8 lg:justify-items-start lg:gap-y-6">
			<div className="moon-stage justify-self-center lg:justify-self-start">
				<MoonDisc
					angle={drawn}
					lit="var(--moon)"
					shadow="var(--deep-raised)"
					ring="var(--moon-muted)"
					ringWidth={0.5}
					label={`The moon on ${longDate.format(date)}: ${phase.name}, ${Math.round(phase.lit * 100)}% lit`}
					className="size-[min(34vw,8rem)] sm:size-[min(78vw,24rem)] lg:size-[clamp(11rem,calc(100svh-38rem),20rem)]"
				/>
			</div>

			{/* Below `sm` this wrapper has no box of its own: its parts are cells of the grid above, the readout beside the moon. */}
			<div className="contents sm:flex sm:w-full sm:flex-col sm:gap-6 lg:gap-5">
				<div aria-live={introDone ? "polite" : "off"} aria-atomic="true" className="flex flex-col gap-1">
					<p className="t-small t-muted">
						{isToday ? "Tonight, " : ""}
						{longDate.format(date)}
					</p>
					<p className="t-title max-sm:text-2xl">
						{shown.name}
					</p>
					<p className="t-lead">
						<AnimatedNumber value={percent} suffix="%" /> lit
					</p>
					{/* A moon's age is a size a person can feel (a baby moon, a full month). Held until the arrival cycle has settled so it
					    never counts through numbers that aren't the date's, and its line is kept (a non-breaking space) so nothing shifts. */}
					<p className="t-small t-muted">{introDone ? ageText(age) : "\u00a0"}</p>
				</div>

				<div className="col-span-2 flex flex-wrap items-center gap-2 sm:col-span-1">
					<Button
						type="button"
						variant="secondary"
						size="icon"
						className="size-11"
						aria-label="Previous day"
						onClick={() => setDate((current) => addDays(current, -1))}
					>
						<ChevronLeftIcon />
					</Button>
					<DatePicker
						value={shownDay}
						onChange={(picked) => {
							if (picked) setDate(noonOf(picked));
						}}
						placeholder="Pick a date"
						// Shrinks on a phone so Previous, the date and Next stay on one row.
						className="min-w-36 flex-1 sm:min-w-40 sm:flex-none"
						// Opens below the controls so the readout above keeps showing the moon it names.
						side="bottom"
						yearRange={[1900, 2100]}
					/>
					<Button
						type="button"
						variant="secondary"
						size="icon"
						className="size-11"
						aria-label="Next day"
						onClick={() => setDate((current) => addDays(current, 1))}
					>
						<ChevronRightIcon />
					</Button>
					<Button
						type="button"
						variant="secondary"
						className="h-11 px-3 text-base aria-disabled:cursor-default aria-disabled:opacity-50 sm:px-4"
						// aria-disabled, not disabled: pressing Today on the day itself would otherwise
						// disable the button under the keyboard's focus and drop it to the page.
						aria-disabled={isToday || undefined}
						onClick={() => {
							if (!isToday) setDate(new Date());
						}}
					>
						Today
					</Button>
				</div>

				{inRange ? (
					<div className="col-span-2 flex w-full flex-col gap-2 sm:col-span-1 sm:max-w-[30rem]">
						{/* What the day just shown would be: the poster itself, drawn for it, with its price and one button. The visitor has the
						    answer for free; this is the same moon on their wall, so the next thing on the screen is theirs, not a row of samples. */}
						<div className="zoom flex items-center gap-4 rounded-lg bg-[var(--deep-raised)] p-3 sm:gap-5 sm:p-4">
							<Link
								to="/products/$slug"
								params={{ slug: POSTER }}
								search={{ date: isoOf(shownDay) } as never}
								// The button beside it is the link for the keyboard and for a screen reader; the picture is the same link for a thumb.
								tabIndex={-1}
								aria-hidden="true"
								className="frame block w-[6.25rem] shrink-0 rounded-md bg-[var(--deep)] sm:w-28"
								style={{ aspectRatio: "2 / 3" }}
							>
								{poster ? <img key={poster.day} src={poster.src} alt="" width={3600} height={5400} className="poster-in" /> : null}
							</Link>
							<div className="flex min-w-0 flex-col items-start gap-1.5">
								<p className="m-0 font-medium">{isToday ? "Tonight's moon, on a poster" : "Keep this moon on your wall"}</p>
								<p className="t-small t-muted m-0">
									12 × 18 in{posterPrice ? <> · <span className="font-medium text-[var(--moon)]">{posterPrice}</span></> : null} · US shipping included
								</p>
								<Button asChild variant="secondary" className="btn-shine mt-1.5 h-12 w-full px-5 text-base sm:w-auto">
									<Link
										to="/products/$slug"
										params={{ slug: POSTER }}
										search={{ date: isoOf(shownDay) } as never}
										aria-label={`Get this poster: the moon on ${longDate.format(date)}`}
									>
										Get this poster
									</Link>
								</Button>
							</div>
						</div>
						<div className="flex flex-wrap items-center justify-between gap-x-4">
							{/* A sentence, with a link for each thing: each link is 44px tall (the nav's own link, with the underline under the word). */}
							<p className="t-small m-0">
								<span className="t-muted">Or put it on a </span>
								{OTHERS.map((other, index) => (
									<span key={other.slug}>
										<Link
											to="/products/$slug"
											params={{ slug: other.slug }}
											search={{ date: isoOf(shownDay) } as never}
											className="nav-link -mx-1 px-1 font-normal"
										>
											<span>{other.label}</span>
										</Link>
										<span className="t-muted">{index < OTHERS.length - 2 ? ", " : index === OTHERS.length - 2 ? " or " : "."}</span>
									</span>
								))}
							</p>
							{/* The address is the day's own page, whose preview shows this moon. */}
							<ShareMoon
								url={`${SITE.origin}/moon/${isoOf(shownDay)}`}
								title={`The moon on ${longDate.format(date)}`}
								text={`The moon on ${longDate.format(date)}: ${phase.name.toLowerCase()}, ${Math.round(phase.lit * 100)}% lit.`}
								variant="ghost"
								// On a phone the button is alone on its line: pulled left by its padding so the icon lines up with the text above.
								className="h-11 px-3 text-base max-sm:-ml-3"
							/>
						</div>
					</div>
				) : null}
				<dl className="t-small col-span-2 grid max-w-sm grid-cols-2 gap-x-6 gap-y-1 sm:col-span-1">
					<dt className="t-muted">Next new moon</dt>
					<dd className="m-0 text-right">
						<button
							type="button"
							className="link-draw inline-flex min-h-8 items-center"
							aria-label={`Show the moon on ${shortDate.format(next.fresh)}`}
							onClick={() => setDate(noonOf(next.fresh))}
						>
							{shortDate.format(next.fresh)}
						</button>
					</dd>
					<dt className="t-muted">Next full moon</dt>
					<dd className="m-0 text-right">
						<button
							type="button"
							className="link-draw inline-flex min-h-8 items-center"
							aria-label={`Show the moon on ${shortDate.format(next.full)}`}
							onClick={() => setDate(noonOf(next.full))}
						>
							{shortDate.format(next.full)}
						</button>
					</dd>
				</dl>
				<p className="t-small t-muted col-span-2 sm:col-span-1">Seen from the northern hemisphere. Times are in your time zone.</p>
			</div>
		</div>
	);
}
