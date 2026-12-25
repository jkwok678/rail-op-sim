// @vitest-environment jsdom
import { createTrackData, StraightType, type Track } from "@rail-op-sim/shared";
import { Container } from "pixi.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlacementController } from "#/editor/PlacementController";
import {
	resetStores,
	stubLayers,
	stubTextures,
} from "#/editor/tools/__tests__/toolHarness";
import { strokes } from "#/renderer/__tests__/strokes";
import { heatmapColor } from "#/renderer/heatmap";
import { createHeatmapLayer } from "#/renderer/layers/HeatmapLayer";
import { useEditorStore } from "#/store/editor-store";

const editor = () => useEditorStore.getState();
const speed = (kmh: number) => heatmapColor("speed", kmh, false);

describe("the heatmap on the map", () => {
	let canvas: HTMLCanvasElement;
	let layers: ReturnType<typeof stubLayers>;
	let heatmapLayer: ReturnType<typeof createHeatmapLayer>;
	let controller: PlacementController;
	let track: Track;

	const drawn = () =>
		strokes(heatmapLayer.container)
			.slice(1)
			.map((s) => s.color);

	const hover = (gx: number, gy: number) =>
		canvas.dispatchEvent(
			new MouseEvent("pointermove", { clientX: gx * 32, clientY: -gy * 32 }),
		);

	const setSpeed = (mainSpeed: number) => {
		editor().setSectionStart({ gx: 0, gy: 0 });
		editor().setSectionEnd({ gx: 0, gy: 0 }, [{ gx: 0, gy: 0 }]);
		controller.applySectionEdit({ mainSpeed, mainLength: 100 });
	};

	beforeEach(() => {
		resetStores();
		canvas = document.createElement("canvas");
		layers = stubLayers();
		heatmapLayer = createHeatmapLayer();
		controller = new PlacementController({
			app: { canvas },
			world: new Container(),
			trackLayer: layers.track,
			elementLayer: layers.element,
			textLayer: layers.text,
			pictureLayer: layers.picture,
			linkHighlightLayer: layers.linkHighlight,
			trackColorLayer: layers.trackColor,
			heatmapLayer,
			directionLayer: layers.direction,
			textures: stubTextures(() => null),
			viewport: {
				isPanning: false,
				isTouchGesture: false,
				state: { zoom: 1 },
				zoomTo() {},
				fitToView() {},
				centreOn() {},
				frame() {},
				visibleRect: () => null,
			},
		});
		controller.attach();
		track = controller.map.addTrack(
			createTrackData("straight", StraightType.STRAIGHTH),
			0,
			0,
		);
		editor().setTool("section");
	});

	afterEach(() => controller.detach());

	it("draws the chosen value and takes the place of the tints", () => {
		editor().toggleHeatmap("speed");
		expect(drawn()).toEqual([speed(200)]);
		expect(layers.trackColor.setCovered).toHaveBeenLastCalledWith(true);

		editor().toggleHeatmap("length");
		expect(drawn()).toEqual([heatmapColor("length", 100, false)]);

		editor().toggleHeatmapRedHigh();
		expect(drawn()).toEqual([heatmapColor("length", 100, true)]);

		editor().toggleHeatmap("length");
		expect(drawn()).toEqual([]);
		expect(layers.trackColor.setCovered).toHaveBeenLastCalledWith(false);
	});

	it("follows an edit, undo, redo and a load", () => {
		editor().toggleHeatmap("speed");
		setSpeed(50);
		expect(drawn()).toEqual([speed(50)]);
		controller.undo();
		expect(drawn()).toEqual([speed(200)]);
		controller.redo();
		expect(drawn()).toEqual([speed(50)]);

		const saved = controller.serialize();
		setSpeed(300);
		controller.loadFromData(saved);
		expect(drawn()).toEqual([speed(50)]);
	});

	it("goes off with the tool", () => {
		editor().toggleHeatmap("speed");
		editor().setTool("select");
		expect(editor().heatmap).toBeNull();
		expect(drawn()).toEqual([]);
	});

	it("draws nothing for an edit while it is off", () => {
		const draw = vi.spyOn(heatmapLayer, "draw");
		const clear = vi.spyOn(heatmapLayer, "clear");
		setSpeed(50);
		expect(track.getTrackMainSpeed()).toBe(50);
		expect(draw).not.toHaveBeenCalled();
		expect(clear).not.toHaveBeenCalled();
	});

	it("shows the track tooltip without changing the setting", () => {
		hover(0, 0);
		expect(editor().hoveredTrackInfo).toBeNull();

		editor().toggleHeatmap("speed");
		expect(editor().hoveredTrackInfo?.mainSpeed).toBe(200);
		expect(editor().showTrackInfo).toBe(false);

		editor().toggleShowTrackInfo();
		editor().toggleShowTrackInfo();
		expect(editor().hoveredTrackInfo).not.toBeNull();

		editor().setTool("select");
		expect(editor().hoveredTrackInfo).toBeNull();
		hover(0, 0);
		expect(editor().hoveredTrackInfo).toBeNull();
	});

	it("keeps the tooltip when the user's own setting shows it", () => {
		editor().toggleShowTrackInfo();
		hover(0, 0);
		editor().toggleHeatmap("speed");
		editor().toggleHeatmap("speed");
		expect(editor().hoveredTrackInfo).not.toBeNull();
	});
});
