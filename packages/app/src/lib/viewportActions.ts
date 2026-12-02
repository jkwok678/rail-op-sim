import {
	DEFAULT_MAX_ZOOM,
	DEFAULT_MIN_ZOOM,
	ZOOM_BUTTON_STEP,
} from "#/lib/zoomConstants";

/**
 * why: shared by the zoom controls and the hotkeys, so a key and its button
 * cannot drift. Typed against the methods used, so the module stays free of pixi.
 */
export interface ZoomableViewport {
	readonly state: { zoom: number };
	zoomTo(zoom: number, screenX?: number, screenY?: number): void;
	fitToView(extent: number, padding: number): void;
}

/** why: fit-to-view reuses the opening view, rather than framing whatever has been built. */
export const FIT_EXTENT = 320;
export const FIT_PADDING = 40;

export function zoomIn(viewport: ZoomableViewport | null | undefined): void {
	if (!viewport) return;
	viewport.zoomTo(
		Math.min(DEFAULT_MAX_ZOOM, viewport.state.zoom + ZOOM_BUTTON_STEP),
	);
}

export function zoomOut(viewport: ZoomableViewport | null | undefined): void {
	if (!viewport) return;
	viewport.zoomTo(
		Math.max(DEFAULT_MIN_ZOOM, viewport.state.zoom - ZOOM_BUTTON_STEP),
	);
}

export function fitToView(viewport: ZoomableViewport | null | undefined): void {
	if (!viewport) return;
	viewport.fitToView(FIT_EXTENT, FIT_PADDING);
}
