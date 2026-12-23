import type { Map_ } from "../../map/map";
import { neighborThroughLink } from "../../map/map-connectivity";
import type { Track } from "../../track/track";
import { trackLocation } from "../locations";

/** why: up, left, right and down. RailOS does not follow a platform round a diagonal. */
const STRAIGHT_LINKS = [1, 3, 5, 7] as const;

function straightNeighbours(map: Map_, track: Track): Track[] {
	return STRAIGHT_LINKS.flatMap((link) => {
		if (!track.getLinkAt(link) && !track.isTerminusDeadEnd(link)) return [];
		return neighborThroughLink(map, track, link) ?? [];
	});
}

/** why: as RailOS counts them, tracks with one name that are joined in a straight line are one platform. */
export function countPlatforms(map: Map_): ReadonlyMap<string, number> {
	const nameOf = new Map<Track, string>();
	map.forEachTrack((track) => {
		const name = trackLocation(track);
		if (name) nameOf.set(track, name);
	});
	const counts = new Map<string, number>();
	const counted = new Set<Track>();
	for (const [start, name] of nameOf) {
		if (counted.has(start)) continue;
		counts.set(name, (counts.get(name) ?? 0) + 1);
		const pending = [start];
		for (let track = pending.pop(); track; track = pending.pop()) {
			counted.add(track);
			pending.push(
				...straightNeighbours(map, track).filter(
					(next) => nameOf.get(next) === name && !counted.has(next),
				),
			);
		}
	}
	return counts;
}
