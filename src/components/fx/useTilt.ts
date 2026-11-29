import { type PointerEvent } from "react";

// A card that leans toward the pointer and catches a light. Handlers write CSS variables straight to the
// element, so a hover never re-renders React. Touch and "reduce motion" get nothing.
const calm = () =>
	typeof window !== "undefined" &&
	(window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
		!window.matchMedia("(hover: hover) and (pointer: fine)").matches);

export function tiltHandlers(max = 6) {
	return {
		onPointerMove(event: PointerEvent<HTMLElement>) {
			if (calm()) return;
			const el = event.currentTarget;
			const box = el.getBoundingClientRect();
			const x = (event.clientX - box.left) / box.width;
			const y = (event.clientY - box.top) / box.height;
			el.classList.add("is-tilting");
			el.style.setProperty("--ry", `${((x - 0.5) * 2 * max).toFixed(2)}deg`);
			el.style.setProperty("--rx", `${(-(y - 0.5) * 2 * max).toFixed(2)}deg`);
			el.style.setProperty("--gx", `${(x * 100).toFixed(1)}%`);
			el.style.setProperty("--gy", `${(y * 100).toFixed(1)}%`);
		},
		onPointerLeave(event: PointerEvent<HTMLElement>) {
			const el = event.currentTarget;
			el.classList.remove("is-tilting");
			el.style.setProperty("--rx", "0deg");
			el.style.setProperty("--ry", "0deg");
		},
	};
}
