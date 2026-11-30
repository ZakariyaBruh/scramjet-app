import { useEffect, useState } from "react";
import { FRIEND_PERCENT } from "../../lib/offers";
import { Button } from "../ui/button";

// The ways to send a person's link on: the phone's own share sheet where the browser has one (it reaches their
// messages, WhatsApp and the rest), and an email either way. Copying stays with the field above it.
export function ShareLink({ link }: { link: string }) {
	// Only the browser knows whether it can share: ask after mounting so the server's page and the first render agree.
	const [canShare, setCanShare] = useState(false);
	useEffect(() => {
		setCanShare(typeof navigator.share === "function");
	}, []);

	const subject = `${FRIEND_PERCENT}% off at Moonday`;
	const text = `Moonday puts the real moon from any day on a poster, mug or tee. This link takes ${FRIEND_PERCENT}% off your first order.`;
	const mail = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(`${text}\n\n${link}`)}`;

	return (
		<div className="flex flex-wrap gap-2">
			{canShare ? (
				<Button
					type="button"
					size="lg"
					className="h-12 px-6 text-base"
					onClick={async () => {
						try {
							await navigator.share({ title: subject, text, url: link });
						} catch {
							// The sheet was closed without sending: nothing to say.
						}
					}}
				>
					Share your link
				</Button>
			) : null}
			<Button asChild size="lg" variant="outline" className="h-12 px-6 text-base">
				<a href={mail}>Email it</a>
			</Button>
		</div>
	);
}
