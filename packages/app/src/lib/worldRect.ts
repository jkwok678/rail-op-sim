import type { HomeView, Map as Map_ } from "@rail-op-sim/shared";
import { CELL_SIZE, gridToWorld } from "#/lib/grid";

/** why: world pixels, +Y down as Pixi draws them. */
export interface WorldRect {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

export interface Cell {
	gx: number;
	gy: number;
}

/** why: the cells' outer edges, so track at the border is not cut in half. Null when there are none. */
export function cellsRect(cells: readonly Cell[]): WorldRect | null {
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

export const homeViewRect = (home: HomeView): WorldRect => ({
	left: home.left * CELL_SIZE,
	top: -home.top * CELL_SIZE,
	right: home.right * CELL_SIZE,
	bottom: -home.bottom * CELL_SIZE,
});

export const rectHomeView = (rect: WorldRect): HomeView => ({
	left: rect.left / CELL_SIZE,
	bottom: -rect.bottom / CELL_SIZE,
	right: rect.right / CELL_SIZE,
	top: -rect.top / CELL_SIZE,
});

/** why: a label counts by its position alone, because its drawn width is known only to the renderer. Null when the map is empty. */
export function railwayRect(map: Map_): WorldRect | null {
	const cells: Cell[] = [];
	const include = (element: {
		getLocationX(): number;
		getLocationY(): number;
	}) => {
		cells.push({ gx: element.getLocationX(), gy: element.getLocationY() });
	};
	map.forEachTrack(include);
	map.getNamedLocationList().forEach(include);
	map.getConcourseList().forEach(include);
	map.getParapetList().forEach(include);
	map.getTextList().forEach(include);
	return cellsRect(cells);
}
