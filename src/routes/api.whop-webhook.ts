import { createFileRoute } from "@tanstack/react-router";

// Whop posts payment events here (see src/fulfil.server.ts). Not a page: it answers with plain text.
export const Route = createFileRoute("/api/whop-webhook")({
	server: {
		handlers: {
			POST: async ({ request }) => {
				const { handleWebhook } = await import("../fulfil.server");
				const headers: Record<string, string> = {};
				request.headers.forEach((value, key) => {
					headers[key] = value;
				});
				const { code, text } = await handleWebhook(await request.text(), headers);
				return new Response(text, { status: code, headers: { "Content-Type": "text/plain" } });
			},
		},
	},
});
