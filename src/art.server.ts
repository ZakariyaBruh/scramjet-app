import { LAYOUT_NAMES, type LayoutName, parseBirthday, placedArt } from "./lib/birthday-art.ts";

// Where Printify fetches a birthday order's artwork from: a link on this site that draws it on request. The link
// carries the layout, the date and the size of the print area, signed with ART_SECRET so only links the order
// handler made draw anything. Nothing is stored.

async function sign(text: string): Promise<string> {
	const secret = process.env.ART_SECRET;
	if (!secret) throw new Error("ART_SECRET is not set");
	const encoder = new TextEncoder();
	const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
	const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(`art:${text}`)));
	return Array.from(bytes.slice(0, 12), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The last part of an artwork link: `layout~date~WxH~signature.svg`. */
export async function artName(layout: LayoutName, date: string, width: number, height: number): Promise<string> {
	return `${layout}~${date}~${width}x${height}~${await sign(`${layout}|${date}|${width}|${height}`)}.svg`;
}

/** The SVG a link names, or null when the link is not one this site made. */
export async function artFor(name: string): Promise<string | null> {
	const match = /^([a-z0-9-]+)~(\d{4}-\d{2}-\d{2})~(\d{2,5})x(\d{2,5})~([0-9a-f]{24})\.svg$/.exec(name);
	if (!match) return null;
	const [, layout, date, w, h, signature] = match as unknown as [string, LayoutName, string, string, string, string];
	if (!(LAYOUT_NAMES as readonly string[]).includes(layout) || !parseBirthday(date)) return null;
	const width = Number(w);
	const height = Number(h);
	if (width > 12000 || height > 12000) return null;
	if ((await sign(`${layout}|${date}|${width}|${height}`)) !== signature) return null;
	return placedArt(layout, date, { width, height })?.svg ?? null;
}
