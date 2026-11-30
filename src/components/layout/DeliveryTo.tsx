import { MapPinIcon } from "lucide-react";
import { useState } from "react";
import { storeCookies } from "../../lib/checkout/environment";
import { keepPick } from "../../lib/checkout/quote-handover";
import { countryAt } from "../../lib/location.functions";
import { Button } from "../ui/button";
import { CountryPicker } from "./CountryPicker";

// Where the store prices and ships to: the country list, and a button that takes it from the browser's location.
export function DeliveryTo({ buyerCountry }: { buyerCountry?: string }) {
	const [note, setNote] = useState("");
	const [busy, setBusy] = useState(false);

	function locate() {
		if (!("geolocation" in navigator)) return setNote("This browser can't share its location. Pick a country instead.");
		setBusy(true);
		setNote("Finding your country…");
		navigator.geolocation.getCurrentPosition(
			async (position) => {
				const code = await countryAt({ data: { lat: position.coords.latitude, lon: position.coords.longitude } }).catch(() => null);
				if (!code) {
					setBusy(false);
					return setNote("We couldn't tell the country from that. Pick one instead.");
				}
				keepPick(storeCookies, code);
				window.location.reload();
			},
			() => {
				setBusy(false);
				setNote("Location is off for this site. Pick a country instead.");
			},
			{ timeout: 10000, maximumAge: 600000 },
		);
	}

	return (
		<div className="flex flex-col gap-2">
			<label className="t-small t-muted" htmlFor="delivery-country">
				Deliver to
			</label>
			<div className="flex flex-wrap items-center gap-2">
				<div id="delivery-country-wrap" className="max-w-full [&_select]:max-w-full [&_select]:h-11 [&_select]:rounded-lg [&_select]:border [&_select]:border-border [&_select]:bg-background [&_select]:px-3 [&_select]:text-base">
					<CountryPicker buyerCountry={buyerCountry} />
				</div>
				<Button type="button" variant="outline" className="h-11 px-4 text-base" aria-disabled={busy || undefined} onClick={() => !busy && locate()}>
					<MapPinIcon aria-hidden="true" />
					Use my location
				</Button>
			</div>
			<p role="status" className="t-small t-muted m-0">
				{note}
			</p>
		</div>
	);
}
