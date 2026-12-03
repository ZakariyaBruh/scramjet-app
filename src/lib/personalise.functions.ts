import { createServerFn } from "@tanstack/react-start";
import type { PersonalisedPlan } from "../personalise.server";

// Makes the variant for one date (src/personalise.server.ts) and returns its id for the cart.
export const makePersonalisedPlan = createServerFn({ method: "POST" })
	.validator((input: { planId: string; date: string; message?: string }): unknown => input)
	.handler(async ({ data }): Promise<PersonalisedPlan> => {
		const { personalisedPlan } = await import("../personalise.server");
		const input = (typeof data === "object" && data !== null ? data : {}) as Record<string, unknown>;
		return personalisedPlan(input.planId, input.date, input.message);
	});
