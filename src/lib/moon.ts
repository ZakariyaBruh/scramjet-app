// The moon's phase for any moment, without a dependency.
//
// Method: the phase angle series of Jean Meeus, Astronomical Algorithms (2nd ed.),
// chapter 48 (eq. 48.4), with the principal terms of the moon's mean elongation.
// Accurate to well under an hour of the exact phase times, which is far finer than
// a printed calendar or a day-by-day picture needs. Checked against the eclipses
// of 2026-03-03 (full), 2026-08-12, 2027-02-06 and 2027-08-02 (new): see
// scripts/check-moon.mjs.
//
// Written without enums or parameter properties so Node can run it directly.

const RAD = Math.PI / 180;

function wrap(degrees: number): number {
	return ((degrees % 360) + 360) % 360;
}

function sin(degrees: number): number {
	return Math.sin(degrees * RAD);
}

export function julianDay(date: Date): number {
	return date.getTime() / 86400000 + 2440587.5;
}

/**
 * The moon's elongation from the sun as seen from earth, in degrees:
 * 0 at new moon, 90 at first quarter, 180 at full moon, 270 at last quarter.
 */
export function elongation(date: Date): number {
	const T = (julianDay(date) - 2451545.0) / 36525;
	// Mean elongation, sun's mean anomaly, moon's mean anomaly.
	const D = wrap(
		297.8501921 +
			445267.1114034 * T -
			0.0018819 * T * T +
			(T * T * T) / 545868 -
			(T * T * T * T) / 113065000,
	);
	const M = wrap(357.5291092 + 35999.0502909 * T - 0.0001536 * T * T + (T * T * T) / 24490000);
	const Mp = wrap(
		134.9633964 +
			477198.8675055 * T +
			0.0087414 * T * T +
			(T * T * T) / 69699 -
			(T * T * T * T) / 14712000,
	);
	return wrap(
		D +
			6.289 * sin(Mp) -
			2.1 * sin(M) +
			1.274 * sin(2 * D - Mp) +
			0.658 * sin(2 * D) +
			0.214 * sin(2 * Mp) +
			0.11 * sin(D),
	);
}

export const PHASE_NAMES = [
	"New moon",
	"Waxing crescent",
	"First quarter",
	"Waxing gibbous",
	"Full moon",
	"Waning gibbous",
	"Last quarter",
	"Waning crescent",
] as const;

export type MoonPhase = {
	/** Elongation in degrees, 0 to 360. */
	angle: number;
	/** Share of the disc that is lit, 0 to 1. */
	lit: number;
	/** True from new moon to full moon. */
	waxing: boolean;
	/** One of the eight named phases. */
	name: (typeof PHASE_NAMES)[number];
	/** Index into PHASE_NAMES. */
	index: number;
};

// The moon gains 11 to 13 degrees on the sun each day, so half a day is at most 6.6.
const HALF_DAY = 7;

/**
 * The four main phases are instants: new moon at 0 degrees, first quarter at 90, full
 * moon at 180 and last quarter at 270. A date takes one of those names when the moon is
 * within half a day of it, as an almanac does. The days between are crescent (under
 * half lit) or gibbous (over half lit), waxing or waning. Eight equal slices would call
 * a moon that is 59% lit a quarter.
 */
function phaseIndex(angle: number): number {
	const a = wrap(angle);
	for (let main = 0; main < 360; main += 90) {
		const apart = Math.abs(((a - main + 540) % 360) - 180);
		if (apart <= HALF_DAY) return main / 45;
	}
	if (a < 90) return 1;
	if (a < 180) return 3;
	if (a < 270) return 5;
	return 7;
}

/** The phase of a moon at a given elongation: its name and how much of it is lit. */
export function phaseAt(angleDegrees: number): MoonPhase {
	const angle = wrap(angleDegrees);
	const lit = (1 - Math.cos(angle * RAD)) / 2;
	const index = phaseIndex(angle);
	return { angle, lit, waxing: angle < 180, name: PHASE_NAMES[index], index };
}

export function moonPhase(date: Date): MoonPhase {
	return phaseAt(elongation(date));
}

/**
 * The lit part of the moon as an SVG path, for a disc of radius `r` centred on
 * (`cx`, `cy`). Waxing moons are lit on the right and waning moons on the left, as
 * seen from the northern hemisphere. A new moon has no lit part (an empty path).
 */
export function litPath(cx: number, cy: number, r: number, angle: number): string {
	const a = wrap(angle);
	const waning = a > 180;
	const psi = waning ? 360 - a : a; // 0 to 180, waxing geometry
	const c = Math.cos(psi * RAD);
	const rx = Math.abs(r * c);
	if (psi < 0.5) return "";
	const top = `${cx},${cy - r}`;
	const bottom = `${cx},${cy + r}`;
	// Limb: from the top round the lit side to the bottom.
	const limbSweep = waning ? 0 : 1;
	// Terminator: back to the top, bulging toward the lit side while the moon is a crescent.
	const terminatorSweep = c > 0 ? (waning ? 1 : 0) : waning ? 0 : 1;
	return `M ${top} A ${r} ${r} 0 0 ${limbSweep} ${bottom} A ${rx.toFixed(3)} ${r} 0 0 ${terminatorSweep} ${top} Z`;
}

/**
 * The next moment after `from` when the moon's elongation reaches `target` degrees
 * (0 new moon, 90 first quarter, 180 full moon, 270 last quarter), to the minute.
 */
export function nextPhaseAt(target: number, from: Date): Date {
	// Signed distance from the target phase, -180 to 180. It rises through 0 at the phase.
	const dist = (time: number) => ((elongation(new Date(time)) - target + 540) % 360) - 180;
	const step = 3 * 3600 * 1000;
	let previous = from.getTime();
	for (let i = 0; i < 24 * 40; i++) {
		const current = previous + step;
		if (dist(previous) < 0 && dist(current) >= 0) {
			let lo = previous;
			let hi = current;
			for (let n = 0; n < 24; n++) {
				const mid = (lo + hi) / 2;
				if (dist(mid) < 0) lo = mid;
				else hi = mid;
			}
			return new Date(Math.round(hi / 60000) * 60000);
		}
		previous = current;
	}
	return new Date(from.getTime() + 30 * 86400000);
}
