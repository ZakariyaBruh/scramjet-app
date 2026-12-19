import { ShoppingBagIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { cleanMessage, type LayoutName, LAYOUTS, MESSAGE_MAX, parseBirthday } from "../../lib/birthday-art.ts";
import { makePersonalisedPlan } from "../../lib/personalise.functions";
import { useCartStore } from "../../lib/cart";
import { DatePicker } from "../ui/date-picker";
import { MorphingButton, type ButtonStatusState } from "../ui/morphing-button";

const isoOf = (day: Date) =>
	`${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;

const REASONS: Record<string, string> = {
	date: "That date can't be used. Pick a day between 1900 and 2100.",
	busy: "Too many tries from here just now. Wait a few minutes and try again.",
	product: "This one can't be made to order right now.",
	unavailable: "We couldn't make that just now. Try again in a minute.",
};

/**
 * The buying block of a birthday product: pick a date, see exactly what will be made, add it to the cart. The
 * picture is drawn by the same code that makes the print file. Adding makes a variant for the date on Whop
 * (src/personalise.server.ts) and puts that variant in the cart.
 */
export function BirthdayBuy({
	layout,
	templatePlanId,
	productTitle,
	image,
	onAdd,
	initialDate,
}: {
	layout: LayoutName | null;
	templatePlanId: string;
	productTitle: string;
	image: string | null;
	onAdd: () => void;
	/** A date the page was opened with ("1996-03-10"), as when the home page sends one. */
	initialDate?: string;
}) {
	const addLine = useCartStore((state) => state.addLine);
	const openCart = useCartStore((state) => state.openCart);
	const [day, setDay] = useState<Date | null>(() => {
		const given = parseBirthday(initialDate);
		return given ? new Date(given.year, given.month - 1, given.day) : null;
	});
	const [typed, setTyped] = useState("");
	const [preview, setPreview] = useState<string | null>(null);
	const [status, setStatus] = useState<ButtonStatusState>("idle");
	const [problem, setProblem] = useState<string | null>(null);

	// An optional line under the date, on the things with room for one (not the pin, the magnet or the cap).
	const canMessage = layout ? LAYOUTS[layout].message : false;
	const message = canMessage ? cleanMessage(typed) : null;

	// The drawing code is loaded when a date is picked, not with the page.
	useEffect(() => {
		if (!day || !layout) {
			setPreview(null);
			return;
		}
		let current = true;
		import("../../lib/birthday-art.ts").then((art) => {
			const made = art.birthdayArt(layout, isoOf(day), message);
			if (current) setPreview(made ? art.svgDataUrl(made.svg) : null);
		});
		return () => {
			current = false;
		};
	}, [day, layout, message]);

	// Pale ink (and anything with its own deep ground) is shown on deep navy, navy ink on white.
	const shape = layout ? LAYOUTS[layout] : null;
	const dark = shape?.ground === "dark";

	async function add() {
		if (!day) return;
		setProblem(null);
		setStatus("loading");
		const answer = await makePersonalisedPlan({ data: { planId: templatePlanId, date: isoOf(day), ...(message ? { message } : {}) } }).catch(() => null);
		if (!answer?.ok) {
			setStatus("idle");
			setProblem(REASONS[answer?.reason ?? "unavailable"] ?? REASONS.unavailable!);
			return;
		}
		onAdd();
		addLine({ planId: answer.planId, title: `${productTitle} – ${answer.lineTitle}${message ? `, "${message}"` : ""}`, quantity: 1, image: image ?? undefined });
		setStatus("success");
		window.setTimeout(() => {
			openCart();
			setStatus("idle");
		}, 400);
	}

	return (
		<div className="flex flex-col gap-4">
			<div role="group" aria-labelledby="birthday-date-label" className="flex flex-col gap-2">
				<p id="birthday-date-label" className="t-small m-0 font-medium">
					Your date
				</p>
				<DatePicker
					value={day}
					onChange={(picked) => {
						setDay(picked);
						setProblem(null);
					}}
					placeholder="Pick a date"
					className="w-full sm:w-72"
					side="bottom"
					yearRange={[1900, 2100]}
				/>
				<p className="t-small t-muted">A birthday, an anniversary, the day you met. We draw the moon as it was that day.</p>
			</div>

			{canMessage ? (
				<div className="flex flex-col gap-2">
					<label htmlFor="birthday-message" className="t-small m-0 font-medium">
						Add a message <span className="t-muted font-normal">(optional)</span>
					</label>
					<input
						id="birthday-message"
						type="text"
						value={typed}
						maxLength={MESSAGE_MAX}
						onChange={(event) => setTyped(event.target.value)}
						autoComplete="off"
						placeholder="Happy birthday, Sam"
						className="h-12 w-full rounded-lg border border-input bg-background px-3 text-base sm:w-96"
					/>
					<p className="t-small t-muted m-0">
						Printed under the date, as typed. Up to {MESSAGE_MAX} letters, numbers and keyboard symbols.
					</p>
				</div>
			) : null}

			{day && shape ? (
				<figure className="m-0 flex flex-col gap-2">
					<div
						className={`frame overflow-hidden rounded-lg ${dark ? "bg-[var(--deep)]" : "bg-white"}`}
						style={{ aspectRatio: `${shape.width} / ${shape.height}`, maxWidth: dark ? "16rem" : "20rem" }}
					>
						{preview ? <img src={preview} alt={`Preview of what will be made for ${isoOf(day)}`} className="size-full object-contain" /> : null}
					</div>
					<figcaption className="t-small t-muted">This is exactly what we'll make. Check the date{canMessage ? " and message" : ""}: they can't be changed once it's made.</figcaption>
				</figure>
			) : null}

			<MorphingButton
				type="button"
				status={status}
				disabled={!day || status !== "idle"}
				idleText={day ? "Add to cart" : "Pick a date first"}
				loadingText="Adding"
				successText="Added to cart"
				idleIcon={<ShoppingBagIcon className="size-4" />}
				className="w-full"
				onClick={add}
			/>
			<span role="status" className="sr-only">
				{status === "success" ? `${productTitle} added to cart` : ""}
			</span>
			{problem ? (
				<p role="alert" className="t-small text-destructive">
					{problem}
				</p>
			) : null}
		</div>
	);
}
