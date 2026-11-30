import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { CopyField } from "../components/referral/CopyField";
import { ShareLink } from "../components/referral/ShareLink";
import { Button } from "../components/ui/button";
import { FRIEND_PERCENT, REFERRER_PERCENT, type ReferralStatus } from "../lib/referral";
import { loadReferral } from "../lib/referral.functions";
import { pageHead } from "../lib/seo";

export const Route = createFileRoute("/refer")({
	head: () =>
		pageHead({
			title: `Give ${FRIEND_PERCENT}%, get ${REFERRER_PERCENT}%`,
			description: `Send a friend your link: they get ${FRIEND_PERCENT}% off a first order, and you get ${REFERRER_PERCENT}% off everything you buy once they've ordered.`,
			path: "/refer",
		}),
	component: ReferPage,
});

type State =
	| { step: "idle" }
	| { step: "loading" }
	| { step: "done"; status: ReferralStatus }
	| { step: "error"; message: string };

function ReferPage() {
	const [email, setEmail] = useState("");
	const [state, setState] = useState<State>({ step: "idle" });

	async function submit(event: React.FormEvent) {
		event.preventDefault();
		setState({ step: "loading" });
		const answer = await loadReferral({ data: { email } }).catch(() => null);
		if (answer?.ok) setState({ step: "done", status: answer.status });
		else
			setState({
				step: "error",
				message:
					answer?.reason === "email"
						? "That doesn't look like an email address."
						: answer?.reason === "no-order" || answer?.reason === "unpaid"
							? "We can't find a paid order for that email yet. Use the email you ordered with. Your link is also on your order confirmation page."
							: "We couldn't make your link just now. Try again in a minute.",
			});
	}

	return (
		<section aria-labelledby="refer-title" className="wrap py-12 md:py-20">
			<div className="grid gap-x-6 gap-y-10 lg:grid-cols-12">
				<div className="flex flex-col gap-5 lg:col-span-6">
					<h1 id="refer-title" className="t-display">
						Give {FRIEND_PERCENT}%. Get {REFERRER_PERCENT}% for good.
					</h1>
					<p className="t-lead t-muted measure">
						Once you've ordered, you get a link. A friend who orders with it gets {FRIEND_PERCENT}% off their
						first order. When they have, you get {REFERRER_PERCENT}% off everything you buy from us, for good. One friend is enough.
					</p>
					<ol className="t-muted m-0 flex list-none flex-col gap-2 p-0">
						<li>1. Order something. Your link appears on the confirmation page.</li>
						<li>2. Send it to a friend. They get {FRIEND_PERCENT}% off their first order, with no code to type.</li>
						<li>3. When they order, come back here with your email for your lifetime {REFERRER_PERCENT}%.</li>
					</ol>
				</div>

				<div className="flex flex-col gap-6 lg:col-span-6">
					<form onSubmit={submit} className="flex flex-col gap-3" noValidate>
						<label htmlFor="refer-email" className="t-small font-medium">
							The email you ordered with
						</label>
						<div className="flex flex-col gap-2 sm:flex-row">
							<input
								id="refer-email"
								type="email"
								inputMode="email"
								autoComplete="email"
								required
								value={email}
								onChange={(event) => setEmail(event.target.value)}
								className="h-12 min-w-0 rounded-lg border border-input bg-background px-3 text-base sm:flex-1"
							/>
							<Button
								type="submit"
								size="lg"
								className="h-12 px-6 text-base aria-disabled:opacity-50"
								aria-disabled={state.step === "loading" || undefined}
							>
								{state.step === "loading" ? "Getting your link…" : "Get my link"}
							</Button>
						</div>
						{state.step === "error" ? (
							<p role="alert" className="t-small text-destructive">
								{state.message}
							</p>
						) : null}
					</form>

					{state.step === "done" ? (
						<div className="flex flex-col gap-6 rounded-xl bg-secondary p-5">
							<CopyField label="Your link to share" value={state.status.link} />
							<ShareLink link={state.status.link} />
							{state.status.lifetime ? (
								<div className="flex flex-col gap-3 border-t border-border pt-5">
									<h2 className="t-h3">A friend has ordered. Your {REFERRER_PERCENT}% is on.</h2>
									<CopyField label="Your lifetime code" value={state.status.lifetime.code} />
									<Button asChild size="lg" className="h-12 w-fit px-6 text-base">
										<a href={state.status.lifetime.link}>Shop with my {REFERRER_PERCENT}% off</a>
									</Button>
									<p className="t-small t-muted">
										The code works for anyone who has it, so keep it to yourself.
									</p>
								</div>
							) : (
								<p className="t-small t-muted">
									No friend has ordered with your link yet. Come back to this page with the same
									email once one has.
								</p>
							)}
						</div>
					) : null}

					<p className="t-small t-muted">
						Friends must be new customers. The friend's discount is a little smaller than yours because
						their order is the first one we see from them. Discounts don't combine, and one code applies
						to each order.
					</p>
				</div>
			</div>
		</section>
	);
}
