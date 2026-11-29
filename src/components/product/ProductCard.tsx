import { Link } from "@tanstack/react-router";
import { tiltHandlers } from "../fx/useTilt";

type ProductCardProps = {
	title: string;
	slug: string;
	image?: string;
	priceLabel?: string;
};

export function ProductCard({ title, slug, image, priceLabel }: ProductCardProps) {
	return (
		<Link
			to="/products/$slug"
			params={{ slug }}
			className="zoom lift block rounded-xl no-underline"
		>
			<div className="frame tilt aspect-square rounded-xl" {...tiltHandlers(6)}>
				<span className="glare" aria-hidden="true" />
				{image ? (
					// The link's own text names the product; the picture adds nothing a screen reader needs.
					<img src={image} alt="" width={600} height={600} loading="lazy" />
				) : null}
			</div>
			<div className="flex flex-col gap-0.5 pt-3 md:flex-row md:items-baseline md:justify-between md:gap-4">
				<p className="font-semibold tracking-tight">{title}</p>
				{priceLabel ? <p className="font-medium">{priceLabel}</p> : null}
			</div>
		</Link>
	);
}
