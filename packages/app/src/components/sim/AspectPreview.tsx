import { InlineSvg, useRecoloredSvg } from "#/components/sim/InlineSvg";

export function AspectPreview({ filename }: { filename: string }) {
	const markup = useRecoloredSvg(filename);

	if (!markup) return <span className="block size-6" aria-hidden="true" />;

	return (
		<InlineSvg
			markup={markup}
			className="block size-6 text-foreground [&_svg]:size-full"
			title={filename}
		/>
	);
}
