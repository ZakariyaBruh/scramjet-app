import { createFileRoute } from "@tanstack/react-router";

// The index of the sitemap files (src/lib/sitemap.ts). Not a page.
export const Route = createFileRoute("/sitemap.xml")({
	server: {
		handlers: {
			GET: async () => {
				const { sitemapIndex } = await import("../lib/sitemap");
				return new Response(sitemapIndex(), {
					status: 200,
					headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" },
				});
			},
		},
	},
});
