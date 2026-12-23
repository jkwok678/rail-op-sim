import {
	InvalidPictureError,
	type Picture,
	type PictureImage,
} from "@rail-op-sim/shared";
import type { ToolContext, ToolPointer } from "#/editor/tools/Tool";
import { CELL_SIZE, gridToWorld } from "#/lib/grid";

export type WorldPoint = ToolPointer["world"];

/** why: a label lies on the middle line of its row, and a picture has its corner where cells meet. */
export const TEXT_ORIGIN = 0;
export const PICTURE_ORIGIN = -CELL_SIZE / 2;

/** why: a text or a picture, so the tool drags and removes both with the same code. */
export interface TextToolItem {
	position: WorldPoint;
	/** why: where the grid of steps starts. */
	origin: number;
	show(at: WorldPoint): void;
	moveTo(at: WorldPoint): void;
	/** why: puts the drawing back where the model says it is. */
	restore(): void;
	remove(): void;
}

function commitPictures(
	{ commit, layers, map }: ToolContext,
	label: string,
	change: () => void,
): void {
	commit(label, { picture: true }, change);
	layers.picture.sync(map);
}

export function pictureItem(ctx: ToolContext, picture: Picture): TextToolItem {
	const { layers, map } = ctx;
	return {
		position: gridToWorld(picture.getLocationX(), picture.getLocationY()),
		origin: PICTURE_ORIGIN,
		show: ({ x, y }) => layers.picture.moveTo(picture, x, y),
		moveTo: ({ x, y }) =>
			commitPictures(ctx, "Move picture", () =>
				picture.moveTo(x / CELL_SIZE, -y / CELL_SIZE),
			),
		restore: () => layers.picture.sync(map),
		remove: () =>
			commitPictures(ctx, "Delete picture", () => map.deletePicture(picture)),
	};
}

export function placePicture(
	ctx: ToolContext,
	image: PictureImage,
	{ x, y }: WorldPoint,
): void {
	try {
		commitPictures(ctx, "Add picture", () =>
			ctx.map.addPicture(image, x / CELL_SIZE, -y / CELL_SIZE),
		);
	} catch (err) {
		if (!(err instanceof InvalidPictureError)) throw err;
		ctx.stores.timetable.getState().setLoadError(err.message);
	}
}
