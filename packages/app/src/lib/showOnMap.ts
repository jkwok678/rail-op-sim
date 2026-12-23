import type { Cell, TrainView } from "@rail-op-sim/shared";
import { placement } from "#/editor/placement";
import { gridToWorld } from "#/lib/grid";

export function showCell({ gx, gy }: Cell): void {
	const { x, y } = gridToWorld(gx, gy);
	placement.current?.viewport.centreOn(x, y);
}

/** why: a train's front is its last segment, and that is the cell to centre on. */
export function showTrain(train: TrainView): void {
	const front = train.segs.at(-1);
	if (front) showCell(front);
}
