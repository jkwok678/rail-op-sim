import {
	aspectToLabel,
	hasSecondaryPath,
	kindToShortLabel,
	subtypeToCode,
	type Track,
} from "@rail-op-sim/shared";
import type { HoveredTrackInfo } from "#/store/editor-store";

/** why: kept out of PlacementController so the tooltip text is testable without pixi. */
export function buildHoveredTrackInfo(
	track: Track,
	gx: number,
	gy: number,
	screenX: number,
	screenY: number,
): HoveredTrackInfo {
	// why: a switch, crossover or flyover has a second path; the main pair alone would read as the whole track.
	const secondary = hasSecondaryPath(track.data.kind);
	return {
		kindLabel: kindToShortLabel(track.data.kind),
		subtypeCode: subtypeToCode(track.data.kind, track.data.subtype),
		mainSpeed: track.getTrackMainSpeed(),
		mainLength: track.getTrackMainLength(),
		secondarySpeed: secondary ? track.getTrackSecondarySpeed() : null,
		secondaryLength: secondary ? track.getTrackSecondaryLength() : null,
		// why: two signals of the same subtype differ only by aspect.
		aspectLabel:
			track.data.kind === "signal" ? aspectToLabel(track.data.aspect) : null,
		gx,
		gy,
		screenX,
		screenY,
	};
}
