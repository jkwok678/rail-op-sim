// @vitest-environment jsdom

import { Container, Rectangle, Ticker } from "pixi.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountPlacementController } from "#/editor/__tests__/mountController";
import type { PlacementController } from "#/editor/PlacementController";
import { addLine } from "#/editor/tools/__tests__/toolHarness";
import { ViewportController } from "#/editor/ViewportController";
import { frameRailway, showHome } from "#/lib/frameRailway";
import { FIT_PADDING, goHome } from "#/lib/viewportActions";
import { useEditorStore } from "#/store/editor-store";

const MAP = { left: 48, width: 1000, height: 700 };

function placeAt(element: Element, left: number, width: number): void {
	vi.spyOn(element, "getBoundingClientRect").mockReturnValue(
		new DOMRect(left, 0, width, MAP.height),
	);
}

function openSidePanel(left: number): void {
	const panel = document.createElement("aside");
	panel.setAttribute("data-side-panel", "");
	placeAt(panel, left, 400);
	document.body.append(panel);
}

describe("home view", () => {
	let controller: PlacementController;
	let viewport: ViewportController;
	let container: HTMLElement;

	beforeEach(() => {
		controller = mountPlacementController().controller;
		container = document.createElement("div");
		const canvas = document.createElement("canvas");
		container.append(canvas);
		document.body.append(container);
		placeAt(container, MAP.left, MAP.width);
		viewport = new ViewportController({
			world: new Container(),
			app: {
				canvas,
				screen: new Rectangle(0, 0, 800, 600),
				ticker: new Ticker(),
			},
		});
		vi.spyOn(controller.viewport, "visibleRect").mockImplementation((p) =>
			viewport.visibleRect(p),
		);
		addLine(controller.map, 101, 103);
	});
	afterEach(() => {
		controller.detach();
		document.body.replaceChildren();
	});

	const lookAt = (zoom: number, dx: number, dy: number) => {
		viewport.zoomTo(zoom);
		viewport.panBy(dx, dy);
	};
	const home = () => goHome({ map: controller.map, viewport });

	const expectView = (expected: { x: number; y: number; zoom: number }) => {
		expect(viewport.state.zoom).toBeCloseTo(expected.zoom, 9);
		expect(viewport.state.x).toBeCloseTo(expected.x, 6);
		expect(viewport.state.y).toBeCloseTo(expected.y, 6);
	};

	const panels: [string, () => void][] = [
		["no side panel", () => {}],
		["a side panel over the map", () => openSidePanel(648)],
		["a side panel leaving too little of the map", () => openSidePanel(100)],
	];

	it.each(panels)(
		"stays put when set and returned to, over and over, with %s",
		(_name, open) => {
			open();
			for (const [zoom, dx, dy] of [
				[0.73, -1234.5, 321.25],
				[0.25, 5000, -900],
				[1.5, 17, 4],
			] as const) {
				lookAt(zoom, dx, dy);
				const before = viewport.state;
				for (let i = 0; i < 50; i++) {
					controller.setHome();
					home();
				}
				expectView(before);
			}
		},
	);

	it("brings the view back after moving away", () => {
		openSidePanel(648);
		lookAt(0.6, 210, -75);
		const before = viewport.state;
		controller.setHome();
		lookAt(1.2, -4000, 900);
		home();
		expectView(before);
	});

	it("shows the same cells in the space a side panel leaves", () => {
		lookAt(1, -200, -100);
		controller.setHome();
		openSidePanel(648);
		home();
		const seen = viewport.visibleRect(FIT_PADDING);
		const saved = controller.map.getHome();
		expect(seen?.left).toBeCloseTo((saved?.left ?? 0) * 32, 6);
		expect(seen?.right).toBeCloseTo((saved?.right ?? 0) * 32, 6);
	});

	it("is one undoable step that marks the railway as changed", () => {
		const revision = () => useEditorStore.getState().historyRevision;
		const before = revision();
		controller.setHome();
		const saved = controller.map.getHome();
		expect(saved).not.toBeNull();
		expect(revision()).toBe(before + 1);
		expect(controller.serialize().home).toEqual(saved);

		controller.setHome();
		expect(revision()).toBe(before + 1);

		controller.undo();
		expect(controller.map.getHome()).toBeNull();
		expect(useEditorStore.getState().canUndo).toBe(false);
		controller.redo();
		expect(controller.map.getHome()).toEqual(saved);
	});

	it("opens a new railway at its home, and a resumed one on all of it", async () => {
		const frame = vi.spyOn(controller.viewport, "frame");
		const wholeRailway = { left: 3184, top: -16, right: 3344, bottom: 16 };
		showHome();
		await vi.waitFor(() => expect(frame).toHaveBeenCalledOnce());
		expect(frame).toHaveBeenLastCalledWith(wholeRailway, FIT_PADDING);

		controller.map.setHome({ left: 0, bottom: -1, right: 2, top: 1 });
		showHome();
		await vi.waitFor(() => expect(frame).toHaveBeenCalledTimes(2));
		expect(frame).toHaveBeenLastCalledWith(
			{ left: 0, top: -32, right: 64, bottom: 32 },
			FIT_PADDING,
		);

		frameRailway();
		await vi.waitFor(() => expect(frame).toHaveBeenCalledTimes(3));
		expect(frame).toHaveBeenLastCalledWith(wholeRailway, FIT_PADDING);
	});

	it("is not set in a window too small to show any of the map", () => {
		placeAt(container, 0, FIT_PADDING * 2);
		controller.setHome();
		expect(controller.map.getHome()).toBeNull();
	});
});
