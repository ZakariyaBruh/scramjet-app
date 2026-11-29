import { type RefObject, useEffect } from "react";

// Writes the pointer's position over an element as two CSS variables, --px and --py, each from -1 to 1,
// eased toward the pointer on every frame. Styles do the moving (transform only), so nothing re-renders.
// Does nothing for touch, or when the visitor has asked for less motion.
export function usePointerVars(ref: RefObject<HTMLElement | null>) {
	useEffect(() => {
		const el = ref.current;
		if (!el) return;
		if (
			window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
			!window.matchMedia("(hover: hover) and (pointer: fine)").matches
		) {
			return;
		}
		let tx = 0;
		let ty = 0;
		let x = 0;
		let y = 0;
		let frame = 0;
		const step = () => {
			x += (tx - x) * 0.08;
			y += (ty - y) * 0.08;
			el.style.setProperty("--px", x.toFixed(3));
			el.style.setProperty("--py", y.toFixed(3));
			frame = Math.abs(tx - x) > 0.002 || Math.abs(ty - y) > 0.002 ? requestAnimationFrame(step) : 0;
		};
		const move = (event: PointerEvent) => {
			const box = el.getBoundingClientRect();
			tx = ((event.clientX - box.left) / box.width) * 2 - 1;
			ty = ((event.clientY - box.top) / box.height) * 2 - 1;
			if (!frame) frame = requestAnimationFrame(step);
		};
		const leave = () => {
			tx = 0;
			ty = 0;
			if (!frame) frame = requestAnimationFrame(step);
		};
		el.addEventListener("pointermove", move);
		el.addEventListener("pointerleave", leave);
		return () => {
			el.removeEventListener("pointermove", move);
			el.removeEventListener("pointerleave", leave);
			cancelAnimationFrame(frame);
		};
	}, [ref]);
}
