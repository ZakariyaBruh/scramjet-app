import { createServerFn } from "@tanstack/react-start";
import { emailOk, type ReferralStatus } from "./referral";
import { referralStatus } from "../referral.server";

export type ReferralAnswer =
	| { ok: true; status: ReferralStatus }
	| { ok: false; reason: "email" | "unavailable" };

// The page asks with an email; the server answers with that email's link (and lifetime code, if a
// friend has ordered). Nothing here reveals anything about anyone else.
export const loadReferral = createServerFn({ method: "POST" })
	.validator((input: { email: string }): unknown => input)
	.handler(async ({ data }): Promise<ReferralAnswer> => {
		const email =
			typeof data === "object" && data !== null && "email" in data && typeof data.email === "string"
				? data.email.trim().toLowerCase()
				: "";
		if (!emailOk(email)) return { ok: false, reason: "email" };
		try {
			return { ok: true, status: await referralStatus(email) };
		} catch (failure) {
			const body = failure instanceof Error && "body" in failure ? JSON.stringify((failure as { body: unknown }).body) : "";
			console.error("Referral lookup failed", failure instanceof Error ? failure.message : failure, body.slice(0, 400));
			return { ok: false, reason: "unavailable" };
		}
	});
