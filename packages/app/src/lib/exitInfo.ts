import { formatSimTime, type SimTime, type SimView } from "@rail-op-sim/shared";
import type { HoveredExitInfo } from "#/store/editor-store";

/** why: a train held outside the exit has entered the timetable already, so it comes before any run still due. */
function trainWaitingOutside(view: SimView, gx: number, gy: number) {
	return (
		view.trains.find(
			(train) =>
				train.segs.length > 0 &&
				train.segs.every((seg) => seg.to <= seg.from) &&
				train.segs.some((seg) => seg.gx === gx && seg.gy === gy),
		) ?? null
	);
}

/** why: the engine only leaves a due run pending while something occupies its way in. */
export function isEntryOccupied(
	{ run, time }: Pick<SimView, "run" | "time">,
	due: SimTime,
): boolean {
	return run !== "prestart" && due <= time;
}

/** why: kept out of PlacementController so the tooltip text is testable without pixi. */
export function buildHoveredExitInfo(
	view: SimView,
	gx: number,
	gy: number,
	screenX: number,
	screenY: number,
): HoveredExitInfo {
	const waiting = trainWaitingOutside(view, gx, gy);
	if (waiting) {
		return {
			next: {
				headcode: waiting.headcode,
				description: waiting.description || null,
				statusLabel: "Waiting to enter",
			},
			screenX,
			screenY,
		};
	}
	const arrival = view.arrivals.find((a) => a.gx === gx && a.gy === gy);
	if (!arrival) return { next: null, screenX, screenY };
	const due = `Due ${formatSimTime(arrival.due)}`;
	return {
		next: {
			headcode: arrival.headcode,
			description: arrival.description || null,
			statusLabel: isEntryOccupied(view, arrival.due)
				? `${due} · entry occupied`
				: due,
		},
		screenX,
		screenY,
	};
}
