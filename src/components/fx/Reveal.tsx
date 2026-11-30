import { motion } from "framer-motion";
import type React from "react";

// A block that rises into place as the page scrolls to it.
export function Reveal({ children, className }: { children: React.ReactNode; className?: string }) {
	return (
		<motion.div
			className={className}
			initial={{ opacity: 0, y: 28 }}
			whileInView={{ opacity: 1, y: 0 }}
			viewport={{ once: true, margin: "-80px" }}
			transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
		>
			{children}
		</motion.div>
	);
}
