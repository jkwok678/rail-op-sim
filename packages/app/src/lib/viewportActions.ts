import { CELL_SIZE, gridToWorld } from "#/lib/grid";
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

/** why: world pixels, +Y down as Pixi draws them. */
export interface WorldRect {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

/** why: the cells' outer edges, so track at the border is not cut in half. Null when there are none. */
export function cellsRect(
	cells: readonly { gx: number; gy: number }[],
): WorldRect | null {
	if (cells.length === 0) return null;
	const half = CELL_SIZE / 2;
	const rect = {
		left: Number.POSITIVE_INFINITY,
		top: Number.POSITIVE_INFINITY,
		right: Number.NEGATIVE_INFINITY,
		bottom: Number.NEGATIVE_INFINITY,
	};
	for (const { gx, gy } of cells) {
		const { x, y } = gridToWorld(gx, gy);
		rect.left = Math.min(rect.left, x - half);
		rect.right = Math.max(rect.right, x + half);
		rect.top = Math.min(rect.top, y - half);
		rect.bottom = Math.max(rect.bottom, y + half);
	}
	return rect;
}

/** why: a loaded railway can lie anywhere on the grid, often far outside the opening view. */
export function frameCells(
	viewport:
		| { frame(rect: WorldRect, padding: number): void }
		| null
		| undefined,
	cells: readonly { gx: number; gy: number }[],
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
