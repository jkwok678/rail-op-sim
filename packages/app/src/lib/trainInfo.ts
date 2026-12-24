import {
	isWrecked,
	type TrainTimetableRow,
	type TrainView,
	timetableEntries,
} from "@rail-op-sim/shared";
import { trainStatusLabel } from "#/lib/operateText";
import type { HoveredTrainInfo } from "#/store/editor-store";

export interface BuildHoveredTrainInfoOptions {
	timetableRows?: readonly TrainTimetableRow[] | undefined;
	showBasic?: boolean;
	showTimetable?: boolean;
}

/** why: a segment with `from === to` has no span yet (waiting outside an exit) and is skipped, matching `TrainLayer`. */
export function findTrainAt(
	trains: readonly TrainView[],
	gx: number,
	gy: number,
): TrainView | null {
	return (
		trains.find((train) =>
			train.segs.some(
				(seg) => seg.gx === gx && seg.gy === gy && seg.to > seg.from,
			),
		) ?? null
	);
}

/** why: kept out of PlacementController so the tooltip text is testable without pixi. */
export function buildHoveredTrainInfo(
	train: TrainView,
	screenX: number,
	screenY: number,
	options: BuildHoveredTrainInfoOptions = {},
): HoveredTrainInfo {
	const showBasic = options.showBasic ?? true;
	const showTimetable = options.showTimetable ?? false;
	// why: once finished, crashed or derailed, `train.next` repeats that status, which `statusLabel` already states.
	const redundantNext = isWrecked(train) || train.status === "finished";
	return {
		headcode: train.headcode,
		description: showBasic && train.description ? train.description : null,
		statusLabel: showBasic ? trainStatusLabel(train) : null,
		next: showBasic && !redundantNext && train.next ? train.next : null,
		signallerControl: showBasic && train.signallerControl,
		reminder: showBasic ? train.reminder : null,
		...(showBasic &&
			train.randomDelayMins !== undefined && {
				randomDelayMins: train.randomDelayMins,
			}),
		timetable: showTimetable
			? timetableEntries(options.timetableRows ?? [], train)
			: null,
		screenX,
		screenY,
	};
}
