import { CELL_SIZE } from "#/lib/grid";
import type { WorldRect } from "#/lib/worldRect";

/** why: browsers refuse a canvas longer than this on either side. */
export const MAX_IMAGE_SIDE = 16_384;
/** why: every graphics card can draw to a texture this big, and few can draw to one as big as the image. */
export const TILE_SIDE = 2048;
/** why: our usual scale, then the one RailOS uses, for a railway too big for ours. */
const PIXELS_PER_CELL = [32, 16] as const;

export interface ImageSize {
	pixelsPerCell: number;
	width: number;
	height: number;
}

/** why: in image pixels from the top left corner. */
export interface ImageTile {
	x: number;
	y: number;
	width: number;
	height: number;
}

export const unionRect = (a: WorldRect, b: WorldRect): WorldRect => ({
	left: Math.min(a.left, b.left),
	top: Math.min(a.top, b.top),
	right: Math.max(a.right, b.right),
	bottom: Math.max(a.bottom, b.bottom),
});

/** why: a whole number of cells is a whole number of pixels at either scale, so nothing is blurred and no tile leaves a gap. */
export function growToCells(rect: WorldRect): WorldRect {
	const half = CELL_SIZE / 2;
	const before = (n: number) =>
		Math.floor((n + half) / CELL_SIZE) * CELL_SIZE - half;
	const after = (n: number) =>
		Math.ceil((n + half) / CELL_SIZE) * CELL_SIZE - half;
	return {
		left: before(rect.left),
		top: before(rect.top),
		right: after(rect.right),
		bottom: after(rect.bottom),
	};
}

/** why: null when the railway is too big at every scale. */
export function imageSize(rect: WorldRect): ImageSize | null {
	const columns = (rect.right - rect.left) / CELL_SIZE;
	const rows = (rect.bottom - rect.top) / CELL_SIZE;
	const pixelsPerCell = PIXELS_PER_CELL.find(
		(scale) => Math.max(columns, rows) * scale <= MAX_IMAGE_SIDE,
	);
	if (pixelsPerCell === undefined) return null;
	return {
		pixelsPerCell,
		width: columns * pixelsPerCell,
		height: rows * pixelsPerCell,
	};
}

export function imageTiles({
	width,
	height,
}: Pick<ImageSize, "width" | "height">): ImageTile[] {
	const tiles: ImageTile[] = [];
	for (let y = 0; y < height; y += TILE_SIDE) {
		for (let x = 0; x < width; x += TILE_SIDE) {
			tiles.push({
				x,
				y,
				width: Math.min(TILE_SIDE, width - x),
				height: Math.min(TILE_SIDE, height - y),
			});
		}
	}
	return tiles;
}
