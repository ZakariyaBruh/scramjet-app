import { createFileRoute } from "@tanstack/react-router";

const NOT_FOUND = () => new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain" } });

// The share card of a date (src/lib/share-card.ts): /og/moon/1996-03-10.png for a link preview, and with
// ?format=square or ?format=story the same picture at the size a post or a story wants. Not a page.
// A moon on a past or future date never changes, so the picture can be kept for good.
export const Route = createFileRoute("/og/moon/$file")({
	server: {
		handlers: {
			GET: async ({ params, request }) => {
				const found = /^(\d{4}-\d{2}-\d{2})\.png$/.exec(params.file);
				const format = new URL(request.url).searchParams.get("format") ?? "og";
				if (!found || (format !== "og" && format !== "square" && format !== "story")) return NOT_FOUND();
				// Where the runtime has a cache of its own, a picture made once is kept there.
				const kept = (globalThis as { caches?: { default?: Cache } }).caches?.default;
				const asked = new Request(request.url);
				const hit = kept ? await kept.match(asked).catch(() => undefined) : undefined;
				// x-kept says where the picture came from (made now, from the runtime's cache, or no cache to use), to see that the cache works.
				if (hit) {
					const again = new Response(hit.body, hit);
					again.headers.set("x-kept", "hit");
					return again;
				}
				const { dayCardPng } = await import("../lib/share-card");
				const png = await dayCardPng(found[1]!, format);
				if (!png) return NOT_FOUND();
				const response = new Response(png, {
					status: 200,
					headers: {
						"Content-Type": "image/png",
						"Cache-Control": "public, max-age=31536000, immutable",
						"Content-Disposition": `inline; filename="moon-${found[1]}${format === "og" ? "" : `-${format}`}.png"`,
						"x-kept": kept ? "miss" : "none",
					},
				});
				if (kept) await kept.put(asked, response.clone()).catch(() => undefined);
				return response;
			},
		},
	},
});
