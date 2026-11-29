import { forwardRef, type ReactNode, useImperativeHandle, useRef } from "react";
import { usePointerVars } from "./usePointerVars";

// A night sky behind its children: stars at three depths that drift against the pointer and twinkle,
// and nothing else. The stars are clipped to their own box (.sky-clip), so the content on top can still
// overflow the section: the hero's date picker hangs out of it.
export const Sky = forwardRef<HTMLElement, { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLElement>>(
	function Sky({ children, className = "", ...rest }, outer) {
		const ref = useRef<HTMLElement>(null);
		useImperativeHandle(outer, () => ref.current as HTMLElement);
		usePointerVars(ref);
		return (
			<section ref={ref} className={`night sky ${className}`} {...rest}>
				<div className="sky-clip" aria-hidden="true">
					<div className="sky-layer sky-stars-far" />
					<div className="sky-layer sky-stars-mid" />
					<div className="sky-layer sky-stars-near" />
				</div>
				{children}
			</section>
		);
	},
);
