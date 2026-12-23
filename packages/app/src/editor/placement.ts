import type { Renderer } from "pixi.js";
import type { PlacementController } from "./PlacementController";

/**
 * why: the UI reaches the canvas through this, so it never imports the
 * controller, which would bring Pixi into the page's own code. Null until the
 * canvas starts. A property rather than a getter call, because the React
 * Compiler would cache a call that takes no arguments.
 */
export const placement: { current: PlacementController | null } = {
	current: null,
};

/** why: an image of the map is drawn by the renderer already running, because browsers allow only a few. Null while there is none. */
export const mapRenderer: { current: Renderer | null } = { current: null };
