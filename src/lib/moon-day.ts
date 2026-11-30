// Facts about the moon on one day, for the pages at /moon/<date> and /moon/<year>.
//
// No clock and no DOM: a page's facts are a function of its address alone, so the server's HTML and the
// browser's first render agree, and scripts/seo.mjs can check them. Like the shop's goods, a day means the
// moon at 12:00 UTC on that date (src/lib/birthday-art.ts draws the same).
//
// Written without enums or parameter properties so Node can run it directly.
import { elongation, moonPhase, nextPhaseAt, PHASE_NAMES, type MoonPhase } from "./moon.ts";

export const FIRST_YEAR = 1900;
export const LAST_YEAR = 2100;

const DAY_MS = 86400000;

export type Day = { year: number; month: number; day: number };

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

const two = (n: number) => String(n).padStart(2, "0");

/** "1996-03-10", the form the shop and the page addresses use. */
export function dayKey(day: Day): string {
	return `${day.year}-${two(day.month)}-${two(day.day)}`;
}

/** A real calendar day between FIRST_YEAR and LAST_YEAR written "YYYY-MM-DD", or null. */
export function parseDay(raw: unknown): Day | null {
	if (typeof raw !== "string") return null;
	const found = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
	if (!found) return null;
	const year = Number(found[1]);
	const month = Number(found[2]);
	const day = Number(found[3]);
	if (year < FIRST_YEAR || year > LAST_YEAR) return null;
	const at = new Date(Date.UTC(year, month - 1, day));
	if (at.getUTCFullYear() !== year || at.getUTCMonth() !== month - 1 || at.getUTCDate() !== day) return null;
	return { year, month, day };
}

/** A year written "YYYY" within range, or null. */
export function parseYear(raw: unknown): number | null {
	if (typeof raw !== "string" || !/^\d{4}$/.test(raw)) return null;
	const year = Number(raw);
	return year >= FIRST_YEAR && year <= LAST_YEAR ? year : null;
}

/** The moment the day's moon is drawn for: noon UTC. */
export function noonOf(day: Day): Date {
	return new Date(Date.UTC(day.year, day.month - 1, day.day, 12));
}

/** The day `days` after (or before, if negative) this one, or null outside the supported years. */
export function shiftDay(day: Day, days: number): Day | null {
	const at = new Date(noonOf(day).getTime() + days * DAY_MS);
	const next = { year: at.getUTCFullYear(), month: at.getUTCMonth() + 1, day: at.getUTCDate() };
	return next.year < FIRST_YEAR || next.year > LAST_YEAR ? null : next;
}

/** The calendar day (in UTC) a moment falls on. */
export function dayOf(at: Date): Day {
	return { year: at.getUTCFullYear(), month: at.getUTCMonth() + 1, day: at.getUTCDate() };
}

export function weekdayOf(day: Day): string {
	return WEEKDAYS[new Date(Date.UTC(day.year, day.month - 1, day.day)).getUTCDay()]!;
}

/** "March 10, 1996" */
export function mediumDate(day: Day): string {
	return `${MONTHS[day.month - 1]} ${day.day}, ${day.year}`;
}

/** "Sunday, March 10, 1996" */
export function longDate(day: Day): string {
	return `${weekdayOf(day)}, ${mediumDate(day)}`;
}

/** "Mar 10, 1996" */
export function shortDate(day: Day): string {
	return `${MONTHS_SHORT[day.month - 1]} ${day.day}, ${day.year}`;
}

/** "Mar 10, 12:04 UTC": a moment in the year tables. */
export function stampOf(at: Date): string {
	return `${MONTHS_SHORT[at.getUTCMonth()]} ${at.getUTCDate()}, ${two(at.getUTCHours())}:${two(at.getUTCMinutes())} UTC`;
}

/** "a waning crescent moon", "a full moon": the phase in a sentence. */
export function phaseSentence(phase: MoonPhase): string {
	const name = PHASE_NAMES[phase.index].toLowerCase();
	return phase.index === 0 || phase.index === 4 ? `a ${name}` : `a ${name} moon`;
}

/** The last moment before `from` when the moon's elongation was `target` degrees. */
export function previousPhaseAt(target: number, from: Date): Date {
	// A phase comes at least once in any 30 days, so one lies in the 32 days before `from`.
	let found = nextPhaseAt(target, new Date(from.getTime() - 32 * DAY_MS));
	for (;;) {
		const after = nextPhaseAt(target, new Date(found.getTime() + 20 * DAY_MS));
		if (after.getTime() >= from.getTime()) return found;
		found = after;
	}
}

export type DayFacts = {
	day: Day;
	phase: MoonPhase;
	/** Whole percent of the disc that is lit. */
	percent: number;
	/** Days since the last new moon, to one decimal. */
	age: number;
	previousNew: Date;
	nextNew: Date;
	previousFull: Date;
	nextFull: Date;
};

export function factsFor(day: Day): DayFacts {
	const at = noonOf(day);
	const phase = moonPhase(at);
	const previousNew = previousPhaseAt(0, at);
	return {
		day,
		phase,
		percent: Math.round(phase.lit * 100),
		age: Math.round(((at.getTime() - previousNew.getTime()) / DAY_MS) * 10) / 10,
		previousNew,
		nextNew: nextPhaseAt(0, at),
		previousFull: previousPhaseAt(180, at),
		nextFull: nextPhaseAt(180, at),
	};
}

/**
 * The same calendar date in years 19 and 38 either side. The moon comes back to nearly the same phase on a
 * date every 19 years (235 months of the moon fill 6,939.7 days, and 19 years are 6,939 or 6,940), give or
 * take about a day. A February 29 has no such date in a year that isn't a leap year, so it has no row there.
 */
export function returns(day: Day): { day: Day; phase: MoonPhase; percent: number; years: number }[] {
	const rows: { day: Day; phase: MoonPhase; percent: number; years: number }[] = [];
	for (const years of [-38, -19, 19, 38]) {
		const other = parseDay(`${String(day.year + years).padStart(4, "0")}-${two(day.month)}-${two(day.day)}`);
		if (!other) continue;
		const phase = moonPhase(noonOf(other));
		rows.push({ day: other, phase, percent: Math.round(phase.lit * 100), years });
	}
	return rows;
}

export type PhaseEvent = { at: Date; target: 0 | 90 | 180 | 270; name: "New moon" | "First quarter" | "Full moon" | "Last quarter" };

const MAIN: { target: 0 | 90 | 180 | 270; name: PhaseEvent["name"] }[] = [
	{ target: 0, name: "New moon" },
	{ target: 90, name: "First quarter" },
	{ target: 180, name: "Full moon" },
	{ target: 270, name: "Last quarter" },
];

/** Every new moon, first quarter, full moon and last quarter that falls in the year (UTC), in order. */
export function phasesOfYear(year: number): PhaseEvent[] {
	const end = Date.UTC(year + 1, 0, 1);
	const events: PhaseEvent[] = [];
	let from = new Date(Date.UTC(year, 0, 1) - 60000);
	for (;;) {
		const next = MAIN.map((main) => ({ ...main, at: nextPhaseAt(main.target, from) })).sort((a, b) => a.at.getTime() - b.at.getTime())[0]!;
		if (next.at.getTime() >= end) return events;
		events.push(next);
		from = new Date(next.at.getTime() + 60000);
	}
}

// The names each month's full moon has had in the almanacs for centuries, by calendar month.
const FULL_MOON_NAMES = ["Wolf Moon", "Snow Moon", "Worm Moon", "Pink Moon", "Flower Moon", "Strawberry Moon", "Buck Moon", "Sturgeon Moon", "Corn Moon", "Hunter's Moon", "Beaver Moon", "Cold Moon"] as const;

/** A full moon's traditional name; the second full moon of a calendar month is a blue moon. */
export function fullMoonName(at: Date, earlierInMonth: boolean): string {
	return earlierInMonth ? "Blue Moon" : FULL_MOON_NAMES[at.getUTCMonth()]!;
}

/** The year's phases grouped by month, with the full moons named. */
export function monthsOfYear(year: number): { month: number; events: (PhaseEvent & { label: string })[] }[] {
	const grouped = Array.from({ length: 12 }, (_, month) => ({ month, events: [] as (PhaseEvent & { label: string })[] }));
	const fulls = new Array<number>(12).fill(0);
	for (const event of phasesOfYear(year)) {
		const month = event.at.getUTCMonth();
		let label: string = event.name;
		if (event.target === 180) {
			label = `${event.name} · ${fullMoonName(event.at, (fulls[month] ?? 0) > 0)}`;
			fulls[month] = (fulls[month] ?? 0) + 1;
		}
		grouped[month]!.events.push({ ...event, label });
	}
	return grouped;
}

/** The angle the disc is drawn at for a day: its elongation at noon UTC. */
export function angleOf(day: Day): number {
	return elongation(noonOf(day));
}
