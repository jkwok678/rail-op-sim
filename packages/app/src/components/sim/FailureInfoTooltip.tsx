import { useEditorStore } from "#/store/editor-store";

/** why: sits above the pointer, where the other tooltips hang below it, so a train or track under it can still be read. */
export function FailureInfoTooltip() {
	const info = useEditorStore((s) => s.hoveredFailureInfo);
	if (!info) return null;

	return (
		<div
			data-testid="failure-info-tooltip"
			className="pointer-events-none fixed z-50 -translate-y-full rounded-none bg-foreground px-2 py-1 text-[11px] leading-tight text-background"
			style={{ left: info.screenX + 14, top: info.screenY - 18 }}
		>
			{info.text}
		</div>
	);
}
