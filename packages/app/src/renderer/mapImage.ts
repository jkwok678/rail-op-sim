import type { Map as Map_, PictureImage, SimView } from "@rail-op-sim/shared";
import {
	Container,
	type GenerateTextureOptions,
	Rectangle,
	type Texture,
} from "pixi.js";
import { CELL_SIZE } from "#/lib/grid";
import {
	growToCells,
	type ImageSize,
	type ImageTile,
	imageSize,
	imageTiles,
} from "#/lib/mapImageSize";
import { crossingArt, operateArt } from "#/lib/operateArt";
import { LIGHT_THEME, themeColorMap } from "#/lib/svgColors";
import { railwayRect, unionRect, type WorldRect } from "#/lib/worldRect";
import { decodePicture } from "#/renderer/decodePicture";
import { createDirectionLayer } from "#/renderer/layers/DirectionLayer";
import { createElementLayer } from "#/renderer/layers/ElementLayer";
import { createFailureLayer } from "#/renderer/layers/FailureLayer";
import { createGroundLayer } from "#/renderer/layers/GroundLayer";
import {
	createPictureLayer,
	type PictureLayer,
} from "#/renderer/layers/PictureLayer";
import { createRouteLayer } from "#/renderer/layers/RouteLayer";
import { createTextLayer } from "#/renderer/layers/TextLayer";
import { createTrackLayer } from "#/renderer/layers/TrackLayer";
import { createTrainLayer } from "#/renderer/layers/TrainLayer";
import { createTextureCache, type TextureCache } from "#/renderer/textureCache";

export type MapImageContent =
	| { kind: "plain" | "grid" | "directions" }
	| { kind: "operating"; view: SimView; longServiceRefs: boolean };

/** why: the parts of Pixi's renderer this uses, so a test can stand in for it without a graphics card. */
export interface ImageRenderer {
	textureGenerator: {
		generateTexture(options: GenerateTextureOptions): Texture;
	};
	extract: { pixels(texture: Texture): { pixels: ArrayLike<number> } };
}

const PAPER = "#ffffff";

function addRailway(world: Container, textures: TextureCache, map: Map_) {
	const track = createTrackLayer(textures);
	const elements = createElementLayer(textures);
	const text = createTextLayer(() => LIGHT_THEME.foreground);
	world.addChild(
		elements.underlay,
		track.container,
		elements.container,
		text.container,
	);
	track.sync(map);
	elements.sync(map);
	text.sync(map);
	return { track, elements, text };
}

function addDirections(world: Container, map: Map_): void {
	const directions = createDirectionLayer();
	directions.container.visible = true;
	world.addChild(directions.container);
	directions.sync(map);
}

/** why: all from one view, so a train and the signal behind it agree. A route still being set is left out, as RailOS does. */
function addOperation(
	world: Container,
	{ track, elements }: ReturnType<typeof addRailway>,
	{ view, longServiceRefs }: Extract<MapImageContent, { kind: "operating" }>,
): Container {
	const routes = createRouteLayer();
	const failures = createFailureLayer();
	const trains = createTrainLayer();
	world.addChild(routes.container, failures.container, trains.container);
	track.setOverrides(operateArt(view));
	// why: RailOS draws moving barriers as closed to trains, and a picture has no flashing.
	elements.setLevelCrossingArt(crossingArt(view, false, false));
	routes.drawSetRoutes(view.routes);
	routes.drawLockedRoutes(view.lockedRoutes);
	failures.draw(view.failures);
	trains.showLongRefs(longServiceRefs);
	trains.draw(view.trains);
	return trains.container;
}

/** why: returns what can reach past the railway's own cells: a label, whose width is only known once it is drawn, and the headcode of a train at the edge. */
function addContent(
	world: Container,
	textures: TextureCache,
	map: Map_,
	content: MapImageContent,
): Container[] {
	const railway = addRailway(world, textures, map);
	const { container: labels } = railway.text;
	if (content.kind === "directions") addDirections(world, map);
	return content.kind === "operating"
		? [labels, addOperation(world, railway, content)]
		: [labels];
}

/** why: drawn last but added first, because it has to know how far everything else reaches. */
function addGrid(world: Container, rect: WorldRect): void {
	const ground = createGroundLayer({
		gridColor: LIGHT_THEME.grid,
		gridAlpha: 0.2,
		fixedSpacing: CELL_SIZE,
		showAxes: false,
	});
	world.addChildAt(ground.container, 0);
	ground.redraw(1, rect.right - rect.left, rect.bottom - rect.top);
}

function reachOf(cells: WorldRect, overhanging: Container[]): WorldRect {
	const drawn = overhanging
		.map((container) => container.getLocalBounds())
		.filter((bounds) => bounds.width > 0);
	return growToCells(drawn.reduce<WorldRect>(unionRect, cells));
}

function readTile(
	renderer: ImageRenderer,
	stage: Container,
	tile: ImageTile,
	resolution: number,
): ArrayLike<number> {
	const texture = renderer.textureGenerator.generateTexture({
		target: stage,
		frame: new Rectangle(
			tile.x / resolution,
			tile.y / resolution,
			tile.width / resolution,
			tile.height / resolution,
		),
		resolution,
		antialias: true,
		clearColor: PAPER,
	});
	try {
		return renderer.extract.pixels(texture).pixels;
	} finally {
		texture.destroy(true);
	}
}

function joinTiles(
	renderer: ImageRenderer,
	stage: Container,
	size: ImageSize,
): HTMLCanvasElement {
	const canvas = document.createElement("canvas");
	canvas.width = size.width;
	canvas.height = size.height;
	const context = canvas.getContext("2d");
	if (!context) throw new Error("The browser could not make the image.");
	const resolution = size.pixelsPerCell / CELL_SIZE;
	for (const tile of imageTiles(size)) {
		const image = context.createImageData(tile.width, tile.height);
		image.data.set(readTile(renderer, stage, tile, resolution));
		context.putImageData(image, tile.x, tile.y);
	}
	return canvas;
}

export interface MapImageOptions {
	/** why: decoded beforehand, so the map and the simulation cannot change between one layer and the next. The caller destroys it. */
	pictures: PictureLayer;
	signalsOnRight: boolean;
}

export async function decodeMapPictures(map: Map_): Promise<PictureLayer> {
	const pictures = createPictureLayer(
		decodePicture,
		() => LIGHT_THEME.mutedForeground,
	);
	let waitedFor: PictureImage[];
	// why: another railway can be opened, or a picture added, during the wait.
	do {
		waitedFor = map.getPictureImages();
		pictures.sync(map);
		await pictures.settled();
	} while (map.getPictureImages().some((image) => !waitedFor.includes(image)));
	pictures.sync(map);
	return pictures;
}

/** why: a second set of layers, always in the light theme, so the map on screen never changes. */
export function drawMapImage(
	renderer: ImageRenderer,
	map: Map_,
	content: MapImageContent,
	{ pictures, signalsOnRight }: MapImageOptions,
): HTMLCanvasElement {
	const railway = railwayRect(map);
	if (!railway) throw new Error("The map is empty.");
	const stage = new Container();
	const world = stage.addChild(new Container());
	const textures = createTextureCache(
		"light",
		themeColorMap(LIGHT_THEME),
		signalsOnRight,
	);
	world.addChild(pictures.container);
	try {
		const overhanging = addContent(world, textures, map, content);
		const rect = reachOf(railway, [pictures.container, ...overhanging]);
		const size = imageSize(rect);
		if (!size) throw new Error("The railway is too big for one image.");
		world.position.set(-rect.left, -rect.top);
		if (content.kind === "grid") addGrid(world, rect);
		return joinTiles(renderer, stage, size);
	} finally {
		world.removeChild(pictures.container);
		stage.destroy({ children: true });
		textures.destroy();
	}
}
