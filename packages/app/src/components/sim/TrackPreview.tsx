import { SignalAspect, subtypeWithAspect } from "@rail-op-sim/shared";
import { InlineSvg, useRecoloredSvg } from "#/components/sim/InlineSvg";
import { loadRawSvg, loadRawSvgByFilename, SHUNT_SVG_MAP } from "#/lib/svgMap";

export function TrackPreview({
	subtype,
	aspect,
}: {
	subtype: string;
	aspect?: number | undefined;
}) {
	const shuntFile =
		aspect === SignalAspect.SHUNT ? SHUNT_SVG_MAP[subtype] : undefined;
	const markup = useRecoloredSvg(
		shuntFile ?? subtype,
		shuntFile ? loadRawSvgByFilename : loadRawSvg,
	);

	if (!markup) return <span className="block size-7" aria-hidden="true" />;

	return (
		<InlineSvg
			markup={markup}
			className="block size-7 text-foreground [&_svg]:size-full"
			title={subtypeWithAspect(subtype, aspect)}
		/>
	);
}
