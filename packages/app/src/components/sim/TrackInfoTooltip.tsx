import { useEditorStore } from "#/store/editor-store";

/** why: a blank secondary row or aspect would imply a second path a straight track does not have. */
export function TrackInfoTooltip() {
	const info = useEditorStore((s) => s.hoveredTrackInfo);
	if (!info) return null;

	return (
		<div
			data-testid="track-info-tooltip"
			className="pointer-events-none fixed z-50 rounded-none bg-foreground px-2 py-1 text-[11px] leading-tight text-background"
			style={{ left: info.screenX + 14, top: info.screenY - 14 }}
		>
			<div className="font-medium">
				{info.kindLabel} · {info.subtypeCode}
				{info.aspectLabel ? ` · ${info.aspectLabel}` : ""}
			</div>
			<div className="opacity-80">
				({info.gx}, {info.gy}) · {info.secondarySpeed !== null ? "Main " : ""}
				{info.mainSpeed} km/h · {info.mainLength} m
			</div>
			{info.secondarySpeed !== null && info.secondaryLength !== null && (
				<div className="opacity-80">
					Secondary {info.secondarySpeed} km/h · {info.secondaryLength} m
				</div>
			)}
		</div>
	);
}
