import { subtypeWithAspect } from "@rail-op-sim/shared";
import { InlineSvg, useRecoloredSvg } from "#/components/sim/InlineSvg";
import { trackArtFile } from "#/lib/svgMap";

export function TrackPreview({
	subtype,
	aspect,
}: {
	subtype: string;
	aspect?: number | undefined;
}) {
	const markup = useRecoloredSvg(trackArtFile(subtype, aspect));

	if (!markup) return <span className="block size-7" aria-hidden="true" />;

	return (
		<InlineSvg
			markup={markup}
			className="block size-7 text-foreground [&_svg]:size-full"
			title={subtypeWithAspect(subtype, aspect)}
		/>
	);
}
