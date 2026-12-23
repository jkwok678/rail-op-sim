import type { Map as Map_, Picture, PictureImage } from "@rail-op-sim/shared";
import {
	Container,
	Graphics,
	ImageSource,
	Text as PixiText,
	Sprite,
	Texture,
} from "pixi.js";
import { CELL_SIZE, gridToWorld } from "#/lib/grid";
import { normalizeCssColor } from "#/lib/svgColors";
import { type DecodedPicture, decodePicture } from "#/renderer/decodePicture";

/** why: RailOS draws its cells 16 pixels wide, and authors size their pictures for that. */
const PICTURE_PIXEL = CELL_SIZE / 16;

const BOX_PADDING = CELL_SIZE / 4;
/** why: the name comes from a file and has no limit, but a texture does. */
const MAX_NAME_LENGTH = 60;

export interface PictureLayer {
	container: Container;
	sync(map: Map_): void;
	destroy(): void;
}

type ImageState =
	| { kind: "decoding" }
	| { kind: "failed" }
	| {
			kind: "ready";
			texture: Texture;
			bitmap: ImageBitmap;
			width: number;
			height: number;
	  };

/** why: its real size is unknown, so the box is as large as the name needs. */
function createEmptyBox({ name }: PictureImage): Container {
	const color = normalizeCssColor("var(--muted-foreground)");
	const box = new Container();
	const label = new PixiText({
		text: name.slice(0, MAX_NAME_LENGTH),
		style: { fontSize: CELL_SIZE / 2, fill: color },
	});
	label.position.set(BOX_PADDING, BOX_PADDING);
	const outline = new Graphics()
		.rect(
			0,
			0,
			label.width + 2 * BOX_PADDING,
			Math.max(CELL_SIZE, label.height + 2 * BOX_PADDING),
		)
		.stroke({ color, width: 1 });
	box.addChild(outline, label);
	return box;
}

function createDrawing(
	image: PictureImage,
	state: ImageState | undefined,
): Container | null {
	if (state?.kind === "failed") return createEmptyBox(image);
	if (state?.kind !== "ready") return null;
	const sprite = new Sprite(state.texture);
	sprite.setSize(state.width * PICTURE_PIXEL, state.height * PICTURE_PIXEL);
	return sprite;
}

function textureOf({ bitmap }: DecodedPicture): Texture {
	try {
		return new Texture({ source: new ImageSource({ resource: bitmap }) });
	} catch (err) {
		bitmap.close();
		throw err;
	}
}

function release(state: ImageState): void {
	if (state.kind !== "ready") return;
	state.texture.destroy(true);
	state.bitmap.close();
}

export function createPictureLayer(decode = decodePicture): PictureLayer {
	const container = new Container();
	container.label = "picture-layer";

	const states = new Map<PictureImage, ImageState>();
	let pictures: readonly Picture[] = [];

	function removeDrawings(): void {
		for (const drawing of container.removeChildren()) {
			drawing.destroy({ children: true });
		}
	}

	function redraw(): void {
		removeDrawings();
		for (const picture of pictures) {
			const { image } = picture;
			const drawing = createDrawing(image, states.get(image));
			if (!drawing) continue;
			const { x, y } = gridToWorld(
				picture.getLocationX(),
				picture.getLocationY(),
			);
			drawing.position.set(x, y);
			drawing.label = `picture-${image.name}`;
			container.addChild(drawing);
		}
	}

	async function load(image: PictureImage): Promise<void> {
		const decoding: ImageState = { kind: "decoding" };
		states.set(image, decoding);
		let next: ImageState;
		try {
			const decoded = await decode(image);
			next = { kind: "ready", texture: textureOf(decoded), ...decoded };
		} catch (err) {
			console.warn(`The picture “${image.name}” cannot be drawn`, err);
			next = { kind: "failed" };
		}
		// why: the picture, or the whole scene, may have gone while this was decoding.
		if (states.get(image) !== decoding) {
			release(next);
			return;
		}
		states.set(image, next);
		redraw();
	}

	function dropUnused(used: ReadonlySet<PictureImage>): void {
		for (const [image, state] of states) {
			if (used.has(image)) continue;
			states.delete(image);
			release(state);
		}
	}

	return {
		container,

		sync(map) {
			pictures = map.getPictures();
			// why: before the textures go, as a sprite cannot be drawn without its texture.
			removeDrawings();
			const used = new Set(map.getPictureImages());
			dropUnused(used);
			for (const image of used) {
				if (!states.has(image)) void load(image);
			}
			redraw();
		},

		destroy() {
			pictures = [];
			removeDrawings();
			dropUnused(new Set());
			container.destroy({ children: true });
		},
	};
}
