// A picture of the moon on a date, as a PNG, for the preview a shared link shows (and to save for a story).
//
// Made with no image library, so it runs in the Worker as it is: the flat two-tone moon the whole site uses,
// a sprinkle of stars, and text set from the glyph outlines in src/lib/glyphs.ts (the font itself isn't there).
// A moon is drawn by testing points against the same geometry as litPath in src/lib/moon.ts. The result is
// zlib-compressed with CompressionStream, which Workers and Node both have.
//
// Written without enums or parameter properties so Node can run it directly (scripts/share-card.mjs, scripts/seo.mjs).
import { GLYPHS_400, GLYPHS_600, UNITS_PER_EM } from "./glyphs.ts";
import { MONTHS, type Day, factsFor, parseDay } from "./moon-day.ts";

export type CardFormat = "og" | "square" | "story";

export const CARD_SIZES: Record<CardFormat, { width: number; height: number }> = {
	og: { width: 1200, height: 630 },
	square: { width: 1080, height: 1080 },
	story: { width: 1080, height: 1920 },
};

type Rgb = readonly [number, number, number];
const BG: Rgb = [0x0f, 0x17, 0x30]; // --deep
const SHADOW: Rgb = [0x19, 0x22, 0x4a]; // --deep-raised
const MOON: Rgb = [0xef, 0xe8, 0xd2]; // --moon
const MUTED: Rgb = [0xa7, 0xb2, 0xcf]; // --moon-muted

type Canvas = { width: number; height: number; rgb: Uint8ClampedArray };

function newCanvas(width: number, height: number): Canvas {
	const rgb = new Uint8ClampedArray(width * height * 3);
	for (let i = 0; i < rgb.length; i += 3) {
		rgb[i] = BG[0];
		rgb[i + 1] = BG[1];
		rgb[i + 2] = BG[2];
	}
	return { width, height, rgb };
}

/** Lays a colour over one pixel with the given share (0 to 1). */
function blend(canvas: Canvas, x: number, y: number, color: Rgb, alpha: number): void {
	if (alpha <= 0 || x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return;
	const at = (y * canvas.width + x) * 3;
	const a = Math.min(1, alpha);
	canvas.rgb[at] = canvas.rgb[at]! * (1 - a) + color[0] * a;
	canvas.rgb[at + 1] = canvas.rgb[at + 1]! * (1 - a) + color[1] * a;
	canvas.rgb[at + 2] = canvas.rgb[at + 2]! * (1 - a) + color[2] * a;
}

// ----- stars -----

function seeded(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

function hashOf(text: string): number {
	let hash = 2166136261;
	for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
	return hash >>> 0;
}

type Box = { x: number; y: number; w: number; h: number };

function drawStars(canvas: Canvas, seed: string, moon: Moon, keepClear: Box[]): void {
	const random = seeded(hashOf(seed));
	const count = Math.round((canvas.width * canvas.height) / 9000);
	for (let n = 0; n < count; n++) {
		const x = random() * canvas.width;
		const y = random() * canvas.height;
		const radius = 0.8 + random() * 1.4;
		const alpha = 0.25 + random() * 0.5;
		if (Math.hypot(x - moon.cx, y - moon.cy) < moon.r + 36) continue;
		if (keepClear.some((box) => x > box.x - 16 && x < box.x + box.w + 16 && y > box.y - 16 && y < box.y + box.h + 16)) continue;
		for (let py = Math.floor(y - radius - 1); py <= Math.ceil(y + radius + 1); py++) {
			for (let px = Math.floor(x - radius - 1); px <= Math.ceil(x + radius + 1); px++) {
				const edge = radius + 0.5 - Math.hypot(px + 0.5 - x, py + 0.5 - y);
				blend(canvas, px, py, MUTED, alpha * Math.max(0, Math.min(1, edge)));
			}
		}
	}
}

// ----- the moon -----

type Moon = { cx: number; cy: number; r: number; ring: number; angle: number };

/** Which colour a point of the disc is, by the geometry of litPath: 2 lit, 1 shadow, 0 outside, 3 the ring. */
function colourAt(moon: Moon, x: number, y: number, cos: number, waning: boolean): 0 | 1 | 2 | 3 {
	const dx = x - moon.cx;
	const dy = y - moon.cy;
	const d = Math.hypot(dx, dy);
	if (Math.abs(d - moon.r) <= moon.ring / 2) return 3;
	if (d > moon.r) return 0;
	const ny = dy / moon.r;
	const h = Math.sqrt(Math.max(0, 1 - ny * ny));
	const nx = dx / moon.r;
	const lit = waning ? nx <= -cos * h : nx >= cos * h;
	return lit ? 2 : 1;
}

function drawMoon(canvas: Canvas, moon: Moon): void {
	const cos = Math.cos((moon.angle * Math.PI) / 180);
	const waning = moon.angle > 180;
	const palette: (Rgb | null)[] = [null, SHADOW, MOON, MUTED];
	const reach = Math.ceil(moon.r + moon.ring);
	for (let py = Math.floor(moon.cy) - reach; py <= Math.floor(moon.cy) + reach; py++) {
		for (let px = Math.floor(moon.cx) - reach; px <= Math.floor(moon.cx) + reach; px++) {
			const middle = colourAt(moon, px + 0.5, py + 0.5, cos, waning);
			// Away from the rim and the terminator one sample is the pixel; near them it is the mean of 16.
			const dx = px + 0.5 - moon.cx;
			const dy = py + 0.5 - moon.cy;
			const ny = dy / moon.r;
			const h = Math.sqrt(Math.max(0, 1 - ny * ny));
			const terminator = Math.abs(dx / moon.r - (waning ? -cos * h : cos * h)) * moon.r;
			const rim = Math.abs(Math.hypot(dx, dy) - moon.r);
			if (middle === 0 && rim > moon.ring) continue;
			if (rim > moon.ring + 1.5 && terminator > 2) {
				const color = palette[middle];
				if (color) blend(canvas, px, py, color, 1);
				continue;
			}
			let red = 0;
			let green = 0;
			let blue = 0;
			const at = (py * canvas.width + px) * 3;
			for (let sy = 0; sy < 4; sy++) {
				for (let sx = 0; sx < 4; sx++) {
					const found = colourAt(moon, px + (sx + 0.5) / 4, py + (sy + 0.5) / 4, cos, waning);
					const color = palette[found];
					red += color ? color[0] : canvas.rgb[at]!;
					green += color ? color[1] : canvas.rgb[at + 1]!;
					blue += color ? color[2] : canvas.rgb[at + 2]!;
				}
			}
			canvas.rgb[at] = red / 16;
			canvas.rgb[at + 1] = green / 16;
			canvas.rgb[at + 2] = blue / 16;
		}
	}
}

// ----- text, from glyph outlines -----

type Point = readonly [number, number];
const outlines = new Map<string, Point[][]>();

function flatten(d: string): Point[][] {
	const tokens = d.match(/[MLHVQCZ]|-?\d+(?:\.\d+)?/g) ?? [];
	const contours: Point[][] = [];
	let current: Point[] = [];
	let x = 0;
	let y = 0;
	let i = 0;
	const number = () => Number(tokens[i++]);
	let command = "";
	while (i < tokens.length) {
		// A number where a command should be repeats the last command (SVG's shorthand), and after a moveto
		// the repeats are lines: "M87 -194 77 -700" is a move and a line.
		if (/^[A-Z]$/.test(tokens[i]!)) command = tokens[i++]!;
		else if (command === "M") command = "L";
		else if (command === "Z" || command === "") {
			i++;
			continue;
		}
		if (command === "M") {
			if (current.length > 2) contours.push(current);
			x = number();
			y = number();
			current = [[x, y]];
		} else if (command === "L") {
			x = number();
			y = number();
			current.push([x, y]);
		} else if (command === "H") {
			x = number();
			current.push([x, y]);
		} else if (command === "V") {
			y = number();
			current.push([x, y]);
		} else if (command === "Q") {
			const cx = number();
			const cy = number();
			const ex = number();
			const ey = number();
			for (let step = 1; step <= 8; step++) {
				const t = step / 8;
				const u = 1 - t;
				current.push([u * u * x + 2 * u * t * cx + t * t * ex, u * u * y + 2 * u * t * cy + t * t * ey]);
			}
			x = ex;
			y = ey;
		} else if (command === "C") {
			const c1x = number();
			const c1y = number();
			const c2x = number();
			const c2y = number();
			const ex = number();
			const ey = number();
			for (let step = 1; step <= 10; step++) {
				const t = step / 10;
				const u = 1 - t;
				current.push([
					u * u * u * x + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * ex,
					u * u * u * y + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * ey,
				]);
			}
			x = ex;
			y = ey;
		} else if (command === "Z") {
			if (current.length > 2) contours.push(current);
			current = [];
		}
	}
	if (current.length > 2) contours.push(current);
	return contours;
}

function outlineOf(weight: 400 | 600, character: string): Point[][] {
	const key = `${weight}${character}`;
	let found = outlines.get(key);
	if (!found) {
		const glyph = (weight === 600 ? GLYPHS_600 : GLYPHS_400)[character];
		found = glyph ? flatten(glyph.d) : [];
		outlines.set(key, found);
	}
	return found;
}

function advanceOf(weight: 400 | 600, character: string): number {
	return (weight === 600 ? GLYPHS_600 : GLYPHS_400)[character]?.w ?? 0;
}

export function textWidth(text: string, size: number, weight: 400 | 600): number {
	let units = 0;
	for (const character of text) units += advanceOf(weight, character);
	return (units * size) / UNITS_PER_EM;
}

/** Fills closed outlines (nonzero winding) with anti-aliasing: four rows of samples to a pixel, exact across. */
function fillOutlines(canvas: Canvas, contours: Point[][], ox: number, oy: number, scale: number, color: Rgb): void {
	const edges: number[] = [];
	let top = Infinity;
	let bottom = -Infinity;
	let left = Infinity;
	let right = -Infinity;
	for (const contour of contours) {
		for (let i = 0; i < contour.length; i++) {
			const a = contour[i]!;
			const b = contour[(i + 1) % contour.length]!;
			const x0 = ox + a[0] * scale;
			const y0 = oy + a[1] * scale;
			const x1 = ox + b[0] * scale;
			const y1 = oy + b[1] * scale;
			edges.push(x0, y0, x1, y1);
			top = Math.min(top, y0, y1);
			bottom = Math.max(bottom, y0, y1);
			left = Math.min(left, x0, x1);
			right = Math.max(right, x0, x1);
		}
	}
	if (edges.length === 0) return;
	const rows = 4;
	const first = Math.floor(left);
	const span = Math.ceil(right) - first + 1;
	const coverage = new Float32Array(span);
	for (let row = Math.floor(top); row <= Math.ceil(bottom); row++) {
		coverage.fill(0);
		for (let sample = 0; sample < rows; sample++) {
			const y = row + (sample + 0.5) / rows;
			const crossings: { x: number; direction: number }[] = [];
			for (let e = 0; e < edges.length; e += 4) {
				const y0 = edges[e + 1]!;
				const y1 = edges[e + 3]!;
				if ((y0 <= y && y1 > y) || (y1 <= y && y0 > y)) {
					const t = (y - y0) / (y1 - y0);
					crossings.push({ x: edges[e]! + t * (edges[e + 2]! - edges[e]!), direction: y1 > y0 ? 1 : -1 });
				}
			}
			crossings.sort((p, q) => p.x - q.x);
			let winding = 0;
			for (let c = 0; c < crossings.length - 1; c++) {
				winding += crossings[c]!.direction;
				if (winding === 0) continue;
				const from = crossings[c]!.x;
				const to = crossings[c + 1]!.x;
				for (let px = Math.floor(from); px <= Math.floor(to); px++) {
					const overlap = Math.min(to, px + 1) - Math.max(from, px);
					if (overlap > 0) coverage[px - first]! += overlap / rows;
				}
			}
		}
		for (let i = 0; i < span; i++) if (coverage[i]! > 0) blend(canvas, first + i, row, color, coverage[i]!);
	}
}

type Align = "left" | "center";

function drawText(canvas: Canvas, text: string, x: number, baseline: number, size: number, weight: 400 | 600, color: Rgb, align: Align = "left"): Box {
	const width = textWidth(text, size, weight);
	const scale = size / UNITS_PER_EM;
	let pen = align === "center" ? x - width / 2 : x;
	const start = pen;
	for (const character of text) {
		fillOutlines(canvas, outlineOf(weight, character), pen, baseline, scale, color);
		pen += advanceOf(weight, character) * scale;
	}
	return { x: start, y: baseline - size * 0.78, w: width, h: size * 1.0 };
}

/** Words onto lines no wider than `max`. */
function wrapText(text: string, size: number, weight: 400 | 600, max: number): string[] {
	const lines: string[] = [];
	let line = "";
	for (const word of text.split(" ")) {
		const next = line ? `${line} ${word}` : word;
		if (line && textWidth(next, size, weight) > max) {
			lines.push(line);
			line = word;
		} else line = next;
	}
	if (line) lines.push(line);
	return lines;
}

// ----- the cards -----

export type CardInput =
	| { kind: "day"; day: Day; format: CardFormat }
	| { kind: "brand" };

/** The card as raw pixels. */
export function paintCard(input: CardInput): Canvas {
	if (input.kind === "brand") return paintBrand();
	const { day, format } = input;
	const { width, height } = CARD_SIZES[format];
	const canvas = newCanvas(width, height);
	const facts = factsFor(day);
	const month = `${MONTHS[day.month - 1]} ${day.day}`;
	const year = String(day.year);
	const caption = `${facts.phase.name}, ${facts.percent}% lit`;
	const seed = `${day.year}-${day.month}-${day.day}`;
	const boxes: Box[] = [];

	if (format === "og") {
		const moon: Moon = { cx: 890, cy: 315, r: 248, ring: 5, angle: facts.phase.angle };
		const left = 84;
		// The text has to end before the moon starts, so a long date ("September 30") is set smaller than a short one.
		const room = moon.cx - moon.r - 36 - left;
		const dateSize = Math.floor(Math.min(88, (88 * room) / textWidth(month, 88, 600)));
		const captionSize = Math.floor(Math.min(38, (38 * room) / textWidth(caption, 38, 400)));
		const entries: [string, number, number, 400 | 600, Rgb][] = [
			["moonday", 112, 52, 600, MOON],
			["The moon on", 262, 38, 400, MUTED],
			[month, 352, dateSize, 600, MOON],
			[year, 352 + Math.round(dateSize * 1.02), dateSize, 600, MOON],
			[caption, 522, captionSize, 400, MUTED],
		];
		for (const [text, baseline, size, weight] of entries) {
			boxes.push({ x: left, y: baseline - size * 0.78, w: textWidth(text, size, weight), h: size });
		}
		drawStars(canvas, seed, moon, boxes);
		drawMoon(canvas, moon);
		for (const [text, baseline, size, weight, color] of entries) drawText(canvas, text, left, baseline, size, weight, color);
	} else if (format === "square") {
		const moon: Moon = { cx: width / 2, cy: 420, r: 262, ring: 5, angle: facts.phase.angle };
		const entries: [string, number, number, 400 | 600, Rgb][] = [
			["moonday", 92, 46, 600, MOON],
			["The moon on", 772, 38, 400, MUTED],
			[month, 862, 84, 600, MOON],
			[year, 948, 84, 600, MOON],
			[caption, 1016, 38, 400, MUTED],
		];
		for (const [text, baseline, size, weight] of entries) {
			boxes.push({ x: width / 2 - textWidth(text, size, weight) / 2, y: baseline - size * 0.78, w: textWidth(text, size, weight), h: size });
		}
		drawStars(canvas, seed, moon, boxes);
		drawMoon(canvas, moon);
		for (const [text, baseline, size, weight, color] of entries) drawText(canvas, text, width / 2, baseline, size, weight, color, "center");
	} else {
		const moon: Moon = { cx: width / 2, cy: 720, r: 360, ring: 6, angle: facts.phase.angle };
		const entries: [string, number, number, 400 | 600, Rgb][] = [
			["moonday", 160, 58, 600, MOON],
			["The moon on", 1262, 46, 400, MUTED],
			[month, 1378, 110, 600, MOON],
			[year, 1494, 110, 600, MOON],
			[caption, 1586, 48, 400, MUTED],
			["moonday.whop.site", 1800, 40, 400, MUTED],
		];
		for (const [text, baseline, size, weight] of entries) {
			boxes.push({ x: width / 2 - textWidth(text, size, weight) / 2, y: baseline - size * 0.78, w: textWidth(text, size, weight), h: size });
		}
		drawStars(canvas, seed, moon, boxes);
		drawMoon(canvas, moon);
		for (const [text, baseline, size, weight, color] of entries) drawText(canvas, text, width / 2, baseline, size, weight, color, "center");
	}
	return canvas;
}

/** The site's own card, for pages with no date: the name, the question the front page asks, and a moon. */
function paintBrand(): Canvas {
	const { width, height } = CARD_SIZES.og;
	const canvas = newCanvas(width, height);
	const moon: Moon = { cx: 900, cy: 315, r: 248, ring: 5, angle: 128 };
	const left = 84;
	const question = wrapText("What did the moon look like the day you were born?", 58, 600, 600);
	const boxes: Box[] = [{ x: left, y: 60, w: textWidth("moonday", 100, 600), h: 120 }];
	const lines = question.map((text, index): [string, number] => [text, 330 + index * 70]);
	for (const [text, baseline] of lines) boxes.push({ x: left, y: baseline - 46, w: textWidth(text, 58, 600), h: 58 });
	boxes.push({ x: left, y: 470, w: 520, h: 50 });
	drawStars(canvas, "moonday-brand", moon, boxes);
	drawMoon(canvas, moon);
	drawText(canvas, "moonday", left, 168, 100, 600, MOON);
	for (const [text, baseline] of lines) drawText(canvas, text, left, baseline, 58, 600, MOON);
	drawText(canvas, "Your date's moon, made into things you keep.", left, 545, 30, 400, MUTED);
	return canvas;
}

// ----- the site's icon -----

/** The icon's moon: a waning gibbous, about 70% lit, lit on the left. Measured from the picture the owner chose. */
export const ICON_ANGLE = 246.2;

/** The icon: that moon on the night ground, filling about four fifths of a square of `size` pixels. */
export function paintIcon(size: number): Canvas {
	const canvas = newCanvas(size, size);
	drawMoon(canvas, { cx: size / 2, cy: size / 2, r: size * 0.41, ring: Math.max(1, size * 0.012), angle: ICON_ANGLE });
	return canvas;
}

// ----- PNG -----

const CRC_TABLE = (() => {
	const table = new Uint32Array(256);
	for (let n = 0; n < 256; n++) {
		let c = n;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		table[n] = c >>> 0;
	}
	return table;
})();

function crc32(bytes: Uint8Array): number {
	let c = 0xffffffff;
	for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array<ArrayBuffer> {
	const out = new Uint8Array(12 + data.length);
	const view = new DataView(out.buffer);
	view.setUint32(0, data.length);
	for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
	out.set(data, 8);
	view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
	return out;
}

async function deflate(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
	const stream = new CompressionStream("deflate");
	const writer = stream.writable.getWriter();
	void writer.write(data);
	void writer.close();
	return new Uint8Array(await new Response(stream.readable).arrayBuffer());
}

export async function encodePng(canvas: Canvas): Promise<Uint8Array<ArrayBuffer>> {
	const { width, height, rgb } = canvas;
	const stride = width * 3;
	// Each row is stored as its difference from the row above (filter 2): flat sky then compresses to almost nothing.
	const raw = new Uint8Array((stride + 1) * height);
	for (let y = 0; y < height; y++) {
		const row = y * (stride + 1);
		raw[row] = 2;
		for (let i = 0; i < stride; i++) {
			const here = Math.round(rgb[y * stride + i]!);
			const above = y === 0 ? 0 : Math.round(rgb[(y - 1) * stride + i]!);
			raw[row + 1 + i] = (here - above) & 0xff;
		}
	}
	const header = new Uint8Array(13);
	const view = new DataView(header.buffer);
	view.setUint32(0, width);
	view.setUint32(4, height);
	header[8] = 8; // bits per channel
	header[9] = 2; // truecolour
	const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", await deflate(raw)), chunk("IEND", new Uint8Array(0))];
	const png = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
	let at = 0;
	for (const part of parts) {
		png.set(part, at);
		at += part.length;
	}
	return png;
}

/** The PNG for a date's card, or null for a date the site has no page for. */
export async function dayCardPng(key: string, format: CardFormat): Promise<Uint8Array<ArrayBuffer> | null> {
	const day = parseDay(key);
	return day ? encodePng(paintCard({ kind: "day", day, format })) : null;
}

export async function brandCardPng(): Promise<Uint8Array<ArrayBuffer>> {
	return encodePng(paintCard({ kind: "brand" }));
}

export async function iconPng(size: number): Promise<Uint8Array<ArrayBuffer>> {
	return encodePng(paintIcon(size));
}
