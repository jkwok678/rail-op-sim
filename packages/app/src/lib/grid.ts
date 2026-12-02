/**
 * why: the model uses +Y up and Pixi uses +Y down, so conversions flip Y and
 * grid "up" renders upward. Cells are centred so the visible grid and the snap
 * grid coincide.
 */

/** why: world pixels between adjacent cell centres. */
export const CELL_SIZE = 32;

export function gridToWorld(gx: number, gy: number): { x: number; y: number } {
	return { x: gx * CELL_SIZE, y: -gy * CELL_SIZE };
}

export function worldToGrid(
	wx: number,
	wy: number,
): { gx: number; gy: number } {
	return {
		gx: Math.round(wx / CELL_SIZE),
		gy: Math.round(-wy / CELL_SIZE),
	};
}
