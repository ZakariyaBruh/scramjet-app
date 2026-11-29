import { createServerFn } from "@tanstack/react-start";
import { contactToken, sendContact, type ContactResult } from "../contact.server";

// Handed to the form when it opens. A message is only taken if it comes back signed and aged.
export const loadContactToken = createServerFn({ method: "GET" }).handler(
	async (): Promise<string> => contactToken(),
);

export const submitContact = createServerFn({ method: "POST" })
	.validator((input: Record<string, unknown>): Record<string, unknown> => input)
	.handler(async ({ data }): Promise<ContactResult> => {
		try {
			return await sendContact(typeof data === "object" && data !== null ? data : {});
		} catch (failure) {
			console.error("Contact form failed", failure instanceof Error ? failure.message : failure);
			return "unavailable";
		}
	});
