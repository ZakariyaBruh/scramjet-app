import { createFileRoute, notFound } from "@tanstack/react-router";
import { type PolicyPage, policyBySlug } from "../lib/policies";
import { SITE } from "../lib/site";

export const Route = createFileRoute("/policies/$slug")({
	loader: ({ params }): PolicyPage => {
		const policy = policyBySlug(params.slug);
		if (!policy) throw notFound();
		return policy;
	},
	head: ({ loaderData }) => ({
		meta: loaderData
			? [
					{ title: `${loaderData.title} | ${SITE.name}` },
					{ name: "description", content: loaderData.description },
				]
			: [],
	}),
	component: PolicyRoute,
});

function PolicyRoute() {
	const policy = Route.useLoaderData();
	return (
		<article className="wrap py-14 md:py-20">
			<h1 className="t-display mb-10 md:mb-14">{policy.title}</h1>
			<div className="grid max-w-[65ch] gap-10">
				{policy.sections.map((section, index) => (
					<section key={section.heading ?? index} className="grid gap-3">
						{section.heading ? (
							<h2 className="t-lead font-semibold tracking-tight">{section.heading}</h2>
						) : null}
						{section.paragraphs.map((paragraph) => (
							<p key={paragraph} className="t-muted">
								{paragraph}
							</p>
						))}
					</section>
				))}
			</div>
		</article>
	);
}
