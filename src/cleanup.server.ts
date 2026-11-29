import { storefrontAccountId, whopClient } from "./whop.server";

// A birthday variant is made each time someone adds a dated item to the cart (src/personalise.server.ts). Most
// are never bought. This deletes the ones that were not: hidden, dated, older than a week, with no member and no
// payment against them. A variant that was bought is never touched: it is the receipt's record of the date.
// Run nightly by the app's schedule (src/worker.ts).

// CLEAN_KEEP_DAYS exists so the job can be tried on a variant made a minute ago; never set it in normal use.
const keepDays = () => (/^\d+$/.test(process.env.CLEAN_KEEP_DAYS ?? "") ? Number(process.env.CLEAN_KEEP_DAYS) : 7);
const MOST_DELETED = 150;
const MOST_PAGES = 20;

export async function cleanDatedVariants(now = Date.now()): Promise<{ deleted: number; kept: number }> {
	const client = whopClient({ timeoutInSeconds: 20, maxRetries: 1 });
	const account = storefrontAccountId();
	const before = new Date(now - keepDays() * 86_400_000).toISOString();
	let deleted = 0;
	let kept = 0;
	let pages = 0;
	const page = await client.variants.list({ account_id: account, visibilities: ["hidden"], created_before: before, order: "created_at", direction: "asc", first: 100 } as never);
	for await (const variant of page as AsyncIterable<{ id: string; metadata: Record<string, unknown> | null; member_count: number | null }>) {
		if (deleted >= MOST_DELETED || ++pages > MOST_PAGES * 100) break;
		const meta = variant.metadata ?? {};
		if (meta.personalise !== "birthday" || !meta.birthday) continue;
		if ((variant.member_count ?? 0) > 0) {
			kept += 1;
			continue;
		}
		const paid = await client.payments.list({ account_id: account, variant_id: variant.id, first: 1 } as never);
		let bought = false;
		for await (const _payment of paid as AsyncIterable<unknown>) {
			bought = true;
			break;
		}
		if (bought) {
			kept += 1;
			continue;
		}
		await client.variants.delete({ id: variant.id });
		deleted += 1;
	}
	console.log("Dated variants cleaned", { deleted, kept });
	return { deleted, kept };
}
