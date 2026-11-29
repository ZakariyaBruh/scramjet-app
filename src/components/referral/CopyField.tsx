import { useId, useState } from "react";
import { Button } from "../ui/button";

// A read-only field with a button that copies it, and says so.
export function CopyField({ label, value }: { label: string; value: string }) {
	const id = useId();
	const [copied, setCopied] = useState(false);
	return (
		<div className="flex flex-col gap-2">
			<label htmlFor={id} className="t-small font-medium">
				{label}
			</label>
			<div className="flex flex-col gap-2 sm:flex-row">
				<input
					id={id}
					readOnly
					value={value}
					onFocus={(event) => event.currentTarget.select()}
					className="h-12 min-w-0 rounded-lg border border-input bg-background px-3 text-base sm:flex-1"
				/>
				<Button
					type="button"
					size="lg"
					variant="outline"
					className="h-12 px-6 text-base"
					onClick={async () => {
						try {
							await navigator.clipboard.writeText(value);
							setCopied(true);
							window.setTimeout(() => setCopied(false), 2000);
						} catch {
							// Clipboard blocked: the field is selected on focus, so it can be copied by hand.
						}
					}}
				>
					{copied ? "Copied" : "Copy"}
				</Button>
			</div>
			<span role="status" className="sr-only">
				{copied ? `${label} copied` : ""}
			</span>
		</div>
	);
}
