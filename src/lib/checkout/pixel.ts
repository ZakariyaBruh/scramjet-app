import { amountDue, type Order, type Quote, shownMoney } from "./order";

// Tracking tools the seller installs read product views, cart adds and checkout
// starts from the Whop pixel hosting injects. The preview may have none.
export function trackPixel(event: string, data: Record<string, unknown>) {
	const pixel: unknown = Reflect.get(globalThis, "whop");
	if (
		typeof pixel !== "object" ||
		pixel === null ||
		!("track" in pixel) ||
		typeof pixel.track !== "function"
	) {
		return;
	}
	pixel.track(event, data);
}

// A started checkout is one press of the cart's Check out button, not one load
// of the checkout page. Whop's pixel guide says to fire a conversion after the
// action and once per action, never because a page loaded that a visitor can
// open without the action: a refresh, a link opened cold, or the page sending
// itself on after a line changed are not starts. So the cart marks the press
// here, with the id the event will carry, and the checkout page takes the mark
// when it opens and sends the event once. The mark is kept in memory, which a
// refresh empties, and in the tab's storage, which carries it across a
// reload that is part of the press itself (a new build loading while the
// buyer pressed Check out).
const START_KEY = "moonday:checkout-start";

// A mark the page did not take within this long belongs to a press that led
// nowhere (a link opened in another tab), not to the page loading now.
const START_FRESH_MS = 5 * 60 * 1000;

type Start = { id: string; at: number };

let pending: Start | null = null;

function newStartId(): string {
	const random =
		globalThis.crypto?.randomUUID?.() ??
		`${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
	return `checkout_${random}`;
}

// Called by the cart when Check out is pressed.
export function markCheckoutStart(): void {
	pending = { id: newStartId(), at: Date.now() };
	try {
		window.sessionStorage.setItem(START_KEY, JSON.stringify(pending));
	} catch {
		// Storage blocked (a private window, a framed page): the mark in memory
		// still serves a press that leads to the checkout page without a reload.
	}
}

// Called by the checkout page when it opens: the id of the press that led here,
// or null when none did. A mark can be taken once.
export function takeCheckoutStart(): string | null {
	let mark: unknown = pending;
	pending = null;
	try {
		const stored = window.sessionStorage.getItem(START_KEY);
		window.sessionStorage.removeItem(START_KEY);
		if (!mark && stored) mark = JSON.parse(stored);
	} catch {
		// Blocked storage, or a mark that does not read: no start.
	}
	if (
		typeof mark !== "object" ||
		mark === null ||
		!("id" in mark) ||
		!("at" in mark) ||
		typeof mark.id !== "string" ||
		typeof mark.at !== "number"
	) {
		return null;
	}
	return Date.now() - mark.at <= START_FRESH_MS ? mark.id : null;
}

// An event names one variant, so a cart of several sends only its total. Whop
// counts each event name and id once, so the id is the start's own: a retry of
// this one start collapses into it, and the next press has a new id.
export function trackCheckoutStart(
	order: Order,
	quote: Quote | null,
	eventId: string,
) {
	const due = amountDue(order, quote);
	const [line, ...others] = order.lines;
	trackPixel("initiate_checkout", {
		...(line && others.length === 0
			? { variant_id: line.planId, product_id: line.productId }
			: {}),
		value: due.amount / 10 ** shownMoney(order, quote).decimals,
		currency: due.currency.toUpperCase(),
		event_id: eventId,
	});
}
