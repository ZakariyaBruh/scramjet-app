// The sitemap: the addresses a search engine is told about. An index lists one file for the shop's own
// pages and one for each decade of day pages (/moon/1996-03-10), so each can be watched on its own in a
// search console. Pure functions, so scripts/seo.mjs can check them.
//
// Written without enums or parameter properties so Node can run it directly.
import { POLICIES } from "./policies.ts";
import { PRODUCT_ORDER, SITE } from "./site.ts";

/** The days with a page in the sitemap: those people are born on, married on, or will be soon. Every day 1900 to 2100 has a page. */
export const SITEMAP_FIRST_YEAR = 1930;
export const SITEMAP_LAST_YEAR = 2035;

/** Year pages in the sitemap. */
export const SITEMAP_YEARS = [2026, 2027, 2028] as const;

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n';

export function urlsetXml(paths: string[]): string {
	return `${HEAD}<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paths.map((path) => `<url><loc>${escape(SITE.origin + path)}</loc></url>`).join("\n")}\n</urlset>\n`;
}

export function indexXml(files: string[]): string {
	return `${HEAD}<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${files.map((file) => `<sitemap><loc>${escape(`${SITE.origin}/sitemaps/${file}`)}</loc></sitemap>`).join("\n")}\n</sitemapindex>\n`;
}

/** The shop's own pages: the front page, the collections, every product, the moon pages, the policies. */
export function pagePaths(): string[] {
	return [
		"/",
		"/collections/all",
		"/collections/birthday",
		...PRODUCT_ORDER.map((slug) => `/products/${slug}`),
		"/moon",
		...SITEMAP_YEARS.map((year) => `/moon/${year}`),
		"/refer",
		"/follow",
		"/contact",
		...POLICIES.map((policy) => `/policies/${policy.slug}`),
	];
}

const DECADE_FILE = /^moon-(\d{3})0s\.xml$/;

/** The decade files the index lists, oldest first: "moon-1930s.xml" and on. */
export function decadeFiles(): string[] {
	const files: string[] = [];
	for (let decade = Math.floor(SITEMAP_FIRST_YEAR / 10); decade <= Math.floor(SITEMAP_LAST_YEAR / 10); decade++) files.push(`moon-${decade}0s.xml`);
	return files;
}

/** Every day page in a decade, or null if the file isn't one the index lists. */
export function decadePaths(file: string): string[] | null {
	const found = DECADE_FILE.exec(file);
	if (!found) return null;
	const start = Number(found[1]) * 10;
	const first = Math.max(start, SITEMAP_FIRST_YEAR);
	const last = Math.min(start + 9, SITEMAP_LAST_YEAR);
	if (first > last) return null;
	const paths: string[] = [];
	for (let at = Date.UTC(first, 0, 1); at < Date.UTC(last + 1, 0, 1); at += 86400000) {
		const day = new Date(at);
		paths.push(`/moon/${day.getUTCFullYear()}-${String(day.getUTCMonth() + 1).padStart(2, "0")}-${String(day.getUTCDate()).padStart(2, "0")}`);
	}
	return paths;
}

/** The body of /sitemaps/<file>, or null for a file that isn't one. */
export function sitemapFile(file: string): string | null {
	if (file === "pages.xml") return urlsetXml(pagePaths());
	const paths = decadePaths(file);
	return paths ? urlsetXml(paths) : null;
}

export function sitemapIndex(): string {
	return indexXml(["pages.xml", ...decadeFiles()]);
}

export function robotsTxt(): string {
	return [
		"User-agent: *",
		"Allow: /",
		"Disallow: /checkout/",
		"Disallow: /order-complete",
		"",
		`Sitemap: ${SITE.origin}/sitemap.xml`,
		"",
	].join("\n");
}
