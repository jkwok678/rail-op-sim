import { useCallback, useSyncExternalStore } from "react";
import { signalOnSide } from "#/lib/signalHand";
import { buildDomColorMap, recolorSvg } from "#/lib/svgColors";
import { trackArt } from "#/lib/trackArt";
import { useEditorStore } from "#/store/editor-store";

const DOM_COLOR_MAP = buildDomColorMap();

/** why: read while rendering, so a tile already has its art when it first appears. Null while the art is loading, or for a file it does not have. */
export function useRecoloredSvg(filename: string | null): string | null {
	const signalsOnRight = useEditorStore((s) => s.signalsOnRight);
	const art = useSyncExternalStore(
		trackArt.subscribe,
		trackArt.current,
		() => null,
	);
	const svg = filename === null ? undefined : art?.get(filename);
	if (filename === null || svg === undefined) return null;
	return recolorSvg(signalOnSide(svg, filename, signalsOnRight), DOM_COLOR_MAP);
}

/** why: preview art is a static file, so scripts are stripped and the SVG is imported instead of assigned as innerHTML. */
export function InlineSvg({
	markup,
	className,
	title,
}: {
	markup: string;
	className?: string;
	title?: string;
}) {
	const mountMarkup = useCallback(
		(host: HTMLSpanElement | null) => {
			if (!host) return;
			host.replaceChildren();
			const doc = new DOMParser().parseFromString(markup, "image/svg+xml");
			for (const el of doc.querySelectorAll("script")) el.remove();
			const svg = doc.documentElement;
			if (svg.localName !== "svg") return;
			host.appendChild(document.importNode(svg, true));
		},
		[markup],
	);

	return <span ref={mountMarkup} className={className} title={title} />;
}
