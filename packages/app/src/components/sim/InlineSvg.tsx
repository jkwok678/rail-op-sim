import { useCallback, useEffect, useState } from "react";
import { buildDomColorMap, recolorSvg } from "#/lib/svgColors";

const DOM_COLOR_MAP = buildDomColorMap();

export function useRecoloredSvg(
	key: string,
	load: (key: string) => Promise<string>,
): string | null {
	const [markup, setMarkup] = useState<string | null>(null);

	useEffect(() => {
		let active = true;
		load(key)
			.then((svg) => {
				if (active) setMarkup(recolorSvg(svg, DOM_COLOR_MAP));
			})
			.catch(() => {
				if (active) setMarkup(null);
			});
		return () => {
			active = false;
		};
	}, [key, load]);

	return markup;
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
