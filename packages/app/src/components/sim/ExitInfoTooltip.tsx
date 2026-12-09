import { useEditorStore } from "#/store/editor-store";

export function ExitInfoTooltip() {
	const info = useEditorStore((s) => s.hoveredExitInfo);
	if (!info) return null;
	const next = info.next;

	return (
		<div
			data-testid="exit-info-tooltip"
			className="pointer-events-none fixed z-50 rounded-none bg-foreground px-2 py-1 text-[11px] leading-tight text-background"
			style={{ left: info.screenX + 14, top: info.screenY - 14 }}
		>
			<div className="opacity-60">Next train in</div>
			{next ? (
				<>
					<div className="font-medium">
						{next.headcode}
						{next.description ? ` · ${next.description}` : ""}
					</div>
					<div className="opacity-80">{next.statusLabel}</div>
				</>
			) : (
				<div className="opacity-80">No more trains due</div>
			)}
		</div>
	);
}
