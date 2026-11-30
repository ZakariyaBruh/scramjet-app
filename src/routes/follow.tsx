import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { CopyField } from "../components/referral/CopyField";
import { Button } from "../components/ui/button";
import { FOLLOW_PERCENT, INSTAGRAM_HANDLE, INSTAGRAM_URL } from "../lib/follow";
import { loadFollowCode } from "../lib/referral.functions";
import { pageHead } from "../lib/seo";

export const Route = createFileRoute("/follow")({
	head: () =>
		pageHead({
			title: `Follow us on Instagram, get ${FOLLOW_PERCENT}% off`,
			description: `Follow @${INSTAGRAM_HANDLE} on Instagram and get a one-time code for ${FOLLOW_PERCENT}% off one purchase, your first at Moonday.`,
			path: "/follow",
		}),
	component: FollowPage,
});

type State = { step: "idle" } | { step: "loading" } | { step: "done"; code: string; link: string } | { step: "error"; message: string };

function FollowPage() {
	const [email, setEmail] = useState("");
	const [followed, setFollowed] = useState(false);
	const [state, setState] = useState<State>({ step: "idle" });

	async function submit(event: React.FormEvent) {
		event.preventDefault();
		if (!followed) return setState({ step: "error", message: "Tick the box once you've followed us." });
		setState({ step: "loading" });
		const answer = await loadFollowCode({ data: { email } }).catch(() => null);
		if (answer?.ok) setState({ step: "done", code: answer.code, link: answer.link });
		else
			setState({
				step: "error",
				message:
					answer?.reason === "email"
						? "That doesn't look like an email address."
						: answer?.reason === "busy"
							? "Lots of people are asking right now. Try again in a few minutes."
							: answer?.reason === "used"
								? "The code for this email has already been used. It works for one purchase."
								: "We couldn't make your code just now. Try again in a minute.",
			});
	}

	return (
		<section aria-labelledby="follow-title" className="wrap py-12 md:py-20">
			<div className="grid gap-x-6 gap-y-10 lg:grid-cols-12">
				<div className="flex flex-col gap-5 lg:col-span-6">
					<h1 id="follow-title" className="t-display">
						Follow us. Get {FOLLOW_PERCENT}% off.
					</h1>
					<p className="t-lead t-muted measure">
						Follow @{INSTAGRAM_HANDLE} on Instagram and we'll give you a one-time code for {FOLLOW_PERCENT}% off one purchase, your first.
					</p>
					<Button asChild size="lg" className="btn-shine h-12 w-fit px-6 text-base">
						<a href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer">
							Follow @{INSTAGRAM_HANDLE} on Instagram
						</a>
					</Button>
					<ol className="t-muted m-0 flex list-none flex-col gap-2 p-0">
						<li>1. Follow us on Instagram with the button above.</li>
						<li>2. Come back here, tick the box and enter your email.</li>
						<li>3. Use your code at checkout: {FOLLOW_PERCENT}% off one purchase.</li>
					</ol>
				</div>

				<div className="flex flex-col gap-6 lg:col-span-6">
					<h2 className="t-h3 m-0">Then get your code</h2>
					<form onSubmit={submit} className="flex flex-col gap-3" noValidate>
						<label className="t-small flex items-start gap-2">
							<input type="checkbox" checked={followed} onChange={(event) => setFollowed(event.target.checked)} className="mt-1 size-5" />I followed @{INSTAGRAM_HANDLE}
						</label>
						<label htmlFor="follow-email" className="t-small font-medium">
							Your email
						</label>
						<div className="flex flex-col gap-2 sm:flex-row">
							<input
								id="follow-email"
								type="email"
								inputMode="email"
								autoComplete="email"
								required
								value={email}
								onChange={(event) => setEmail(event.target.value)}
								className="h-12 min-w-0 rounded-lg border border-input bg-background px-3 text-base sm:flex-1"
							/>
							<Button type="submit" size="lg" className="h-12 px-6 text-base aria-disabled:opacity-50" aria-disabled={state.step === "loading" || undefined}>
								{state.step === "loading" ? "Making your code…" : "Get my code"}
							</Button>
						</div>
						{state.step === "error" ? (
							<p role="alert" className="t-small text-destructive">
								{state.message}
							</p>
						) : null}
					</form>

					{state.step === "done" ? (
						<div className="flex flex-col gap-4 rounded-xl bg-secondary p-5">
							<CopyField label="Your code" value={state.code} />
							<Button asChild size="lg" className="h-12 w-fit px-6 text-base">
								<a href={state.link}>Shop with my {FOLLOW_PERCENT}% off</a>
							</Button>
						</div>
					) : null}

					<p className="t-small t-muted">
						One code per email, good for one purchase by a new customer. Codes don't combine, and one code applies to each order. We
						can't see who follows on Instagram, so this runs on trust.
					</p>
				</div>
			</div>
		</section>
	);
}
