import { CheckIcon, Share2Icon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../ui/button";

/**
 * Sends a page's address on: the phone's share sheet where there is one, otherwise the address goes to the
 * clipboard. What happened is written beside the button, in a status region the screen reader reads out.
 */
export function ShareMoon({
	url,
	title,
	text,
	label = "Share this moon",
	variant = "outline",
	className,
}: {
	url: string;
	title: string;
	text: string;
	label?: string;
	variant?: "outline" | "secondary" | "ghost";
	className?: string;
}) {
	const [note, setNote] = useState("");
	const timer = useRef<number | undefined>(undefined);
	useEffect(() => () => window.clearTimeout(timer.current), []);

	function say(message: string) {
		setNote(message);
		window.clearTimeout(timer.current);
		timer.current = window.setTimeout(() => setNote(""), 3500);
	}

	async function share() {
		const data = { title, text, url };
		if (typeof navigator.share === "function" && (typeof navigator.canShare !== "function" || navigator.canShare(data))) {
			try {
				await navigator.share(data);
				return;
			} catch (failure) {
				// Closing the share sheet is an answer, not a failure.
				if (failure instanceof DOMException && failure.name === "AbortError") return;
			}
		}
		try {
			await navigator.clipboard.writeText(url);
			say("Link copied");
		} catch {
			say("Copy the address from your browser's address bar.");
		}
	}

	return (
		<span className="inline-flex flex-wrap items-center gap-3">
			<Button type="button" variant={variant} className={className ?? "h-12 px-5 text-base"} onClick={() => void share()}>
				{note === "Link copied" ? <CheckIcon aria-hidden="true" /> : <Share2Icon aria-hidden="true" />}
				{label}
			</Button>
			<span role="status" className="t-small t-muted">
				{note}
			</span>
		</span>
	);
}
