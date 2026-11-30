import { getRouteApi, Link } from "@tanstack/react-router";
import { DeliveryTo } from "./DeliveryTo";
import { MoonDisc } from "#/components/moon/MoonDisc";
import { FOLLOW_PERCENT, FRIEND_PERCENT, REFERRER_PERCENT } from "#/lib/offers";
import { SITE } from "#/lib/site";

const policyLinks = [
	{ label: "Shipping policy", slug: "shipping-policy" },
	{ label: "Refund policy", slug: "refund-policy" },
	{ label: "Privacy policy", slug: "privacy-policy" },
	{ label: "Terms of service", slug: "terms-of-service" },
] as const;

const root = getRouteApi("__root__");

export function Footer() {
	const { buyerCountry } = root.useLoaderData();
	return (
		<footer className="mt-auto border-t border-border">
			<div className="wrap grid grid-cols-1 gap-10 py-14 md:grid-cols-12">
				<div className="md:col-span-5">
					<p className="wordmark inline-flex items-center gap-2.5">
						<MoonDisc angle={235} size={22} lit="var(--paper)" shadow="currentColor" ring="currentColor" ringWidth={5} />
						moonday
					</p>
					<p className="t-small t-muted mt-3 max-w-[38ch]">
						Moon phase {SITE.range}, made to order. We ship to the US, Canada, the UK,
						Australia and Europe.
					</p>
					<div className="mt-6">
						<DeliveryTo buyerCountry={buyerCountry ?? undefined} />
					</div>
				</div>
				<nav aria-label="Shop" className="md:col-span-3">
					<ul className="t-small m-0 flex list-none flex-col gap-1 p-0">
						<li>
							<Link
								to="/collections/$label"
								params={{ label: "all" }}
								className="link-draw inline-flex min-h-11 items-center"
							>
								All products
							</Link>
						</li>
						<li>
							<Link to="/moon" className="link-draw inline-flex min-h-11 items-center">
								Moon on any date
							</Link>
						</li>
						<li>
							<Link to="/moon/$date" params={{ date: "2027" }} className="link-draw inline-flex min-h-11 items-center">
								Moon phases in 2027
							</Link>
						</li>
						<li>
							<Link to="/follow" className="link-draw inline-flex min-h-11 items-center">
								Follow us, get {FOLLOW_PERCENT}% off
							</Link>
						</li>
						<li>
							<Link to="/refer" className="link-draw inline-flex min-h-11 items-center">
								Give {FRIEND_PERCENT}%, get {REFERRER_PERCENT}%
							</Link>
						</li>
						<li>
							<Link to="/contact" className="link-draw inline-flex min-h-11 items-center">
								Contact
							</Link>
						</li>
					</ul>
				</nav>
				<nav aria-label="Policies" className="md:col-span-4">
					<ul className="t-small m-0 flex list-none flex-col gap-1 p-0">
						{policyLinks.map((link) => (
							<li key={link.slug}>
								<Link
									to="/policies/$slug"
									params={{ slug: link.slug }}
									className="link-draw inline-flex min-h-11 items-center"
								>
									{link.label}
								</Link>
							</li>
						))}
					</ul>
				</nav>
			</div>
			<div className="wrap t-small t-muted pb-10">
				&copy; {SITE.year} {SITE.name}
			</div>
		</footer>
	);
}
