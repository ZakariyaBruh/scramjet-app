import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Button } from "../ui/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "../ui/empty";
import {
	Sheet,
	SheetBody,
	SheetContent,
	SheetDescription,
	SheetFooter,
	SheetHeader,
	SheetTitle,
} from "../ui/sheet";
import type { CartLine } from "../../lib/cart";
import { useCartStore } from "../../lib/cart";
import {
	type CartQuoteRequest,
	cartLinePrice,
	cartQuoteFor,
	createCartQuotes,
} from "../../lib/checkout/cart-quotes";
import { SERVER_WAIT_MS, within } from "../../lib/checkout/deadline";
import { storeCookies, tabStorage } from "../../lib/checkout/environment";
import {
	cartKeyOf,
	checkoutSearchFor,
	money,
	type PageQuote,
} from "../../lib/checkout/order";
import { quoteOrder } from "../../lib/checkout/order.functions";
import { markCheckoutStart } from "../../lib/checkout/pixel";
import type { HandedQuote } from "../../lib/checkout/quote-handover";
import {
	CHECKOUT_SETTINGS,
	settingsFingerprint,
} from "../../lib/checkout/settings";

type CartDrawerProps = {
	open: boolean;
	onClose: () => void;
};

// The box may sit empty while the buyer types a new number. Only a whole
// number of one or more is saved; the Remove button is what takes a line out.
function QuantityInput({
	line,
	onSaved,
}: {
	line: CartLine;
	onSaved: (quantity: number) => void;
}) {
	const setQuantity = useCartStore((state) => state.setQuantity);
	const [draft, setDraft] = useState(String(line.quantity));

	useEffect(() => {
		setDraft(String(line.quantity));
	}, [line.quantity]);

	return (
		<input
			type="number"
			min={1}
			step={1}
			inputMode="numeric"
			className="h-11 w-16 rounded-lg border border-input bg-background px-3 text-center text-base"
			aria-label={`Quantity of ${line.title}`}
			value={draft}
			onChange={(event) => {
				setDraft(event.target.value);
				const quantity = Math.floor(Number(event.target.value));
				if (event.target.value !== "" && quantity >= 1) {
					setQuantity(line.planId, quantity);
					onSaved(quantity);
				}
			}}
			onBlur={() => setDraft(String(line.quantity))}
		/>
	);
}

async function quoteCart(request: CartQuoteRequest): Promise<PageQuote | null> {
	const answer = await within(
		quoteOrder({
			data: {
				items: request.items,
				promoCode: request.promoCode ?? undefined,
				presentment: request.presentment,
				settings: settingsFingerprint(),
			},
		}),
		SERVER_WAIT_MS,
	);
	if (!("quote" in answer)) return null;
	return {
		...answer.quote,
		addressKey: null,
		presentment: request.presentment,
		promoAsked: request.promoCode,
		deadline: Date.now() + answer.quote.lifetimeMs,
	};
}

// With adaptive pricing an open cart shows its quote's prices; without, or
// until one comes, it shows none, as before.
function useCartQuote(lines: CartLine[], open: boolean): HandedQuote | null {
	const [quote, setQuote] = useState<HandedQuote | null>(null);
	const [ask] = useState(() =>
		createCartQuotes({
			storage: tabStorage,
			picks: storeCookies,
			quote: quoteCart,
			shown: setQuote,
		}),
	);
	const key = cartKeyOf(lines);
	useEffect(() => {
		if (CHECKOUT_SETTINGS.adaptivePricing && open) void ask(lines);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [ask, open, key]);
	return CHECKOUT_SETTINGS.adaptivePricing && open
		? cartQuoteFor(quote, lines)
		: null;
}

export function CartDrawer({ open, onClose }: CartDrawerProps) {
	const lines = useCartStore((state) => state.lines);
	const removeLine = useCartStore((state) => state.removeLine);
	const quote = useCartQuote(lines, open);
	const checkout = checkoutSearchFor(lines);
	// What a screen reader hears when the cart changes under it, and where focus goes
	// when the button that was focused disappears with its line.
	const [note, setNote] = useState("");
	const listRef = useRef<HTMLUListElement>(null);
	const emptyRef = useRef<HTMLHeadingElement>(null);
	const refocusAt = useRef<number | null>(null);
	useEffect(() => {
		if (!open) setNote("");
	}, [open]);
	useEffect(() => {
		if (refocusAt.current === null) return;
		const index = refocusAt.current;
		refocusAt.current = null;
		const buttons = listRef.current?.querySelectorAll<HTMLElement>("[data-remove]");
		const target =
			buttons && buttons.length > 0
				? buttons[Math.min(index, buttons.length - 1)]
				: emptyRef.current;
		target?.focus();
	}, [lines]);

	return (
		<Sheet
			open={open}
			onOpenChange={(next) => {
				if (!next) onClose();
			}}
		>
			<SheetContent side="right" className="max-w-md">
				<SheetHeader className="border-b border-border pb-4">
					<SheetTitle className="t-h3">Cart</SheetTitle>
					<SheetDescription className="sr-only">
						The items in your cart and the way to check out.
					</SheetDescription>
				</SheetHeader>

				<p role="status" className="sr-only">
					{note}
				</p>
				<SheetBody className="px-5 py-5">
					{lines.length === 0 ? (
						<Empty>
							<EmptyHeader>
								<EmptyTitle ref={emptyRef} tabIndex={-1} className="outline-none">
									Your cart is empty
								</EmptyTitle>
								<EmptyDescription>
									Add a product and it will appear here.
								</EmptyDescription>
							</EmptyHeader>
						</Empty>
					) : (
						<ul ref={listRef} className="m-0 flex list-none flex-col gap-6 p-0">
							{lines.map((line) => {
								const price = cartLinePrice(quote, line.planId);
								const [name, ...variant] = line.title.split(" – ");
								return (
									<li key={line.planId} className="grid grid-cols-[4.5rem_1fr_auto] gap-4">
										<div className="frame aspect-square rounded-md">
											{line.image ? (
												<img
													src={line.image}
													alt=""
													width={72}
													height={72}
													className="absolute inset-0"
												/>
											) : null}
										</div>
										<div className="flex min-w-0 flex-col gap-2">
											<div>
												<p className="font-medium leading-snug">{name}</p>
												{variant.length > 0 ? (
													<p className="t-small t-muted">{variant.join(" – ")}</p>
												) : null}
											</div>
											{price ? (
												<p className="t-small t-muted">
													{money(price.units, price.money)}
												</p>
											) : null}
											<QuantityInput
												line={line}
												onSaved={(quantity) =>
													setNote(`Quantity of ${line.title} is now ${quantity}.`)
												}
											/>
										</div>
										<Button
											type="button"
											variant="ghost"
											className="h-11 px-3 text-sm"
											data-remove
											onClick={() => {
												refocusAt.current = lines.findIndex((entry) => entry.planId === line.planId);
												removeLine(line.planId);
												setNote(`${line.title} removed from the cart.`);
											}}
											aria-label={`Remove ${line.title}`}
										>
											Remove
										</Button>
									</li>
								);
							})}
						</ul>
					)}
				</SheetBody>

				{lines.length > 0 ? (
					<SheetFooter className="flex-col items-stretch justify-start gap-3 px-5 py-5">
						{quote ? (
							<p className="flex items-baseline justify-between text-base">
								<span>Subtotal</span>
								<span className="font-semibold">
									{money(quote.subtotal, quote.money)}
								</span>
							</p>
						) : null}
						<p className="t-small t-muted">
							Shipping to the United States is included; to other countries the extra is added at checkout. Each item is made to order:
							it leaves us in one to three business days.
						</p>
						<p className="t-small t-muted">
							We can't take returns for size or a change of mind. Damaged or faulty
							items are replaced or refunded.
						</p>
						{checkout ? (
							<Button asChild size="lg" className="h-12 w-full text-base">
								<Link
									to="/checkout/$planId"
									params={{ planId: checkout.planId }}
									search={{
										quantity: checkout.quantity,
										items: checkout.items,
									}}
									onClick={() => {
										// One press is one started checkout; the checkout page
										// sends it (pixel.ts).
										markCheckoutStart();
										onClose();
									}}
								>
									Check out
								</Link>
							</Button>
						) : null}
					</SheetFooter>
				) : null}
			</SheetContent>
		</Sheet>
	);
}
