import { Container } from "pixi.js";
import { vi } from "vitest";
import {
	PlacementController,
	type PlacementViewport,
} from "#/editor/PlacementController";
import { stubLayers, stubTextures } from "#/editor/tools/__tests__/toolHarness";
import { createHeatmapLayer } from "#/renderer/layers/HeatmapLayer";

interface MountOptions {
	canvas?: HTMLCanvasElement;
	world?: Container;
	viewport?: PlacementViewport;
}

const stillViewport = (): PlacementViewport => ({
	isPanning: false,
	isTouchGesture: false,
	state: { zoom: 1 },
	zoomTo() {},
	fitToView() {},
	centreOn() {},
	frame() {},
	visibleRect: () => null,
});

export function mountPlacementController({
	canvas = document.createElement("canvas"),
	world = new Container(),
	viewport = stillViewport(),
}: MountOptions = {}) {
	const layers = stubLayers();
	const controller = new PlacementController({
		app: { canvas },
		world,
		trackLayer: layers.track,
		elementLayer: layers.element,
		textLayer: layers.text,
		pictureLayer: layers.picture,
		linkHighlightLayer: layers.linkHighlight,
		trackColorLayer: layers.trackColor,
		heatmapLayer: createHeatmapLayer(),
		directionLayer: layers.direction,
		textures: stubTextures(() => null),
		viewport,
	});
	return {
		canvas,
		controller,
		loadFromData: vi.spyOn(controller, "loadFromData"),
	};
}
