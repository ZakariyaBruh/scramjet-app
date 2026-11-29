// Checks the moon engine against moments that are fixed by eclipses:
// a solar eclipse can only happen at new moon, a lunar eclipse only at full moon.
// Run: node scripts/check-moon.mjs
import { elongation, moonPhase } from '../src/lib/moon.ts';

const cases = [
	['total solar eclipse 2026-08-12 17:46 UTC', '2026-08-12T17:46:00Z', 0],
	['annular solar eclipse 2027-02-06 15:58 UTC', '2027-02-06T15:58:00Z', 0],
	['total solar eclipse 2027-08-02 10:07 UTC', '2027-08-02T10:07:00Z', 0],
	['total lunar eclipse 2026-03-03 11:33 UTC', '2026-03-03T11:33:00Z', 180],
	['total lunar eclipse 2025-09-07 18:11 UTC', '2025-09-07T18:11:00Z', 180],
];
let worst = 0;
for (const [label, iso, expected] of cases) {
	const e = elongation(new Date(iso));
	const off = ((e - expected + 540) % 360) - 180;
	worst = Math.max(worst, Math.abs(off));
	console.log(`${label.padEnd(46)} elongation ${e.toFixed(2).padStart(7)}°  off by ${off.toFixed(2)}° (${(Math.abs(off) / 12.19 * 24).toFixed(1)} h)`);
}
console.log(`worst: ${worst.toFixed(2)}° = about ${(worst / 12.19 * 24).toFixed(1)} hours of the moon's motion`);
const now = moonPhase(new Date());
console.log('now:', now.name, (now.lit * 100).toFixed(0) + '% lit', now.waxing ? 'waxing' : 'waning');
if (worst > 3) { console.error('FAIL: engine is off by more than 3 degrees'); process.exit(1); }
