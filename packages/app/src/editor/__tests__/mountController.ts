import { Container } from "pixi.js";
import { vi } from "vitest";
import { PlacementController } from "#/editor/PlacementController";
import { stubLayers, stubTextures } from "#/editor/tools/__tests__/toolHarness";
import { createHeatmapLayer } from "#/renderer/layers/HeatmapLayer";

export function mountPlacementController() {
	const layers = stubLayers();
	const canvas = document.createElement("canvas");
	const controller = new PlacementController({
		app: { canvas },
		world: new Container(),
		trackLayer: layers.track,
		elementLayer: layers.element,
		textLayer: layers.text,
		pictureLayer: layers.picture,
		linkHighlightLayer: layers.linkHighlight,
		trackColorLayer: layers.trackColor,
		heatmapLayer: createHeatmapLayer(),
		directionLayer: layers.direction,
		textures: stubTextures(() => null),
		viewport: {
			isPanning: false,
			state: { zoom: 1 },
			zoomTo() {},
			fitToView() {},
			centreOn() {},
			frame() {},
			visibleRect: () => null,
		},
	});
	return {
		canvas,
		controller,
		loadFromData: vi.spyOn(controller, "loadFromData"),
	};
}
