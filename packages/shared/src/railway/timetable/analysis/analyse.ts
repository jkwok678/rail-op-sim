import type { Map_ } from "../../map/map";
import { describeCell, trackAtCell, trackLocation } from "../locations";
import type { Timetable } from "../types";
import { cellText } from "../workingLines";
import { type Place, type Working, workingsOf } from "../workings";
import { type ClashCheck, type ClashRanges, findClashes } from "./clashes";
import { checkDirections, type DirectionFinding } from "./directions";
import { crowdedStretches, type OccupancyRow } from "./occupancy";
import { countPlatforms } from "./platforms";

/** why: one field for each check, so another can be added without changing how the first is read. */
export interface TimetableAnalysis {
	arrivals: ClashCheck;
	departures: ClashCheck;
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
	within: ClashRanges,
): TimetableAnalysis {
	const locationOf = (place: Place | null): string | null => {
		if (place === null || typeof place === "string") return place;
		const track = trackAtCell(map, place);
		return track && trackLocation(track);
	};
	// why: trains meet on open track and at exits too, though none can be booked to call there.
	const nameOf = (place: Place | null): string | null => {
		if (place === null || typeof place === "string") return place;
		return describeCell(map, place).name ?? cellText(place);
	};
	// why: RailOS leaves these out of every check, since the signaller decides where they go.
	const workings = workingsOf(timetable).filter(
		(working) => !isSignallerControlled(working),
	);
	const platforms = countPlatforms(map);
	return {
		...findClashes(workings, nameOf, platforms, within),
		occupancy: crowdedStretches(workings, locationOf, platforms),
		directions: checkDirections(timetable, map),
	};
}
