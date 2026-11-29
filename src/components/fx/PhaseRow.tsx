import { animate, useInView, useReducedMotion } from "framer-motion";
import { useLayoutEffect, useRef, useState } from "react";
import { MoonDisc } from "../moon/MoonDisc";

const ANGLES = [0, 45, 90, 135, 180, 225, 270, 315];

// One moon that goes from new to its own phase when it comes into view, then floats.
function RisingMoon({ target, delay }: { target: number; delay: number }) {
	const ref = useRef<HTMLDivElement>(null);
	const inView = useInView(ref, { once: true, margin: "0px 0px -15% 0px" });
	const reduced = useReducedMotion();
	const [angle, setAngle] = useState(target);
	// Before paint, so a moon below the fold waits as a dark disc instead of flashing its phase first.
	useLayoutEffect(() => {
		if (!reduced) setAngle(0);
	}, [reduced]);
	useLayoutEffect(() => {
		if (!inView || reduced) return;
		const controls = animate(0, target, {
			duration: 1.5,
			delay,
			ease: [0.16, 1, 0.3, 1],
			onUpdate: setAngle,
		});
		return () => controls.stop();
	}, [inView, reduced, target, delay]);
	return (
		<div ref={ref} className="floaty min-w-0 max-w-24 flex-1" style={{ animationDelay: `${delay + 1.5}s` }}>
			<MoonDisc
				angle={angle}
				size={56}
				lit="var(--moon)"
				shadow="var(--deep-raised)"
				className="h-auto w-full"
			/>
		</div>
	);
}

// The eight main phases in a row, each waxing in turn.
export function PhaseRow() {
	return (
		<div className="flex w-full items-center justify-between gap-1 sm:gap-2" aria-hidden="true">
			{ANGLES.map((angle, index) => (
				<RisingMoon key={angle} target={angle} delay={index * 0.09} />
			))}
		</div>
	);
}
