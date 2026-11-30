import { Link } from "@tanstack/react-router";
import { Button } from "../ui/button";
import { FOLLOW_PERCENT, FRIEND_PERCENT, REFERRER_PERCENT } from "../../lib/offers";

// Under the buy buttons, where the choice is made: the two ways to pay less, each with the page that explains it.
export function ProductOffers() {
	return (
		<ul
			aria-label="Ways to save"
			className="m-0 flex list-none flex-col divide-y divide-border rounded-xl border border-border p-0"
		>
			<li className="flex items-center justify-between gap-4 px-4 py-2">
				<p className="t-small m-0">
					<span className="font-semibold">{FOLLOW_PERCENT}% off</span> one purchase when you follow us on Instagram
				</p>
				<Button asChild size="sm" variant="outline" className="h-9 shrink-0 px-3 text-sm">
					<Link to="/follow">Get my code</Link>
				</Button>
			</li>
			<li className="flex items-center justify-between gap-4 px-4 py-1.5">
				<p className="t-small m-0">
					<span className="font-semibold">Give a friend {FRIEND_PERCENT}%</span>, get {REFERRER_PERCENT}% off for good
				</p>
				<Link to="/refer" className="offer-link t-small shrink-0 font-medium">
					<span className="link-draw">How it works</span>
				</Link>
			</li>
		</ul>
	);
}
