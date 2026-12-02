import type { Track } from "./track";
import { hasSecondaryPath } from "./track-data";

/** why: km/h. */
export const DEFAULT_MAIN_SPEED = 200;
/** why: metres. */
export const DEFAULT_MAIN_LENGTH = 100;
/** why: km/h. */
export const DEFAULT_SECONDARY_SPEED = 200;
/** why: metres. */
export const DEFAULT_SECONDARY_LENGTH = 100;

export const TRACK_COLOR_SPEED = 0xef4444;
export const TRACK_COLOR_LENGTH = 0xeab308;
export const TRACK_COLOR_BOTH = 0x3b82f6;
export const TRACK_COLOR_ALPHA = 0.3;

export type TrackColorState = "default" | "speed" | "length" | "both";

/** why: a secondary path counts too, so "speed" means some speed differs while every length matches. */
export function getTrackColorState(track: Track): TrackColorState {
	const mainSpeed = track.getTrackMainSpeed();
	const mainLength = track.getTrackMainLength();
	const secondary = hasSecondaryPath(track.data.kind);

	const speedDiff =
		mainSpeed !== DEFAULT_MAIN_SPEED ||
		(secondary && track.getTrackSecondarySpeed() !== DEFAULT_SECONDARY_SPEED);

	const lengthDiff =
		mainLength !== DEFAULT_MAIN_LENGTH ||
		(secondary && track.getTrackSecondaryLength() !== DEFAULT_SECONDARY_LENGTH);

	if (speedDiff && lengthDiff) return "both";
	if (speedDiff) return "speed";
	if (lengthDiff) return "length";
	return "default";
}
