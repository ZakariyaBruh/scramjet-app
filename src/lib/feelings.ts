// One line a product page leads with, above the plain description: what the thing is for, in the visitor's own terms.
// The facts stay below it (the headline and the details). This line only says why someone would want it.
//
// The rules, so a new line is written the same way:
//   - one idea, concrete, a few words, no claim that can't be checked;
//   - nothing that hurries anyone (no countdown, no "only", no "selling fast");
//   - the same verbs the ads use, so a visitor who clicked "Hang the whole month." lands on a page that says it again;
//   - a product with no good line has none. The mugs have none on purpose, and so do the tees, the caps and the cards.
export const FEELINGS: Record<string, string> = {
	// Ready-made.
	"moon-phases-poster": "Hang the whole month.",
	"moon-phases-night-poster": "Hang the whole month.",
	"full-moons-2027-poster": "Know every full moon of 2027.",
	"apollo-11-moon-poster": "The moon on the day people first landed on it.",
	"moon-calendar-desk-mat-2027": "A year of moons under your hands.",
	"moon-phases-desk-mat": "The whole month, under your hands.",
	"moon-phases-sweatshirt": "Wear the whole month.",
	"moon-phases-tote": "Carry the whole month.",
	"crescent-moon-tote": "A big crescent for your shoulder.",
	"moon-phases-candle": "Light the evening.",
	"moon-calendar-2027": "Never miss a full moon.",
	"moon-phases-magnet": "Keep the whole month on the fridge.",
	"crescent-moon-pin": "A crescent to carry.",
	"lunar-month-puzzle": "One lunar cycle, one slow evening.",
	// Made for a date the buyer picks: the day that matters to them, whichever it is.
	"birthday-moon-poster": "Hang the day that matters.",
	"birthday-moon-tote": "Carry the day that matters.",
	"birthday-moon-candle": "Light the day that matters.",
	"birthday-moon-tee": "Wear the day that matters.",
	"birthday-moon-sweatshirt": "Wear the day that matters.",
	"birthday-moon-desk-mat": "Keep the day that matters in front of you.",
	"birthday-moon-puzzle": "Piece together the day that matters.",
	"birthday-moon-magnet": "Keep the day that matters on the fridge.",
	"birthday-moon-pin": "Pin the day that matters.",
};

export function feelingFor(slug: string): string | null {
	return FEELINGS[slug] ?? null;
}
