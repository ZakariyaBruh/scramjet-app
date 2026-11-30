import { createFileRoute } from "@tanstack/react-router";
import { AnimatePresence, motion } from "framer-motion";
import { useState } from "react";
import { MoonDisc } from "../components/moon/MoonDisc";
import { MorphingButton, type ButtonStatusState } from "../components/ui/morphing-button";
import { CONTACT_LIMITS, CONTACT_TOPICS } from "../lib/contact";
import { loadContactToken, submitContact } from "../lib/contact.functions";
import { pageHead } from "../lib/seo";

export const Route = createFileRoute("/contact")({
	loader: () => loadContactToken(),
	head: () =>
		pageHead({
			title: "Contact",
			description: "Send Moonday a message about an order, sizing, shipping or anything else. We reply by email.",
			path: "/contact",
		}),
	component: ContactPage,
});

const MESSAGES = {
	invalid: "Check your name, your email and that your message is at least 10 characters.",
	slow: "That took too long, or came too fast. Reload the page and send it again.",
	busy: "You've sent a few messages already. Try again a little later.",
	unavailable: "We couldn't send that just now. Try again in a minute.",
} as const;

const field =
	"w-full rounded-lg border border-input bg-background px-3 text-base transition-colors duration-150 focus-visible:border-foreground";

// The moon waxes from new to full once the message has gone.
function Sent({ name, email }: { name: string; email: string }) {
	return (
		<motion.div
			initial={{ opacity: 0, y: 16 }}
			animate={{ opacity: 1, y: 0 }}
			transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
			className="flex flex-col items-start gap-5 rounded-xl bg-secondary p-6"
			role="status"
		>
			<motion.div
				initial={{ rotate: -20, scale: 0.8 }}
				animate={{ rotate: 0, scale: 1 }}
				transition={{ type: "spring", visualDuration: 0.6, bounce: 0.3 }}
			>
				<MoonDisc angle={180} size={56} lit="var(--moon)" shadow="var(--deep)" ring="var(--deep)" ringWidth={3} />
			</motion.div>
			<h2 className="t-title">Message sent.</h2>
			<p className="t-lead t-muted measure">
				Thanks, {name}. We'll reply to {email}. If you have an order number, keep it handy.
			</p>
		</motion.div>
	);
}

function ContactPage() {
	const token = Route.useLoaderData();
	const [status, setStatus] = useState<ButtonStatusState>("idle");
	const [problem, setProblem] = useState<string | null>(null);
	const [sent, setSent] = useState<{ name: string; email: string } | null>(null);

	async function submit(event: React.FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (status === "loading") return;
		const form = new FormData(event.currentTarget);
		const data = Object.fromEntries(form.entries()) as Record<string, string>;
		setProblem(null);
		setStatus("loading");
		const result = await submitContact({ data: { ...data, token } }).catch(() => "unavailable" as const);
		if (result === "sent") {
			setStatus("success");
			setSent({ name: data.name.trim(), email: data.email.trim() });
			return;
		}
		setStatus("error");
		setProblem(MESSAGES[result]);
		window.setTimeout(() => setStatus("idle"), 1800);
	}

	return (
		<section aria-labelledby="contact-title" className="wrap py-12 md:py-20">
			<div className="grid gap-x-6 gap-y-10 lg:grid-cols-12">
				<div className="flex flex-col gap-5 lg:col-span-5">
					<h1 id="contact-title" className="t-display">
						Say hello.
					</h1>
					<p className="t-lead t-muted measure">
						A question about an order, a size, a fault or anything else: send it here and we'll reply by
						email. Including your order number helps.
					</p>
				</div>

				<div className="lg:col-span-7">
					<AnimatePresence mode="wait" initial={false}>
						{sent ? (
							<Sent key="sent" name={sent.name} email={sent.email} />
						) : (
							<motion.form
								key="form"
								onSubmit={submit}
								noValidate
								exit={{ opacity: 0, y: -12, transition: { duration: 0.2 } }}
								className="grid gap-5"
							>
								<div className="grid gap-5 sm:grid-cols-2">
									<div className="flex flex-col gap-2">
										<label htmlFor="c-name" className="t-small font-medium">
											Your name
										</label>
										<input id="c-name" name="name" required maxLength={CONTACT_LIMITS.name} autoComplete="name" className={`${field} h-12`} />
									</div>
									<div className="flex flex-col gap-2">
										<label htmlFor="c-email" className="t-small font-medium">
											Your email
										</label>
										<input
											id="c-email"
											name="email"
											type="email"
											inputMode="email"
											required
											maxLength={CONTACT_LIMITS.email}
											autoComplete="email"
											className={`${field} h-12`}
										/>
									</div>
								</div>

								<div className="grid gap-5 sm:grid-cols-2">
									<div className="flex flex-col gap-2">
										<label htmlFor="c-topic" className="t-small font-medium">
											What is it about?
										</label>
										<select id="c-topic" name="topic" defaultValue="order" className={`${field} h-12`}>
											{CONTACT_TOPICS.map((topic) => (
												<option key={topic.value} value={topic.value}>
													{topic.label}
												</option>
											))}
										</select>
									</div>
									<div className="flex flex-col gap-2">
										<label htmlFor="c-order" className="t-small font-medium">
											Order number <span className="t-muted font-normal">(if you have one)</span>
										</label>
										<input id="c-order" name="order" maxLength={CONTACT_LIMITS.order} className={`${field} h-12`} />
									</div>
								</div>

								<div className="flex flex-col gap-2">
									<label htmlFor="c-message" className="t-small font-medium">
										Your message
									</label>
									<textarea
										id="c-message"
										name="message"
										required
										minLength={CONTACT_LIMITS.messageMin}
										maxLength={CONTACT_LIMITS.message}
										rows={6}
										className={`${field} resize-y py-3`}
									/>
								</div>

								{/* Hidden from people; a bot that fills every field fills this one too. */}
								<div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
									<label htmlFor="c-website">Leave this empty</label>
									<input id="c-website" name="website" tabIndex={-1} autoComplete="off" />
								</div>

								{problem ? (
									<p role="alert" className="t-small text-destructive">
										{problem}
									</p>
								) : null}

								<div>
									<MorphingButton
										type="submit"
										status={status}
										disabled={status === "loading"}
										idleText="Send message"
										loadingText="Sending"
										successText="Sent"
										errorText="Not sent"
										className="h-12 w-full sm:w-auto"
									/>
								</div>
							</motion.form>
						)}
					</AnimatePresence>
				</div>
			</div>
		</section>
	);
}
