import { createFileRoute } from "@tanstack/react-router";

// One file of the sitemap: /sitemaps/pages.xml, or /sitemaps/moon-1990s.xml for a decade of day pages.
export const Route = createFileRoute("/sitemaps/$file")({
	server: {
		handlers: {
			GET: async ({ params }) => {
				const { sitemapFile } = await import("../lib/sitemap");
				const body = sitemapFile(params.file);
				if (!body) return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain" } });
				return new Response(body, {
					status: 200,
					headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=86400" },
				});
			},
		},
	},
});
