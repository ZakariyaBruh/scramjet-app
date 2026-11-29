import { litPath } from "#/lib/moon";

type MoonDiscProps = {
	/** The moon's elongation in degrees: 0 new, 90 first quarter, 180 full. */
	angle: number;
	/** Pixel size of the square the disc is drawn in. */
	size?: number;
	/** Fill for the lit part. */
	lit?: string;
	/** Fill for the part in shadow. */
	shadow?: string;
	/** Colour of the outline round the whole disc, if any. */
	ring?: string;
	/** Outline width in the disc's own 100-unit space. */
	ringWidth?: number;
	className?: string;
	/** Read out by screen readers. Without it the disc is decoration. */
	label?: string;
};

// One moon, drawn from the same geometry the printed goods use (src/lib/moon.ts).
export function MoonDisc({
	angle,
	size = 24,
	lit = "currentColor",
	shadow = "none",
	ring,
	ringWidth = 1,
	className,
	label,
}: MoonDiscProps) {
	const c = 50;
	const r = ring ? 49 - ringWidth / 2 : 49;
	const d = litPath(c, c, r, angle);
	return (
		<svg
			viewBox="0 0 100 100"
			width={size}
			height={size}
			className={className}
			role={label ? "img" : undefined}
			aria-label={label}
			aria-hidden={label ? undefined : true}
		>
			<circle cx={c} cy={c} r={r} fill={shadow} stroke={ring} strokeWidth={ring ? ringWidth : 0} />
			{d ? <path d={d} fill={lit} /> : null}
		</svg>
	);
}
