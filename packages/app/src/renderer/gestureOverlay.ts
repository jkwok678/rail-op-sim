import type { MapArea } from "@rail-op-sim/shared";
import type { Graphics } from "pixi.js";
import { CELL_SIZE, gridToWorld } from "#/lib/grid";

/**
 * why: every two-click gesture draws from here, so a colour means the same
 * thing in the direction, section, and link tools. Standing state uses the
 * same palette at a quieter tier, so a pick reads on top of it.
 */

export const GESTURE_START_COLOR = 0x3b82f6;
const GESTURE_START_ERASE_COLOR = 0xef4444;
const GESTURE_END_COLOR = 0xf59e0b;
/**
 * why: a shade darker than the red of unpaired standing state, so hovering an
 * unpaired portal that still cannot be paired does not read as red-on-red.
 */
export const GESTURE_INVALID_COLOR = 0xdc2626;
export const GESTURE_PREVIEW_COLOR = 0x3b82f6;
export const GESTURE_PREVIEW_ERASE_COLOR = 0xef4444;

/** why: gesture picks are the heavier tier, so they win over standing state. */
export const GESTURE_OUTLINE_WIDTH = 3;
/** why: adjacent cell outlines stay distinct instead of merging. */
const GESTURE_OUTLINE_INSET = 2;

export const STATE_OK_COLOR = 0x22c55e;
export const STATE_INCOMPLETE_COLOR = 0xef4444;
/** why: thinner than a gesture pick, so state never outshouts the gesture. */
export const STATE_OUTLINE_WIDTH = 1.5;
/**
 * why: faint enough that the track art and a gesture outline stay readable,
 * strong enough to pick the cell out while panning.
 */
export const STATE_FILL_ALPHA = 0.16;
export const STATE_OUTLINE_ALPHA = 0.85;
export const STATE_CONNECTOR_ALPHA = 0.7;
export const STATE_CONNECTOR_WIDTH = 2;

export interface Coord {
	gx: number;
	gy: number;
}

export interface CellOutlineOptions {
	width?: number;
	alpha?: number;
	inset?: number;
}

export function strokeCellOutline(
	gfx: Graphics,
	coord: Coord,
	color: number,
	opts: CellOutlineOptions = {},
): void {
	const {
		width = GESTURE_OUTLINE_WIDTH,
		alpha = 1,
		inset = GESTURE_OUTLINE_INSET,
	} = opts;
	const { x, y } = gridToWorld(coord.gx, coord.gy);
	const half = CELL_SIZE / 2;
	const size = CELL_SIZE - inset * 2;
	gfx.rect(x - half + inset, y - half + inset, size, size);
	gfx.stroke({ color, width, alpha, alignment: 0.5 });
}

/** why: rects are queued for one fill, so a state tier costs a single draw. */
export function queueCellRect(gfx: Graphics, coord: Coord): void {
	const { x, y } = gridToWorld(coord.gx, coord.gy);
	const half = CELL_SIZE / 2;
	const inset = GESTURE_OUTLINE_INSET;
	gfx.rect(
		x - half + inset,
		y - half + inset,
		CELL_SIZE - inset * 2,
		CELL_SIZE - inset * 2,
	);
}

/**
 * why: a dash reads as not yet, against the solid line of a connection that
 * exists.
 */
export function dashedLine(
	gfx: Graphics,
	ax: number,
	ay: number,
	bx: number,
	by: number,
	dash = 8,
): void {
	const dx = bx - ax;
	const dy = by - ay;
	const len = Math.hypot(dx, dy);
	if (len === 0) return;
	const ux = dx / len;
	const uy = dy / len;
	for (let d = 0; d < len; d += dash * 2) {
		const end = Math.min(d + dash, len);
		gfx.moveTo(ax + ux * d, ay + uy * d);
		gfx.lineTo(ax + ux * end, ay + uy * end);
	}
}

export function dashedAreaOutline(gfx: Graphics, area: MapArea): void {
	const { x: left, y: bottom } = gridToWorld(
		area.left - 0.5,
		area.bottom - 0.5,
	);
	const { x: right, y: top } = gridToWorld(area.right + 0.5, area.top + 0.5);
	dashedLine(gfx, left, top, right, top);
	dashedLine(gfx, right, top, right, bottom);
	dashedLine(gfx, right, bottom, left, bottom);
	dashedLine(gfx, left, bottom, left, top);
}

/**
 * why: both cells live here so either can change without the caller redrawing
 * the other, and two rectangles are not worth tracking dirty state.
 */
export interface EndpointOutlines {
	setStart(coord: Coord | null, erasing?: boolean): void;
	setEnd(coord: Coord | null, valid?: boolean): void;
	getStart(): Coord | null;
	isErasing(): boolean;
	clear(): void;
}

export function createEndpointOutlines(gfx: Graphics): EndpointOutlines {
	let start: Coord | null = null;
	let erasing = false;
	let end: Coord | null = null;
	let endValid = false;

	function redraw(): void {
		gfx.clear();
		if (start) {
			strokeCellOutline(
				gfx,
				start,
				erasing ? GESTURE_START_ERASE_COLOR : GESTURE_START_COLOR,
			);
		}
		if (end) {
			strokeCellOutline(
				gfx,
				end,
				endValid ? GESTURE_END_COLOR : GESTURE_INVALID_COLOR,
			);
		}
	}

	return {
		setStart(coord, eraseMode = false) {
			start = coord;
			erasing = eraseMode;
			// why: a cleared start ends the gesture, so the hovered end goes with it.
			if (!coord) {
				end = null;
				endValid = false;
			}
			redraw();
		},
		setEnd(coord, valid = false) {
			end = coord;
			endValid = valid;
			redraw();
		},
		getStart: () => start,
		isErasing: () => erasing,
		clear() {
			start = null;
			end = null;
			erasing = false;
			endValid = false;
			gfx.clear();
		},
	};
}
