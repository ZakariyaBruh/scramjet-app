import handler from "@tanstack/react-start/server-entry";

// The app's entry on Whop's hosting: the storefront as usual, plus a nightly job (the app's `schedule`, set with
// `whop apps update --schedule`) that deletes old dated variants nobody bought.
export default {
	fetch: handler.fetch,
	async scheduled(_event: unknown, _env: unknown, context: { waitUntil(work: Promise<unknown>): void }) {
		const { cleanDatedVariants } = await import("./cleanup.server");
		context.waitUntil(cleanDatedVariants().catch((failure) => console.error("Cleaning dated variants failed", failure instanceof Error ? failure.message : failure)));
	},
};
