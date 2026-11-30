import { createServerFn } from "@tanstack/react-start";
import { followCodeForEmail, referralForEmail, referralForPayment, type FollowOutcome, type ReferralOutcome } from "../referral.server";

export type ReferralAnswer = ReferralOutcome | { ok: false; reason: "unavailable" };

const textOf = (data: unknown, field: string): string =>
	typeof data === "object" && data !== null && field in data && typeof (data as Record<string, unknown>)[field] === "string"
		? ((data as Record<string, string>)[field] as string).trim()
		: "";

async function answer(run: () => Promise<ReferralOutcome>): Promise<ReferralAnswer> {
	try {
		return await run();
	} catch (failure) {
		const body = failure instanceof Error && "body" in failure ? JSON.stringify((failure as { body: unknown }).body) : "";
		console.error("Referral lookup failed", failure instanceof Error ? failure.message : failure, body.slice(0, 300));
		return { ok: false, reason: "unavailable" };
	}
}

// For someone coming back: their email, checked against paid orders.
export const loadReferral = createServerFn({ method: "POST" })
	.validator((input: { email: string }): unknown => input)
	.handler(({ data }): Promise<ReferralAnswer> => answer(() => referralForEmail(textOf(data, "email"))));

// For the order page: the order number from the page's own address, checked against the payment.
export const loadReferralForOrder = createServerFn({ method: "POST" })
	.validator((input: { paymentId: string }): unknown => input)
	.handler(({ data }): Promise<ReferralAnswer> => answer(() => referralForPayment(textOf(data, "paymentId"))));

export type FollowAnswer = FollowOutcome | { ok: false; reason: "unavailable" };

export const loadFollowCode = createServerFn({ method: "POST" })
	.validator((input: { email: string }): unknown => input)
	.handler(async ({ data }): Promise<FollowAnswer> => {
		try {
			return await followCodeForEmail(textOf(data, "email"));
		} catch (failure) {
			console.error("Follow code failed", failure instanceof Error ? failure.message : failure);
			return { ok: false, reason: "unavailable" };
		}
	});
