// The contact form: what can be asked about, and the limits on what is sent.
export const CONTACT_TOPICS = [
	{ value: "order", label: "A question about my order" },
	{ value: "fault", label: "Something arrived damaged or faulty" },
	{ value: "sizing", label: "Help with sizing" },
	{ value: "referral", label: "My referral discount" },
	{ value: "other", label: "Something else" },
] as const;

export type ContactTopic = (typeof CONTACT_TOPICS)[number]["value"];

export const CONTACT_LIMITS = {
	name: 80,
	email: 120,
	order: 60,
	messageMin: 10,
	message: 1500,
} as const;

export const topicLabel = (value: string): string =>
	CONTACT_TOPICS.find((topic) => topic.value === value)?.label ?? "Something else";
