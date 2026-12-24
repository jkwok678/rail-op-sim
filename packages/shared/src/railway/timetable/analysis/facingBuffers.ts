import type { Map_ } from "../../map/map";
import {
	expectedEntryOnNeighbor,
	linkIndexForOffset,
	neighborThroughLink,
} from "../../map/map-connectivity";
import type { Track } from "../../track/track";
import { isTraversableLinkPair } from "../../track/track-data";
import { trackAtCell, trackLocation } from "../locations";
import type { Cell } from "../types";

interface Heading {
	track: Track;
	entry: number;
}

const LINKS = [0, 1, 2, 3, 5, 6, 7, 8] as const;

function waysOn({ track, entry }: Heading): number[] {
	const { kind, subtype } = track.data;
	return LINKS.filter(
		(link) =>
			(track.getLinkAt(link) || track.isTerminusDeadEnd(link)) &&
			isTraversableLinkPair(kind, subtype, entry, link),
	);
}

/** why: null where points could lead two ways, as only the signaller knows which it will be. */
function onlyWayOn(map: Map_, heading: Heading): Heading | null {
	const [link, ...others] = waysOn(heading);
	if (link === undefined || others.length > 0) return null;
	const track = neighborThroughLink(map, heading.track, link);
	if (!track) return null;
	const entry = expectedEntryOnNeighbor(heading.track, link, track);
	return entry === null ? null : { track, entry };
}

function headingOf(map: Map_, rear: Cell, front: Cell): Heading | null {
	const track = trackAtCell(map, front);
	const link = linkIndexForOffset(rear.gx - front.gx, rear.gy - front.gy);
	return track && link !== null ? { track, entry: link } : null;
}

export function facesBuffers(map: Map_, rear: Cell, front: Cell): boolean {
	let heading = headingOf(map, rear, front);
	const startsAt = heading && trackLocation(heading.track);
	// why: a circle of plain track has no end to reach.
	const passed = new Map<Track, Set<number>>();
	while (heading) {
		const { track, entry } = heading;
		const name = trackLocation(track);
		if (name !== null && name !== startsAt) return false;
		if (track.data.kind === "buffer") return true;
		if (track.data.kind === "exit") return false;
		const entries = passed.get(track) ?? new Set();
		if (entries.has(entry)) return false;
		passed.set(track, entries.add(entry));
		heading = onlyWayOn(map, heading);
	}
	return false;
}
