import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ShoppingBagIcon } from "lucide-react";
import { MoonDisc } from "#/components/moon/MoonDisc";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";

type HeaderProps = {
	onCartOpen: () => void;
	cartCount: number;
};

export function Header({ onCartOpen, cartCount }: HeaderProps) {
	const [scrolled, setScrolled] = useState(false);
	useEffect(() => {
		const update = () => setScrolled(window.scrollY > 8);
		update();
		window.addEventListener("scroll", update, { passive: true });
		return () => window.removeEventListener("scroll", update);
	}, []);
	return (
		<header className="site-header border-b border-border" data-scrolled={scrolled}>
			<div className="wrap flex h-[var(--header-h)] items-center justify-between gap-6">
				<Link
					to="/"
					className="wordmark inline-flex min-h-11 items-center gap-2.5"
					aria-label="Moonday, home"
				>
					<MoonDisc angle={235} size={22} lit="var(--paper)" shadow="currentColor" ring="currentColor" ringWidth={5} />
					moonday
				</Link>
				<nav aria-label="Main" className="flex items-center gap-1">
					<Link
						to="/collections/$label"
						params={{ label: "all" }}
						className="nav-link"
						activeProps={{ "aria-current": "page" }}
					>
						<span>Shop</span>
					</Link>
					<Link
						to="/moon"
						className="nav-link hidden min-[30rem]:inline-flex"
						activeProps={{ "aria-current": "page" }}
					>
						<span>Moon by date</span>
					</Link>
					<Link
						to="/policies/$slug"
						params={{ slug: "shipping-policy" }}
						className="nav-link hidden min-[30rem]:inline-flex"
						activeProps={{ "aria-current": "page" }}
					>
						<span>Shipping</span>
					</Link>
					<Button
						type="button"
						variant="ghost"
						size="icon-lg"
						className="relative -mr-3.5 size-11 text-base"
						onClick={onCartOpen}
						aria-label={cartCount > 0 ? `Cart, ${cartCount} ${cartCount === 1 ? "item" : "items"}` : "Cart"}
					>
						<ShoppingBagIcon />
						{cartCount > 0 ? (
							<Badge
								variant="solid"
								aria-hidden="true"
								className="absolute -right-0.5 top-0.5 min-w-5 justify-center px-1.5 text-xs"
							>
								{cartCount}
							</Badge>
						) : null}
					</Button>
				</nav>
			</div>
		</header>
	);
}
