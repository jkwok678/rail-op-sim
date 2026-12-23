import type { Map as Map_ } from "@rail-op-sim/shared";
import { nameableElementAt, nameableKindAt } from "#/editor/nameable";
import { buildTrackInfo, directionLabel, trackTitle } from "#/lib/trackInfo";
import type { SelectedElement } from "#/store/editor-store";

function nameAt(map: Map_, gx: number, gy: number): SelectedElement["name"] {
	const kind = nameableKindAt(map, gx, gy);
	if (!kind) return null;
	const element = nameableElementAt(map, gx, gy, kind);
	return { kind, text: element?.getText()?.getReadableText() ?? "" };
}

function trackAt(map: Map_, gx: number, gy: number): SelectedElement["track"] {
	const track = map.getTrackAt(gx, gy);
	if (!track) return null;
	return {
		...buildTrackInfo(track),
		directionLabel: directionLabel(track),
		aspect: track.data.kind === "signal" ? track.data.aspect : null,
	};
}

function placeTitle(map: Map_, gx: number, gy: number): string | null {
	if (map.getNamedLocationAt(gx, gy)) return "Named Location";
	if (map.getConcourseAt(gx, gy)) return "Concourse";
	if (map.getParapetAt(gx, gy)) return "Parapet";
	return null;
}

/** why: a platform or a named location can share its cell with track, and the track is what gets picked because it holds the most to edit. */
export function describeElementAt(
	map: Map_,
	gx: number,
	gy: number,
): SelectedElement | null {
	const track = trackAt(map, gx, gy);
	const title = track ? trackTitle(track) : placeTitle(map, gx, gy);
	if (title === null) return null;
	return { gx, gy, title, track, name: nameAt(map, gx, gy) };
}
