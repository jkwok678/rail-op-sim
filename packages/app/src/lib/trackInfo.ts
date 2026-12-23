import {
	aspectToLabel,
	hasSecondaryPath,
	kindToShortLabel,
	type PreferredDirection,
	subtypeToCode,
	type Track,
} from "@rail-op-sim/shared";
import type { HoveredTrackInfo, TrackInfo } from "#/store/editor-store";

export function buildTrackInfo(track: Track): TrackInfo {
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
	};
}

/** why: kept out of PlacementController so the tooltip text is testable without pixi. */
export function buildHoveredTrackInfo(
	track: Track,
	gx: number,
	gy: number,
	screenX: number,
	screenY: number,
): HoveredTrackInfo {
	return { ...buildTrackInfo(track), gx, gy, screenX, screenY };
}

export function trackTitle(info: TrackInfo): string {
	const parts = [info.kindLabel, info.subtypeCode];
	if (info.aspectLabel) parts.push(info.aspectLabel);
	return parts.join(" · ");
}

/** why: indexed by link number, which counts the 3×3 neighbourhood row by row from the top left. */
const LINK_NAMES = [
	"up-left",
	"up",
	"up-right",
	"left",
	"centre",
	"right",
	"down-left",
	"down",
	"down-right",
];

export function directionLabel(track: Track): string {
	const shown: PreferredDirection[] = [];
	for (const pair of track.getPreferredDirections()) {
		// why: a two-way route is stored as two pairs, and the second would only repeat the first backwards.
		const repeated = shown.some(
			(p) => p.entry === pair.exit && p.exit === pair.entry,
		);
		if (!repeated) shown.push(pair);
	}
	if (shown.length === 0) return "Not set";
	return shown
		.map((pair) => {
			const arrow = track.isDirectionMirrored(pair) ? "↔" : "→";
			return `${LINK_NAMES[pair.entry]} ${arrow} ${LINK_NAMES[pair.exit]}`;
		})
		.join(", ");
}
