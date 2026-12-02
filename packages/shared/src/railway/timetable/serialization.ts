import { parseSimTime, type SimTime } from "./time";
import type { Timetable, TrainSpec } from "./types";

/** why: bump when the on-disk shape changes in a backwards-incompatible way. */
export const SERIALIZED_TIMETABLE_VERSION = 1;

/**
 * why: named apart from `Timetable` so a later on-disk version can diverge
 * without every caller having to care.
 */
export type SerializedTimetable = Timetable;

export function createEmptyTimetable(
	startTime: SimTime = parseSimTime("00:00"),
): Timetable {
	return {
		version: SERIALIZED_TIMETABLE_VERSION,
		startTime,
		services: [],
	};
}

/** why: the editor must not open a new service on blank train fields. */
export function createDefaultTrainSpec(): TrainSpec {
	return {
		startSpeedKmh: 0,
		maxSpeedKmh: 120,
		massTonnes: 200,
		brakeForceTonnes: 100,
		powerKw: 2000,
	};
}
