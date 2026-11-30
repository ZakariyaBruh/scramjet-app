import { useMotionValueEvent, useReducedMotion, useScroll } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { PHASE_NAMES, phaseAt } from "#/lib/moon";
import { MoonDisc } from "../moon/MoonDisc";
import { Sky } from "./Sky";

const CYCLE_DAYS = 29.53;

// A lunar cycle run by the scroll: the moon is pinned to the screen and goes from new to full to new again
// as the page moves, with the day, the phase and how much is lit counting along. The eight main phases
// light up underneath in turn. With "reduce motion" on it is one still moon.
export function LunarMonth() {
	const ref = useRef<HTMLElement>(null);
	const preference = useReducedMotion();
	// The server can't know the visitor's setting, so the first render is the scrolling one on both sides, and
	// a visitor who asked for less motion gets the still moon as soon as the page is up. (Reading the setting
	// during the first render gave the browser HTML that differed from the server's, and React then threw the
	// server's away and drew the whole page again.)
	const [reduced, setReduced] = useState(false);
	useEffect(() => {
		setReduced(Boolean(preference));
	}, [preference]);
	const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end end"] });
	const [angle, setAngle] = useState(0);
	useEffect(() => {
		if (reduced) setAngle(150);
	}, [reduced]);
	// Re-render only when the moon has moved by at least half a degree.
	useMotionValueEvent(scrollYProgress, "change", (value) => {
		const next = Math.round(value * 360 * 2) / 2;
		setAngle((current) => (current === next ? current : next));
	});
	const phase = phaseAt(angle);
	const day = Math.min(Math.floor((angle / 360) * CYCLE_DAYS) + 1, 30);

	return (
		<Sky
			ref={ref as never}
			aria-labelledby="month-title"
			className="relative"
			style={reduced ? undefined : { height: "260vh" }}
		>
			<div className={reduced ? "wrap py-20" : "wrap sticky top-0 grid h-svh content-center gap-8 py-10 lg:grid-cols-12"}>
				<div className="flex flex-col gap-4 lg:col-span-5">
					<h2 id="month-title" className="t-title">
						One month, one scroll.
					</h2>
					<p className="t-lead t-muted measure">
						A lunar cycle takes 29.5 days. {reduced ? "This is the moon on day 12." : "Scroll to run through all of it."}
					</p>
					<ol aria-hidden="true" className="m-0 hidden list-none flex-wrap gap-2 p-0 lg:flex">
						{PHASE_NAMES.map((name, index) => (
							<li
								key={name}
								className="t-small rounded-full border px-3 py-1 transition-colors duration-200"
								style={{
									borderColor: index === phase.index ? "var(--moon)" : "rgba(255,255,255,0.15)",
									color: index === phase.index ? "var(--deep)" : "var(--moon-muted)",
									background: index === phase.index ? "var(--moon)" : "transparent",
								}}
							>
								{name}
							</li>
						))}
					</ol>
				</div>
				<div aria-hidden="true" className="flex flex-col items-center gap-6 lg:col-span-7">
					<div className="moon-stage">
						<MoonDisc
							angle={angle}
							lit="var(--moon)"
							shadow="var(--deep-raised)"
							ring="var(--moon-muted)"
							ringWidth={0.5}
							className="size-[min(62vw,34svh,26rem)]"
						/>
					</div>
					<p className="t-title text-center tabular-nums">
						Day {day} <span className="t-muted">of 29.5</span>
					</p>
					<p className="t-lead t-muted text-center">
						{phase.name}, {Math.round(phase.lit * 100)}% lit
					</p>
				</div>
			</div>
		</Sky>
	);
}
