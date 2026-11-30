import { parseSimTime, type SimTime } from "./time";
import type { Timetable, TrainSpec } from "./types";

/** Bump when the on-disk shape changes in a backwards-incompatible way. */
export const SERIALIZED_TIMETABLE_VERSION = 1;

/**
 * The on-disk shape. Identical to {@link Timetable} — named separately so a
 * future version can diverge without every caller having to care.
 */
export type SerializedTimetable = Timetable;

/** A timetable with nothing in it, ready for the editor to fill. */
export function createEmptyTimetable(
	startTime: SimTime = parseSimTime("00:00"),
): Timetable {
	return {
		version: SERIALIZED_TIMETABLE_VERSION,
		startTime,
		services: [],
	};
}

/** A sensible train for a new service, so the editor never opens on blanks. */
export function createDefaultTrainSpec(): TrainSpec {
	return {
		startSpeedKmh: 0,
		maxSpeedKmh: 120,
		massTonnes: 200,
		brakeForceTonnes: 100,
		powerKw: 2000,
	};
}
