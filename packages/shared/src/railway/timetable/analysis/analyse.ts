import type { Map_ } from "../../map/map";
import { trackAtCell, trackLocation } from "../locations";
import type { Timetable } from "../types";
import { type Place, type Working, workingsOf } from "../workings";
import { checkDirections, type DirectionFinding } from "./directions";
import { crowdedStretches, type OccupancyRow } from "./occupancy";
import { countPlatforms } from "./platforms";

/** why: one field for each check, so another can be added without changing how the first is read. */
export interface TimetableAnalysis {
	occupancy: OccupancyRow[];
	directions: DirectionFinding[];
}

function isSignallerControlled({ events: [start] }: Working): boolean {
	return (
		start?.action.kind === "startNew" && start.action.signallerControl === true
	);
}

export function analyseTimetable(
	timetable: Timetable,
	map: Map_,
): TimetableAnalysis {
	const locationOf = (place: Place | null): string | null => {
		if (place === null || typeof place === "string") return place;
		const track = trackAtCell(map, place);
		return track && trackLocation(track);
	};
	// why: RailOS leaves these out of every check, since the signaller decides where they go.
	const workings = workingsOf(timetable).filter(
		(working) => !isSignallerControlled(working),
	);
	return {
		occupancy: crowdedStretches(workings, locationOf, countPlatforms(map)),
		directions: checkDirections(timetable, map),
	};
}
