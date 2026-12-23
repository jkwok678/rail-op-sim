import type { Map_ } from "../map/map";
import type { Track } from "../track/track";
import type { Cell } from "./types";

/** why: element coordinates are grid cells times the map's `imageSize`. */
export function cellToLocation(
	map: Map_,
	cell: Cell,
): { x: number; y: number } {
	const step = map.getImageSize();
	return { x: cell.gx * step, y: cell.gy * step };
}

export function locationToCell(map: Map_, x: number, y: number): Cell {
	const step = map.getImageSize();
	return { gx: x / step, gy: y / step };
}

export function trackAtCell(map: Map_, cell: Cell): Track | null {
	const { x, y } = cellToLocation(map, cell);
	return map.getTrackAt(x, y);
}

/**
 * why: the same reading as `getLocationNames`, so a service booked to a label
 * finds the cells that label names.
 */
export function trackLocation(track: Track): string | null {
	if (!track.hasPlatform() && !track.hasLinkedNamedLocation()) return null;
	const name =
		track.getText()?.getReadableText().trim() ||
		track.getLinkedNamedLocation()?.getText()?.getReadableText().trim();
	return name || null;
}

/** why: an exit can be named although no train calls there, so its name is not among the bookable ones. A bridge or underpass can be named after its station too, but RailOS gives that name to no track, so it is not a place for a train. */
export function trackName(track: Track): string | null {
	const place = trackLocation(track);
	if (place !== null || track.data.kind !== "exit") return place;
	return track.getText()?.getReadableText().trim() || null;
}

export interface CellInfo {
	name: string | null;
	isExit: boolean;
}

export function describeCell(map: Map_, cell: Cell): CellInfo {
	const track = trackAtCell(map, cell);
	return {
		name: track && trackName(track),
		isExit: track?.data.kind === "exit",
	};
}

/**
 * why: a timetable location is the text label, so two platforms that share one
 * are the same station. Concourses and bridges are named to complete the
 * railway, but no train calls at them, so they are not bookable.
 */
export function getLocationNames(map: Map_): string[] {
	const names = new Set<string>();

	const take = (text: { getReadableText(): string } | null): void => {
		const name = text?.getReadableText().trim();
		if (name) names.add(name);
	};

	for (const nl of map.getNamedLocationList()) take(nl.getText());
	map.forEachTrack((track) => {
		if (track.hasPlatform() || track.hasLinkedNamedLocation()) {
			take(track.getText());
			take(track.getLinkedNamedLocation()?.getText() ?? null);
		}
	});

	return [...names].sort((a, b) => a.localeCompare(b));
}

export function getExitCells(map: Map_): Cell[] {
	return map
		.getTracksOfKind("exit")
		.map((t) => locationToCell(map, t.getLocationX(), t.getLocationY()))
		.sort((a, b) => a.gy - b.gy || a.gx - b.gx);
}

/**
 * why: the start picker must offer only cells `validateTimetableAgainstMap`
 * accepts for a `startNew` pair: track that is not an exit and has no level crossing.
 */
export function getStartableCells(map: Map_): Cell[] {
	const cells: Cell[] = [];
	map.forEachTrack((track) => {
		if (track.data.kind === "exit") return;
		if (track.hasLevelCrossing()) return;
		cells.push(locationToCell(map, track.getLocationX(), track.getLocationY()));
	});
	return cells.sort((a, b) => a.gy - b.gy || a.gx - b.gx);
}
