import { animate, useMotionValue, useMotionValueEvent, useReducedMotion } from "framer-motion";
import { useLayoutEffect, useState } from "react";
import { MoonDisc } from "./MoonDisc";

// A moon that runs through a cycle on arrival and settles on its phase. The first render is the finished
// moon (the server's), so nothing differs at hydration; with "reduce motion" on it stays put.
export function SweepMoon({ angle, label, className }: { angle: number; label: string; className?: string }) {
	const reduced = useReducedMotion();
	const value = useMotionValue(angle);
	const [drawn, setDrawn] = useState(angle);
	useMotionValueEvent(value, "change", (v) => setDrawn(v));
	useLayoutEffect(() => {
		if (reduced) return;
		value.jump(angle - 340);
		const controls = animate(value, angle, { duration: 2.4, ease: [0.22, 1, 0.36, 1] });
		return () => controls.stop();
	}, [angle, reduced, value]);
	return (
		<MoonDisc angle={drawn} lit="var(--moon)" shadow="var(--deep-raised)" ring="var(--moon-muted)" ringWidth={0.5} label={label} className={className} />
	);
}
