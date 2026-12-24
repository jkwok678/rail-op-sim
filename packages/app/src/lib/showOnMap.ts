import type { Cell, TrainView } from "@rail-op-sim/shared";
import { placement } from "#/editor/placement";
import { gridToWorld } from "#/lib/grid";
import { DEFAULT_ZOOM } from "#/lib/zoomConstants";

export function showCell({ gx, gy }: Cell): void {
	const { x, y } = gridToWorld(gx, gy);
	placement.current?.viewport.centreOn(x, y);
}

/** why: nothing marks the cell, so from far out the middle of the map would not say which one is meant. */
export function showCellCloseUp(cell: Cell): void {
	const viewport = placement.current?.viewport;
	if (!viewport) return;
	if (viewport.state.zoom < DEFAULT_ZOOM) viewport.zoomTo(DEFAULT_ZOOM);
	showCell(cell);
}

/** why: a train's front is its last segment, and that is the cell to centre on. */
export function showTrain(train: TrainView): void {
	const front = train.segs.at(-1);
	if (front) showCell(front);
}
