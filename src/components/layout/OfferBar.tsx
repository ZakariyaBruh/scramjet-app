import { Link } from "@tanstack/react-router";
import { useEffect, useId, useState } from "react";
import { Button } from "#/components/ui/button";
import { tabStorage } from "#/lib/checkout/environment";
import { landingLinkInputs } from "#/lib/checkout/link-codes";
import { FOLLOW_PERCENT, FRIEND_PERCENT, REFERRER_PERCENT, linkOfferText } from "#/lib/offers";

// The strip above every page. The Instagram offer is the one a new visitor can act on, so it leads, with a button.
// The give-and-get offer needs an order first: it is a plain link beside it, on screens with the room. A visitor who
// has come by a link that carries one of our codes is told what it gave them instead, since that is the offer they
// are already holding.
export function OfferBar() {
	const [arrived, setArrived] = useState<string | null>(null);
	// The tab's kept codes live in session storage, which the server render can't see: read them after mounting.
	useEffect(() => {
		setArrived(linkOfferText(landingLinkInputs({}, tabStorage, "").promoCode));
	}, []);
	const offerId = useId();

	return (
		<section aria-label="Offers" className="offer-bar night">
			<div className="wrap offer-bar-inner">
				{arrived ? (
					<>
						<p className="m-0 py-2 text-center">{arrived} It's applied when you check out.</p>
						{/* On a phone the message already fills the bar, and the page's own buttons are right below it. */}
						<Link to="/collections/$label" params={{ label: "all" }} className="offer-link max-sm:hidden">
							<span className="link-draw">Shop all products</span>
						</Link>
					</>
				) : (
					<>
						<p id={offerId} className="m-0 py-2">
							Follow us<span className="hidden sm:inline"> on Instagram</span>, get {FOLLOW_PERCENT}% off
							<span className="hidden md:inline"> your first order</span>
						</p>
						<Button asChild size="sm" variant="secondary" className="h-8 px-3 text-[0.8125rem] font-semibold">
							<Link to="/follow" aria-describedby={offerId}>
								Get my code
							</Link>
						</Button>
						<span aria-hidden="true" className="offer-sep max-md:hidden" />
						<Link to="/refer" className="offer-link max-md:hidden" activeProps={{ "aria-current": "page" }}>
							<span className="link-draw">
								Give a friend {FRIEND_PERCENT}%, get {REFERRER_PERCENT}% for good
							</span>
						</Link>
					</>
				)}
			</div>
		</section>
	);
}
