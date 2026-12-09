import { formatSimTime, type SimView } from "@rail-op-sim/shared";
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
			// why: the engine only leaves a due run pending while something occupies its way in.
			statusLabel:
				view.run !== "prestart" && arrival.due <= view.time
					? `${due} · entry occupied`
					: due,
		},
		screenX,
		screenY,
	};
}
