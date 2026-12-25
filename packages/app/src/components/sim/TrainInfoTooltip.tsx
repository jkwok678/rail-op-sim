import { TrainTimetable } from "#/components/sim/operate/TrainTimetable";
import { formatWholeMinutes } from "#/lib/performanceSummary";
import { useEditorStore } from "#/store/editor-store";

export function TrainInfoTooltip() {
	const info = useEditorStore((s) => s.hoveredTrainInfo);
	if (!info) return null;
	return (
		<div
			data-testid="train-info-tooltip"
			className="pointer-events-none fixed z-50 rounded-none bg-foreground px-2 py-1 text-[11px] leading-tight text-background"
			style={{ left: info.screenX + 14, top: info.screenY - 14 }}
		>
			<div className="font-medium">
				{info.headcode}
				{info.description ? ` · ${info.description}` : ""}
			</div>
			{info.statusLabel !== null ? (
				<div className="opacity-80">
					{info.statusLabel}
					{info.next ? ` · ${info.next}` : ""}
				</div>
			) : null}
			{info.signallerControl ? (
				<div className="text-amber-300">Signaller control</div>
			) : null}
			{info.randomDelayMins !== undefined ? (
				<div>Total random delay {formatWholeMinutes(info.randomDelayMins)}</div>
			) : null}
			{info.reminder ? (
				<div className="text-sky-300">Note: {info.reminder}</div>
			) : null}
			{info.timetable !== null ? (
				<TrainTimetable
					entries={info.timetable}
					className="mt-1 border-t border-background/20 pt-1"
				/>
			) : null}
		</div>
	);
}
