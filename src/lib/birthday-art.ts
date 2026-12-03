// The artwork of the birthday products: the moon on a chosen day, with the date and the phase beneath.
//
// One function draws it, for the live preview on the product page and for the print file of the order, so
// what a buyer sees is what is made. Pure and browser-safe. Text is drawn from outlines (glyphs.ts, made by
// scripts/glyphs.py) because Printify turns the SVG into a picture on its own servers, with no Rethink Sans.
//
// The moon is at 12:00 UTC on the date, the same convention as the calendar and the desk mat.
import { GLYPHS_400, GLYPHS_600, UNITS_PER_EM } from "./glyphs.ts";
import { elongation, litPath, moonPhase } from "./moon.ts";

export const LAYOUT_NAMES = [
	"poster-12x18",
	"poster-20x30",
	"mug",
	"tote",
	"candle",
	"magnet",
	"pin",
	"puzzle",
	"deskmat-12x22",
	"deskmat-16x32",
	"tee-day",
	"tee-night",
	"sweatshirt-day",
	"sweatshirt-night",
	"cap",
] as const;
export type LayoutName = (typeof LAYOUT_NAMES)[number];

/** Where the artwork goes on the product: each placement is a centre and a width as a share of the print area. */
export type Placement = { x: number; y: number; scale: number };

// `ground` is what the artwork is meant to sit on: a dark layout is drawn in pale ink (the lit side filled) and a
// light one in navy ink (the shadow filled), the shop's one inking rule. Posters, candle labels and the like carry
// their own deep ground; cloth, mugs and totes carry ink alone.
export const LAYOUTS: Record<LayoutName, { width: number; height: number; placements: Placement[]; ground: "dark" | "light"; ownGround: boolean; message: boolean }> = {
	"poster-12x18": { width: 3600, height: 5400, placements: [{ x: 0.5, y: 0.5, scale: 1 }], ground: "dark", ownGround: true, message: true },
	"poster-20x30": { width: 6000, height: 9000, placements: [{ x: 0.5, y: 0.5, scale: 1 }], ground: "dark", ownGround: true, message: true },
	// Once on each side of the handle.
	mug: { width: 2000, height: 2000, placements: [{ x: 0.25, y: 0.5, scale: 0.3 }, { x: 0.75, y: 0.5, scale: 0.3 }], ground: "light", ownGround: false, message: true },
	tote: { width: 2000, height: 2400, placements: [{ x: 0.5, y: 0.4, scale: 0.62 }], ground: "light", ownGround: false, message: true },
	candle: { width: 1800, height: 1200, placements: [{ x: 0.5, y: 0.5, scale: 1 }], ground: "dark", ownGround: true, message: true },
	magnet: { width: 1664, height: 1664, placements: [{ x: 0.5, y: 0.5, scale: 1 }], ground: "dark", ownGround: true, message: false },
	pin: { width: 1038, height: 1038, placements: [{ x: 0.5, y: 0.5, scale: 1 }], ground: "dark", ownGround: true, message: false },
	puzzle: { width: 3150, height: 2550, placements: [{ x: 0.5, y: 0.5, scale: 1 }], ground: "dark", ownGround: true, message: true },
	"deskmat-12x22": { width: 6791, height: 3839, placements: [{ x: 0.5, y: 0.5, scale: 1 }], ground: "dark", ownGround: true, message: true },
	"deskmat-16x32": { width: 9921, height: 5197, placements: [{ x: 0.5, y: 0.5, scale: 1 }], ground: "dark", ownGround: true, message: true },
	"tee-day": { width: 2000, height: 2400, placements: [{ x: 0.5, y: 0.33, scale: 0.4 }], ground: "light", ownGround: false, message: true },
	"tee-night": { width: 2000, height: 2400, placements: [{ x: 0.5, y: 0.33, scale: 0.4 }], ground: "dark", ownGround: false, message: true },
	"sweatshirt-day": { width: 2000, height: 2400, placements: [{ x: 0.5, y: 0.32, scale: 0.38 }], ground: "light", ownGround: false, message: true },
	"sweatshirt-night": { width: 2000, height: 2400, placements: [{ x: 0.5, y: 0.32, scale: 0.38 }], ground: "dark", ownGround: false, message: true },
	// Embroidered in pale thread on a dark cap.
	cap: { width: 1200, height: 800, placements: [{ x: 0.5, y: 0.5, scale: 0.55 }], ground: "dark", ownGround: false, message: false },
};

/** Which layout a birthday product uses at the choice made, from its slug and the variant's attributes. */
export function layoutFor(slug: string, attributes: Record<string, string> | null): LayoutName | null {
	const size = attributes?.size ?? "";
	const dark = attributes?.color === "Navy";
	if (slug.includes("poster")) return size.startsWith("20") ? "poster-20x30" : "poster-12x18";
	if (slug.includes("desk-mat")) return size.startsWith("16") ? "deskmat-16x32" : "deskmat-12x22";
	if (slug.includes("sweatshirt")) return dark ? "sweatshirt-night" : "sweatshirt-day";
	if (slug.includes("tee")) return dark ? "tee-night" : "tee-day";
	if (slug.includes("mug")) return "mug";
	if (slug.includes("tote")) return "tote";
	if (slug.includes("candle")) return "candle";
	if (slug.includes("magnet")) return "magnet";
	if (slug.includes("pin")) return "pin";
	if (slug.includes("puzzle")) return "puzzle";
	if (slug.includes("cap")) return "cap";
	return null;
}

/** The longest message that can be printed with a date: it has to fit a line on the smallest thing that carries one. */
export const MESSAGE_MAX = 40;

/**
 * A message as it will be printed, or null for none. The shop's lettering is drawn from outlines of the plain
 * keyboard characters (glyphs.ts), so curly quotes and dashes become straight ones and anything else is dropped.
 */
export function cleanMessage(value: unknown): string | null {
	if (typeof value !== "string") return null;
	const swaps: Record<string, string> = { "\u2018": "'", "\u2019": "'", "\u201c": '"', "\u201d": '"', "\u2013": "-", "\u2014": "-", "\u2026": "..." };
	const plain = value.replace(/[\u2018\u2019\u201c\u201d\u2013\u2014\u2026]/g, (char) => swaps[char] ?? "").replace(/\s+/g, " ");
	const typed = [...plain].filter((char) => char >= " " && char <= "~").join("").replace(/ +/g, " ").trim().slice(0, MESSAGE_MAX).trim();
	return typed || null;
}

export const FIRST_YEAR = 1900;
export const LAST_YEAR = 2100;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const C = {
	deep: "#0f1730",
	moon: "#efe8d2",
	moonLine: "#5d6a8c",
	label: "#a7b2cf",
	ink: "#1f2b4d",
};

/** "1996-03-04" as numbers, or null when it is not a real day between the first and last year. */
export function parseBirthday(value: unknown): { year: number; month: number; day: number } | null {
	if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
	const [year, month, day] = value.split("-").map(Number) as [number, number, number];
	if (year < FIRST_YEAR || year > LAST_YEAR) return null;
	const made = new Date(Date.UTC(year, month - 1, day, 12));
	if (made.getUTCFullYear() !== year || made.getUTCMonth() !== month - 1 || made.getUTCDate() !== day) return null;
	return { year, month, day };
}

export const longDate = (b: { year: number; month: number; day: number }) => `${MONTHS[b.month - 1]} ${b.day}, ${b.year}`;
export const shortDate = (b: { year: number; month: number; day: number }) => `${MONTHS[b.month - 1]!.slice(0, 3)} ${b.day}, ${b.year}`;

type Anchor = "start" | "middle" | "end";

function advance(char: string, table: typeof GLYPHS_400): number {
	return (table[char] ?? table[" "] ?? { w: 250 }).w - 0.02 * UNITS_PER_EM;
}

/** The width of a line of text at a size, in the same units as the size. */
export function textWidth(text: string, size: number, weight: 400 | 600 = 400): number {
	const table = weight === 600 ? GLYPHS_600 : GLYPHS_400;
	let units = 0;
	for (const char of text) units += advance(char, table);
	return (units * size) / UNITS_PER_EM;
}

/** Text as outlines. `y` is the baseline. */
function text(str: string, x: number, y: number, size: number, weight: 400 | 600, fill: string, anchor: Anchor = "start", opacity = 1): string {
	const table = weight === 600 ? GLYPHS_600 : GLYPHS_400;
	const k = size / UNITS_PER_EM;
	const width = textWidth(str, size, weight);
	const left = anchor === "middle" ? x - width / 2 : anchor === "end" ? x - width : x;
	let pen = 0;
	let paths = "";
	for (const char of str) {
		const glyph = table[char];
		if (glyph && glyph.d) paths += `<path transform="translate(${pen.toFixed(1)} 0)" d="${glyph.d}"/>`;
		pen += advance(char, table);
	}
	return `<g transform="translate(${left.toFixed(1)} ${y.toFixed(1)}) scale(${k.toFixed(5)})" fill="${fill}"${opacity < 1 ? ` opacity="${opacity}"` : ""}>${paths}</g>`;
}

/** A size that makes `str` fit `maxWidth`, never above `size`. */
const fit = (str: string, size: number, weight: 400 | 600, maxWidth: number) => Math.min(size, (size * maxWidth) / textWidth(str, size, weight));

// One moon: an outline for the whole disc, and one part filled so it reads as in the sky. On a dark ground the
// lit part is filled; on a light ground the part in shadow is (the shadow of a moon at angle a is the lit part
// at a + 180). The same rule as every other moon in the shop.
function moon(cx: number, cy: number, r: number, angle: number, ink: string, line: string, stroke: number, ground: "dark" | "light"): string {
	const d = litPath(cx, cy, r, ground === "light" ? angle + 180 : angle);
	return `<circle cx="${cx}" cy="${cy}" r="${r - stroke / 2}" fill="none" stroke="${line}" stroke-width="${stroke}"/>` + (d ? `<path d="${d}" fill="${ink}"/>` : "");
}

export type BirthdayArt = { svg: string; width: number; height: number };

type Facts = { angle: number; date: string; short: string; phaseLine: string };

// The words and the moon of one block: used on cloth, mugs, totes and the cap. `ink` is the colour of both.
function block(f: Facts, view: { w: number; h: number }, o: { cy: number; r: number; base: number; k: number; ink: string; ground: "dark" | "light"; short?: boolean; stroke: number; message?: string | null }): string {
	const line = o.short ? f.short : f.date;
	return (
		moon(view.w / 2, o.cy, o.r, f.angle, o.ink, o.ink, o.stroke, o.ground) +
		(o.short ? "" : text("The moon on", view.w / 2, o.base, 46 * o.k, 400, o.ink, "middle", 0.72)) +
		text(line, view.w / 2, o.base + (o.short ? 0 : 115 * o.k), fit(line, 112 * o.k, 600, view.w * 0.92), 600, o.ink, "middle") +
		(o.short ? "" : text(f.phaseLine, view.w / 2, o.base + 200 * o.k, 52 * o.k, 400, o.ink, "middle")) +
		(o.message ? text(o.message, view.w / 2, o.base + 310 * o.k, fit(o.message, 64 * o.k, 600, view.w * 0.88), 600, o.ink, "middle") : "")
	);
}

/** The artwork for a layout and a date ("1996-03-04"). Null when the date is not valid. */
export function birthdayArt(layout: LayoutName, value: string, message?: string | null): BirthdayArt | null {
	const b = parseBirthday(value);
	if (!b) return null;
	const note = LAYOUTS[layout].message ? cleanMessage(message) : null;
	const when = new Date(Date.UTC(b.year, b.month - 1, b.day, 12));
	const phase = moonPhase(when);
	const f: Facts = { angle: elongation(when), date: longDate(b), short: shortDate(b), phaseLine: `${phase.name}, ${Math.round(phase.lit * 100)}% lit` };
	const spec = LAYOUTS[layout];
	const { width: W, height: H } = spec;
	const wrap = (inner: string, vw: number, vh: number, background?: string) =>
		`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${vw} ${vh}">${background ? `<rect width="${vw}" height="${vh}" fill="${background}"/>` : ""}${inner}</svg>`;
	const pale = (cx: number, cy: number, r: number, stroke: number) => moon(cx, cy, r, f.angle, C.moon, C.moonLine, stroke, "dark");

	switch (layout) {
		case "poster-12x18":
		case "poster-20x30": {
			const u = W / 3600;
			const mx = 330 * u;
			const inner =
				pale(W / 2, 2000 * u, 1250 * u, 14 * u) +
				text("The moon on", W / 2, 3800 * u, 72 * u, 400, C.label, "middle") +
				text(f.date, W / 2, 4110 * u, fit(f.date, 250 * u, 600, W - 2 * mx), 600, C.moon, "middle") +
				text(f.phaseLine, W / 2, 4380 * u, 104 * u, 400, C.moon, "middle") +
				(note ? text(note, W / 2, 4660 * u, fit(note, 130 * u, 600, W - 2 * mx), 600, C.moon, "middle") : "") +
				text("Moonday", mx, H - 330 * u, 56 * u, 600, C.label) +
				text("The moon at 12:00 UTC, seen from the northern hemisphere", W - mx, H - 330 * u, 46 * u, 400, C.label, "end");
			return { svg: wrap(inner, W, H, C.deep), width: W, height: H };
		}
		case "candle": {
			// A 3 x 2 in label drawn at 900 x 600: the moon on the left, the words on the right.
			const inner =
				pale(230, 300, 150, 5) +
				text("The moon on", 440, 235, 26, 400, C.label) +
				text(f.date, 440, 300, fit(f.date, 56, 600, 400), 600, C.moon) +
				text(f.phaseLine, 440, 350, 28, 400, C.moon) +
				(note ? text(note, 440, 425, fit(note, 34, 600, 400), 600, C.moon) : "") +
				text("Moonday", 440, 520, 24, 600, C.label);
			return { svg: wrap(inner, 900, 600, C.deep), width: W, height: H };
		}
		case "magnet": {
			const inner =
				pale(416, 330, 190, 5) +
				text("The moon on", 416, 610, 30, 400, C.label, "middle") +
				text(f.date, 416, 668, fit(f.date, 62, 600, 560), 600, C.moon, "middle") +
				text(f.phaseLine, 416, 712, 28, 400, C.moon, "middle");
			return { svg: wrap(inner, 832, 832, C.deep), width: W, height: H };
		}
		case "pin": {
			// Round, so the words sit inside the circle: the moon above the middle, a short date beneath.
			const inner = pale(259, 215, 118, 4) + text(f.short, 259, 392, fit(f.short, 38, 600, 190), 600, C.moon, "middle");
			return { svg: wrap(inner, 519, 519, C.deep), width: W, height: H };
		}
		case "puzzle": {
			const inner =
				pale(1575, 900, 700, 12) +
				text("The moon on", 1575, 1850, 96, 400, C.label, "middle") +
				text(f.date, 1575, 2120, fit(f.date, 250, 600, 2600), 600, C.moon, "middle") +
				text(f.phaseLine, 1575, 2310, 92, 400, C.moon, "middle") +
				(note ? text(note, 1575, 2470, fit(note, 100, 600, 2600), 600, C.moon, "middle") : "");
			return { svg: wrap(inner, W, H, C.deep), width: W, height: H };
		}
		case "deskmat-12x22":
		case "deskmat-16x32": {
			// Wide: the moon on the left, the words in the middle of the mat's right side.
			const r = H * 0.33, x0 = W * 0.54;
			const inner =
				pale(W * 0.27, H / 2, r, H * 0.004) +
				text("The moon on", x0, H * 0.42, H * 0.045, 400, C.label) +
				text(f.date, x0, H * 0.42 + H * 0.17, fit(f.date, H * 0.14, 600, W * 0.4), 600, C.moon) +
				text(f.phaseLine, x0, H * 0.42 + H * 0.3, H * 0.052, 400, C.moon) +
				(note ? text(note, x0, H * 0.785, fit(note, H * 0.06, 600, W * 0.4), 600, C.moon) : "") +
				text("Moonday", x0, H * (note ? 0.87 : 0.84), H * 0.032, 600, C.label);
			return { svg: wrap(inner, W, H, C.deep), width: W, height: H };
		}
		// With a message the picture is taller by the line it adds, so nothing else moves.
		case "mug": {
			const h = 1000 + (note ? 130 : 0);
			return { svg: wrap(block(f, { w: 1000, h }, { cy: 330, r: 300, base: 715, k: 1, ink: C.ink, ground: "light", stroke: 8, message: note }), 1000, h), width: W, height: H };
		}
		case "tote": {
			const h = 1200 + (note ? 190 : 0);
			return { svg: wrap(block(f, { w: 1000, h }, { cy: 440, r: 400, base: 960, k: 1.12, ink: C.ink, ground: "light", stroke: 8, message: note }), 1000, h), width: W, height: H };
		}
		case "tee-day":
		case "sweatshirt-day": {
			const h = 1200 + (note ? 150 : 0);
			return { svg: wrap(block(f, { w: 1000, h }, { cy: 400, r: 360, base: 880, k: 1.1, ink: C.ink, ground: "light", stroke: 12, message: note }), 1000, h), width: W, height: H };
		}
		case "tee-night":
		case "sweatshirt-night": {
			const h = 1200 + (note ? 150 : 0);
			return { svg: wrap(block(f, { w: 1000, h }, { cy: 400, r: 360, base: 880, k: 1.1, ink: C.moon, ground: "dark", stroke: 12, message: note }), 1000, h), width: W, height: H };
		}
		case "cap": {
			// Thread, so few and thick shapes: the moon and a short date.
			const inner = moon(600, 270, 230, f.angle, C.moon, C.moon, 26, "dark") + text(f.short, 600, 700, fit(f.short, 150, 600, 1080), 600, C.moon, "middle");
			return { svg: wrap(inner, 1200, 800), width: W, height: H };
		}
	}
}

/** An SVG as an image address a page can show without running it. */
export const svgDataUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/**
 * The artwork on a canvas the size of the product's print area, placed as the layout says. An order that gives
 * Printify a picture instead of making a product for it has no placement to give: where the artwork sits is in
 * the picture. A layout that fills its area (a poster, a label) needs no canvas and comes back as it is.
 */
export function placedArt(layout: LayoutName, value: string, area: { width: number; height: number }, message?: string | null): BirthdayArt | null {
	const art = birthdayArt(layout, value, message);
	if (!art) return null;
	const spec = LAYOUTS[layout];
	const full = spec.placements.length === 1 && spec.placements[0]!.x === 0.5 && spec.placements[0]!.y === 0.5 && spec.placements[0]!.scale === 1;
	if (full) return art;
	const open = /^<svg xmlns="[^"]+" width="\d+" height="\d+" (viewBox="[^"]+")>/;
	const view = art.svg.match(open)?.[1];
	if (!view) return null;
	let inner = "";
	for (const at of spec.placements) {
		const w = at.scale * area.width;
		const h = (w * art.height) / art.width;
		inner += art.svg.replace(open, `<svg x="${(at.x * area.width - w / 2).toFixed(1)}" y="${(at.y * area.height - h / 2).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" ${view}>`);
	}
	return {
		svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${area.width}" height="${area.height}" viewBox="0 0 ${area.width} ${area.height}">${inner}</svg>`,
		width: area.width,
		height: area.height,
	};
}
