import { createFileRoute } from "@tanstack/react-router";

// What crawlers may fetch, and where the sitemap is (src/lib/sitemap.ts). Not a page.
export const Route = createFileRoute("/robots.txt")({
	server: {
		handlers: {
			GET: async () => {
				const { robotsTxt } = await import("../lib/sitemap");
				return new Response(robotsTxt(), {
					status: 200,
					headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" },
				});
			},
		},
	},
});
