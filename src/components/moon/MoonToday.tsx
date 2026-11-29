import { animate, useMotionValue, useMotionValueEvent, useReducedMotion } from "framer-motion";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { elongation, moonPhase, nextPhaseAt } from "#/lib/moon";
import { AnimatedNumber } from "../ui/animated-number";
import { Button } from "../ui/button";
import { DatePicker } from "../ui/date-picker";
import { MoonDisc } from "./MoonDisc";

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
	useEffect(() => {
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
	}, [date, angle, reduced]);

	const percent = Math.round(phase.lit * 100);
	const today = new Date();
	const isToday = date.toDateString() === today.toDateString();

	return (
		<div className="grid gap-8 lg:justify-items-start">
			<MoonDisc
				angle={drawn}
				lit="var(--moon)"
				shadow="var(--deep-raised)"
				ring="var(--moon-muted)"
				ringWidth={0.5}
				label={`The moon on ${longDate.format(date)}: ${phase.name}, ${percent}% lit`}
				className="size-[min(78vw,24rem)] drop-shadow-[0_0_60px_rgba(239,232,210,0.12)]"
			/>

			<div className="flex w-full flex-col gap-6">
				<div aria-live="polite" aria-atomic="true" className="flex flex-col gap-1">
					<p className="t-small t-muted">
						{isToday ? "Tonight, " : ""}
						{longDate.format(date)}
					</p>
					<p className="t-title">
						{phase.name}
					</p>
					<p className="t-lead">
						<AnimatedNumber value={percent} suffix="%" /> lit
					</p>
				</div>

				<div className="flex flex-wrap items-center gap-2">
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
						value={date}
						onChange={(picked) => {
							if (picked) setDate(noonOf(picked));
						}}
						placeholder="Pick a date"
						// Shrinks on a phone so Previous, the date and Next stay on one row.
						className="min-w-40 flex-1 sm:flex-none"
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
						className="h-11 px-4 text-base aria-disabled:cursor-default aria-disabled:opacity-50"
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

				<dl className="t-small grid grid-cols-2 gap-x-6 gap-y-1 max-w-sm">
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
				<p className="t-small t-muted">Seen from the northern hemisphere. Times are in your time zone.</p>
			</div>
		</div>
	);
}
