import { createFileRoute } from "@tanstack/react-router";

// The artwork of a birthday order, for Printify to fetch (src/art.server.ts). Not a page.
export const Route = createFileRoute("/api/art/$name")({
	server: {
		handlers: {
			GET: async ({ params }) => {
				const { artFor } = await import("../art.server");
				const svg = await artFor(params.name).catch(() => null);
				if (!svg) return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain" } });
				return new Response(svg, { status: 200, headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=86400" } });
			},
		},
	},
});
