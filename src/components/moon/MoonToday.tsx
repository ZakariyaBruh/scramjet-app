import { animate, useMotionValue, useMotionValueEvent, useReducedMotion } from "framer-motion";
import { Link } from "@tanstack/react-router";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { elongation, moonPhase, nextPhaseAt, phaseAt } from "#/lib/moon";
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

// What a visitor can put the chosen date on, one tap away, with the date already filled in.
const GIFTS = [
	{ slug: "birthday-moon-poster", label: "Poster" },
	{ slug: "birthday-moon-mug", label: "Mug" },
	{ slug: "birthday-moon-tee", label: "Tee" },
	{ slug: "birthday-moon-candle", label: "Candle" },
] as const;

// A date as the shop writes it ("1996-03-10"): the day the visitor sees, in their own time zone.
const isoOf = (day: Date) => `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;

// A picked date means that day at noon; "now" is the current moment.
function noonOf(day: Date): Date {
	return new Date(day.getFullYear(), day.getMonth(), day.getDate(), 12);
}

function addDays(date: Date, days: number): Date {
	return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, 12);
}

// The moon for a date the visitor chooses, drawn with the same geometry as the printed goods.
export function MoonToday({ now }: { now: number }) {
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

	return (
		// On a phone the moon is small and sits beside its readout, so the date to pick is on the first screen, not two screens down.
		// From `sm` up the moon is large and the readout and the controls stand under it.
		<div id="your-moon" className="grid grid-cols-[auto_1fr] items-center gap-x-5 gap-y-5 sm:grid-cols-1 sm:items-stretch sm:gap-8 lg:justify-items-start">
			<div className="moon-stage justify-self-center lg:justify-self-start">
				<MoonDisc
					angle={drawn}
					lit="var(--moon)"
					shadow="var(--deep-raised)"
					ring="var(--moon-muted)"
					ringWidth={0.5}
					label={`The moon on ${longDate.format(date)}: ${phase.name}, ${Math.round(phase.lit * 100)}% lit`}
					className="size-[min(34vw,8rem)] sm:size-[min(78vw,24rem)] lg:size-[clamp(12rem,calc(100svh-24rem),24rem)]"
				/>
			</div>

			{/* Below `sm` this wrapper has no box of its own: its parts are cells of the grid above, the readout beside the moon. */}
			<div className="contents sm:flex sm:w-full sm:flex-col sm:gap-6">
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

				{shownDay.getFullYear() >= 1900 && shownDay.getFullYear() <= 2100 ? (
					<div className="col-span-2 flex w-full flex-col gap-3 sm:col-span-1">
						<p className="m-0 font-medium">Put {shortDate.format(date)} on:</p>
						<ul className="m-0 grid w-full max-w-[28rem] list-none grid-cols-4 gap-2 p-0">
							{GIFTS.map((gift) => (
								<li key={gift.slug}>
									<Link
										to="/products/$slug"
										params={{ slug: gift.slug }}
										search={{ date: isoOf(shownDay) } as never}
										className="flex min-h-11 flex-col items-center gap-1 rounded-lg bg-secondary p-2 text-secondary-foreground text-sm font-medium transition-[background-color] hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_8%)]"
									>
										<img src={`/img/thumbs/${gift.slug}.webp`} alt="" width={64} height={64} className="size-14 rounded-md" />
										{gift.label}
									</Link>
								</li>
							))}
						</ul>
						{/* The address is the day's own page, whose preview shows this moon. */}
						<ShareMoon
							url={`${SITE.origin}/moon/${isoOf(shownDay)}`}
							title={`The moon on ${longDate.format(date)}`}
							text={`The moon on ${longDate.format(date)}: ${phase.name.toLowerCase()}, ${Math.round(phase.lit * 100)}% lit.`}
							variant="secondary"
							className="h-11 px-4 text-base"
						/>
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
