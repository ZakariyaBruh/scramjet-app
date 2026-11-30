import { createFileRoute } from "@tanstack/react-router";

// Google Search Console's proof that the site is the owner's (docs/GROWTH.md). It is a route and not a file in
// public/ because Whop's hosting adds a script to every HTML file it serves, and Google checks the file's text:
// served as plain text, the file holds exactly what Google asked for. Not a page.
export const Route = createFileRoute("/google6b460854f35b40f9.html")({
	server: {
		handlers: {
			GET: () =>
				new Response("google-site-verification: google6b460854f35b40f9.html", {
					status: 200,
					headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" },
				}),
		},
	},
});
