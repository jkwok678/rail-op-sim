import type { Map as Map_, Picture, PictureImage } from "@rail-op-sim/shared";
import {
	Container,
	Graphics,
	ImageSource,
	Text as PixiText,
	Sprite,
	Texture,
} from "pixi.js";
import { CELL_SIZE, gridToWorld, RAILOS_PIXEL } from "#/lib/grid";
import { normalizeCssColor } from "#/lib/svgColors";
import { type DecodedPicture, decodePicture } from "#/renderer/decodePicture";

const BOX_PADDING = CELL_SIZE / 4;
/** why: the name comes from a file and has no limit, but a texture does. */
const MAX_NAME_LENGTH = 60;
const GHOST_ALPHA = 0.5;

export interface PictureLayer {
	container: Container;
	sync(map: Map_): void;
	hitTest(worldX: number, worldY: number): Picture | null;
	/** why: a drag writes the model on release, so the drawing moves without a sync that would snap it back. */
	moveTo(picture: Picture, worldX: number, worldY: number): void;
	/** why: set apart from its position, so an image that is on no map yet is decoded once and not at each visit of the pointer. */
	setGhost(image: PictureImage | null): void;
	moveGhost(at: WorldPoint | null): void;
	/** why: a saved image is drawn once, so it has to wait for the pictures the map on screen can add as they come. */
	settled(): Promise<void>;
	destroy(): void;
}

interface WorldPoint {
	x: number;
	y: number;
}

/** why: the size is kept, as measuring the name in an empty box at each move of the pointer is slow. */
interface Drawing {
	view: Container;
	width: number;
	height: number;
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
function createEmptyBox({ name }: PictureImage, color: string): Drawing {
	const box = new Container();
	const label = new PixiText({
		text: name.slice(0, MAX_NAME_LENGTH),
		style: { fontSize: CELL_SIZE / 2, fill: color },
	});
	label.position.set(BOX_PADDING, BOX_PADDING);
	const width = label.width + 2 * BOX_PADDING;
	const height = Math.max(CELL_SIZE, label.height + 2 * BOX_PADDING);
	const outline = new Graphics()
		.rect(0, 0, width, height)
		.stroke({ color, width: 1 });
	box.addChild(outline, label);
	return { view: box, width, height };
}

function createDrawing(
	image: PictureImage,
	state: ImageState | undefined,
	boxColor: () => string,
): Drawing | null {
	if (state?.kind === "failed") return createEmptyBox(image, boxColor());
	if (state?.kind !== "ready") return null;
	const sprite = new Sprite(state.texture);
	const width = state.width * RAILOS_PIXEL;
	const height = state.height * RAILOS_PIXEL;
	sprite.setSize(width, height);
	return { view: sprite, width, height };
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

function covers({ view, width, height }: Drawing, x: number, y: number) {
	const { x: left, y: top } = view.position;
	return x >= left && x < left + width && y >= top && y < top + height;
}

export function createPictureLayer(
	decode = decodePicture,
	/** why: a function, because the colour of the page changes with its theme. */
	boxColor = () => normalizeCssColor("var(--muted-foreground)"),
): PictureLayer {
	const container = new Container();
	container.label = "picture-layer";

	const states = new Map<PictureImage, ImageState>();
	const drawings = new Map<Picture, Drawing>();
	const decodes = new Set<Promise<void>>();
	/** why: another picture that finishes decoding during a drag draws them all again. */
	const movedTo = new Map<Picture, WorldPoint>();
	let pictures: readonly Picture[] = [];
	let ghost: PictureImage | null = null;
	let ghostView: Container | null = null;
	let ghostAt: WorldPoint | null = null;

	function removeDrawings(): void {
		for (const drawing of container.removeChildren()) {
			drawing.destroy({ children: true });
		}
		drawings.clear();
		ghostView = null;
	}

	function placeGhost(): void {
		if (!ghostView) return;
		ghostView.visible = ghostAt !== null;
		if (ghostAt) ghostView.position.set(ghostAt.x, ghostAt.y);
	}

	function drawGhost(): void {
		if (!ghost) return;
		ghostView = createDrawing(ghost, states.get(ghost), boxColor)?.view ?? null;
		if (!ghostView) return;
		ghostView.alpha = GHOST_ALPHA;
		ghostView.label = "picture-ghost";
		container.addChild(ghostView);
		placeGhost();
	}

	function redraw(): void {
		removeDrawings();
		for (const picture of pictures) {
			const { image } = picture;
			const drawing = createDrawing(image, states.get(image), boxColor);
			if (!drawing) continue;
			const { x, y } =
				movedTo.get(picture) ??
				gridToWorld(picture.getLocationX(), picture.getLocationY());
			drawing.view.position.set(x, y);
			drawing.view.label = `picture-${image.name}`;
			container.addChild(drawing.view);
			drawings.set(picture, drawing);
		}
		drawGhost();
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

	function startLoading(image: PictureImage): void {
		const decode = load(image).finally(() => decodes.delete(decode));
		decodes.add(decode);
	}

	function dropUnused(used: ReadonlySet<PictureImage>): void {
		for (const [image, state] of states) {
			if (used.has(image)) continue;
			states.delete(image);
			release(state);
		}
	}

	function refresh(): void {
		// why: before the textures go, as a sprite cannot be drawn without its texture.
		removeDrawings();
		const used = new Set(pictures.map(({ image }) => image));
		if (ghost) used.add(ghost);
		dropUnused(used);
		for (const image of used) {
			if (!states.has(image)) startLoading(image);
		}
		redraw();
	}

	return {
		container,

		sync(map) {
			movedTo.clear();
			pictures = map.getPictures();
			refresh();
		},

		hitTest(worldX, worldY) {
			// why: a later picture is drawn over an earlier one, so the last that covers the point is the one on top.
			let top: Picture | null = null;
			for (const [picture, drawing] of drawings) {
				if (covers(drawing, worldX, worldY)) top = picture;
			}
			return top;
		},

		moveTo(picture, worldX, worldY) {
			movedTo.set(picture, { x: worldX, y: worldY });
			drawings.get(picture)?.view.position.set(worldX, worldY);
		},

		setGhost(image) {
			ghost = image;
			refresh();
		},

		moveGhost(at) {
			ghostAt = at;
			placeGhost();
		},

		async settled() {
			await Promise.all(decodes);
		},

		destroy() {
			pictures = [];
			ghost = null;
			removeDrawings();
			dropUnused(new Set());
			container.destroy({ children: true });
		},
	};
}
