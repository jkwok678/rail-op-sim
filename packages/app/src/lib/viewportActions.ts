import type { Map as Map_ } from "@rail-op-sim/shared";
import {
	type Cell,
	cellsRect,
	homeViewRect,
	railwayRect,
	type WorldRect,
} from "#/lib/worldRect";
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
}

export interface FramingViewport {
	fitToView(extent: number, padding: number): void;
	frame(rect: WorldRect, padding: number): void;
}

/** why: the opening view, which an empty map also goes back to as it has nothing to frame. */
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

interface FramedCanvas {
	viewport: FramingViewport;
	map: Map_;
}

/** why: a railway can lie anywhere on the grid, often far outside the opening view. */
export function fitToView(canvas: FramedCanvas | null): void {
	if (!canvas) return;
	const rect = railwayRect(canvas.map);
	if (rect) canvas.viewport.frame(rect, FIT_PADDING);
	else canvas.viewport.fitToView(FIT_EXTENT, FIT_PADDING);
}

export function goHome(canvas: FramedCanvas | null): void {
	const home = canvas?.map.getHome();
	if (canvas && home) canvas.viewport.frame(homeViewRect(home), FIT_PADDING);
	else fitToView(canvas);
}

export function frameCells(
	viewport: Pick<FramingViewport, "frame"> | null | undefined,
	cells: readonly Cell[],
): void {
	const rect = cellsRect(cells);
	if (viewport && rect) viewport.frame(rect, FIT_PADDING);
}

/** why: any narrower, as on a phone, and the railway is better framed under a panel the user can hide. */
const MIN_FRAME_WIDTH = 240;

/** why: in a narrow window the side panel lies over the map instead of beside it. */
export function uncoveredWidth(
	map: { left: number; width: number },
	panelLeft = Number.POSITIVE_INFINITY,
): number {
	const free = panelLeft - map.left;
	return free < MIN_FRAME_WIDTH ? map.width : Math.min(map.width, free);
}
