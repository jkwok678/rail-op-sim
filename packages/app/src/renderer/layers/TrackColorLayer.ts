import type { Map as Map_ } from "@rail-op-sim/shared";
import { Container } from "pixi.js";

/** why: colour mode only retints sprites the track layer already owns. */
export interface TrackColorSource {
	syncColors(map: Map_, active: boolean): void;
}

export interface TrackColorLayer {
	container: Container;
	show(map: Map_): void;
	sync(map: Map_): void;
	hide(): void;
	/** why: a heatmap takes the place of the tints, which come back with it off if they are still wanted. */
	setCovered(covered: boolean): void;
	destroy(): void;
}

/**
 * why: the empty container stays between ground and track so turning colours
 * on never reorders the scene, and sync while hidden stays a no-op so a
 * restore or theme switch cannot turn colours on.
 */
export function createTrackColorLayer(
	trackLayer: TrackColorSource,
): TrackColorLayer {
	const container = new Container();
	container.label = "track-color-layer";

	let active = false;
	let covered = false;
	let lastMap: Map_ | null = null;

	function show(map: Map_): void {
		active = true;
		lastMap = map;
		if (!covered) trackLayer.syncColors(map, true);
	}

	function sync(map: Map_): void {
		lastMap = map;
		if (active && !covered) trackLayer.syncColors(map, true);
	}

	function hide(): void {
		active = false;
		if (lastMap) trackLayer.syncColors(lastMap, false);
	}

	function setCovered(next: boolean): void {
		if (next === covered) return;
		covered = next;
		if (active && lastMap) trackLayer.syncColors(lastMap, !covered);
	}

	function destroy(): void {
		active = false;
		container.destroy({ children: true });
	}

	return { container, show, sync, hide, setCovered, destroy };
}
