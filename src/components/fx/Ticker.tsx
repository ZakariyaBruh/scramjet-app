import { elongation, nextPhaseAt, PHASE_NAMES } from "#/lib/moon";
import { MoonDisc } from "../moon/MoonDisc";

// The next eight main phases, from `now` on. Written in UTC so the server and the browser agree.
const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

function upcoming(now: number) {
	const from = new Date(now);
	let angle: number = (Math.floor(elongation(from) / 90) + 1) * 90 % 360;
	let cursor = from;
	return Array.from({ length: 8 }, () => {
		const when = nextPhaseAt(angle, cursor);
		const item = { angle, name: PHASE_NAMES[angle / 45], when };
		cursor = new Date(when.getTime() + 86_400_000);
		angle = (angle + 90) % 360;
		return item;
	});
}

// A band that scrolls the coming moons past, pausing under the pointer. The scrolling copy is hidden from
// assistive technology; a plain list says the same thing once.
export function Ticker({ now }: { now: number }) {
	const events = upcoming(now);
	const row = (
		<ul className="m-0 flex shrink-0 list-none items-center gap-10 p-0 pr-10">
			{events.map((event) => (
				<li key={event.when.getTime()} className="t-small flex items-center gap-3 whitespace-nowrap text-[var(--moon)]">
					<MoonDisc angle={event.angle} size={22} lit="var(--moon)" shadow="var(--deep-raised)" ring="var(--moon-muted)" ringWidth={3} />
					<span className="font-medium">{event.name}</span>
					<span className="text-[var(--moon-muted)]">{day.format(event.when)}</span>
				</li>
			))}
			<li className="t-small whitespace-nowrap text-[var(--moon-muted)]">Dates in UTC</li>
		</ul>
	);
	return (
		<div className="night overflow-hidden border-y border-white/10 py-3" role="group" aria-label="The next moons">
			<ul className="sr-only">
				{events.map((event) => (
					<li key={event.when.getTime()}>
						{event.name}, {day.format(event.when)} UTC
					</li>
				))}
			</ul>
			<div className="ticker" aria-hidden="true">
				{row}
				{row}
			</div>
		</div>
	);
}
