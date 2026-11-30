import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { FIRST_YEAR, LAST_YEAR } from "../../lib/moon-day.ts";
import { Button } from "../ui/button";
import { DatePicker } from "../ui/date-picker";

const isoOf = (day: Date) =>
	`${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;

/** Pick a day and open its page: the way into /moon/<date> from a page that has no date yet. */
export function DateLookup({ className = "" }: { className?: string }) {
	const navigate = useNavigate();
	const [day, setDay] = useState<Date | null>(null);
	return (
		<form
			className={`flex flex-wrap items-center gap-3 ${className}`}
			onSubmit={(event) => {
				event.preventDefault();
				if (day) void navigate({ to: "/moon/$date", params: { date: isoOf(day) } });
			}}
		>
			<DatePicker
				value={day}
				onChange={setDay}
				placeholder="Pick a date"
				className="min-w-52 flex-1 sm:flex-none"
				side="bottom"
				yearRange={[FIRST_YEAR, LAST_YEAR]}
			/>
			<Button
				type="submit"
				variant="secondary"
				// aria-disabled, not disabled: a disabled button under the keyboard's focus drops it to the page.
				aria-disabled={!day || undefined}
				className="btn-shine h-11 px-5 text-base aria-disabled:cursor-default aria-disabled:opacity-50"
			>
				{day ? "Show the moon" : "Pick a date first"}
			</Button>
		</form>
	);
}
