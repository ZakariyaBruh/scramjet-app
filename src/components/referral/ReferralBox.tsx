import { useEffect, useState } from "react";
import { loadReferralForOrder } from "../../lib/referral.functions";
import { CopyField } from "./CopyField";
import { ShareLink } from "./ShareLink";

// On the order page: the buyer's own link, read from the payment as soon as it has gone through.
export function ReferralBox({ paymentId }: { paymentId: string }) {
	const [link, setLink] = useState<string | null | undefined>(undefined);
	useEffect(() => {
		let live = true;
		loadReferralForOrder({ data: { paymentId } })
			.then((answer) => live && setLink(answer.ok ? answer.status.link : null))
			.catch(() => live && setLink(null));
		return () => {
			live = false;
		};
	}, [paymentId]);

	if (link)
		return (
			<div className="mt-4 flex flex-col gap-4">
				<CopyField label="Your link to share" value={link} />
				<ShareLink link={link} />
			</div>
		);
	if (link === undefined) return <p className="oc-lede">Getting your link…</p>;
	return (
		<p className="oc-lede">
			Your link will be on the <a href="/refer">referral page</a> once your payment has cleared.
		</p>
	);
}
