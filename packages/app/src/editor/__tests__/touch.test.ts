// @vitest-environment jsdom
import { StraightType } from "@rail-op-sim/shared";
import { Container, Ticker } from "pixi.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlacementController } from "#/editor/PlacementController";
import { resetStores } from "#/editor/tools/__tests__/toolHarness";
import { ViewportController } from "#/editor/ViewportController";
import { useEditorStore } from "#/store/editor-store";
import { defined } from "../../lib/__tests__/test-helpers";
import { mountPlacementController } from "./mountController";

/** why: the canvas sits away from the window's corner, so a pinch that forgot the offset would zoom about the wrong point. */
const LEFT = 40;
const TOP = 20;

let canvas: HTMLCanvasElement;
let world: Container;
let viewport: ViewportController;
let controller: PlacementController;
let oneFingerPans: boolean;

/** Canvas coordinates in, a real pointer event out. */
function fire(
	type: string,
	x: number,
	y: number,
	init: PointerEventInit = {},
): void {
	canvas.dispatchEvent(
		new PointerEvent(type, {
			clientX: x + LEFT,
			clientY: y + TOP,
			bubbles: true,
			...init,
		}),
	);
}

function finger(id: number) {
	const touch = (type: string, x: number, y: number, buttons: number) =>
		fire(type, x, y, {
			pointerType: "touch",
			pointerId: id,
			isPrimary: id === 1,
			button: type === "pointermove" ? -1 : 0,
			buttons,
		});
	return {
		down: (x: number, y: number) => touch("pointerdown", x, y, 1),
		move: (x: number, y: number) => touch("pointermove", x, y, 1),
		/** why: a browser follows a finger's lift with a leave. */
		up(x: number, y: number) {
			touch("pointerup", x, y, 0);
			touch("pointerleave", x, y, 0);
		},
		cancel: (x: number, y: number) => touch("pointercancel", x, y, 0),
	};
}

const first = finger(1);
const second = finger(2);
const third = finger(3);

const placed = () => controller.map.getTotalTrack();
const selectedArea = () => useEditorStore.getState().selectedArea;

function useAddTool(): void {
	const editor = useEditorStore.getState();
	editor.setTool("add");
	editor.selectKind("straight");
	editor.selectSubtype(StraightType.STRAIGHTH);
}

beforeEach(() => {
	resetStores();
	oneFingerPans = true;
	canvas = document.createElement("canvas");
	vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(
		new DOMRect(LEFT, TOP, 800, 600),
	);
	world = new Container();
	const ticker = new Ticker();
	ticker.autoStart = false;
	const app = Object.assign(Object.create(null), {
		canvas,
		screen: { width: 800, height: 600 },
		ticker,
	});
	viewport = new ViewportController({
		world,
		app,
		minZoom: 0.5,
		maxZoom: 4,
		oneFingerPans: () => oneFingerPans,
	});
	viewport.attach();
	controller = mountPlacementController({
		canvas,
		world,
		viewport,
	}).controller;
	controller.attach();
	useAddTool();
});

afterEach(() => {
	controller.detach();
	viewport.detach();
	vi.restoreAllMocks();
});

describe("one finger", () => {
	it("moves the map with it and places nothing", () => {
		first.down(100, 100);
		first.move(105, 100);
		expect(viewport.state.x).toBe(0);
		first.move(130, 90);
		first.move(140, 95);
		first.up(140, 95);
		expect(viewport.state).toEqual({ x: 40, y: -5, zoom: 1 });
		expect(placed()).toBe(0);
	});

	it("clicks once when it wobbles", () => {
		first.down(64, 64);
		first.move(73, 55);
		first.up(73, 55);
		expect(viewport.state.x).toBe(0);
		expect(placed()).toBe(1);
	});

	it("clicks again on the tap after a pan", () => {
		first.down(100, 100);
		first.move(200, 100);
		first.up(200, 100);
		first.down(64, 64);
		first.up(64, 64);
		expect(placed()).toBe(1);
	});

	it("does not click when the browser takes the touch away", () => {
		first.down(64, 64);
		first.cancel(64, 64);
		expect(placed()).toBe(0);
		expect(viewport.isTouchGesture).toBe(false);
	});

	it("shows no tooltip once it is moving the map", () => {
		first.down(64, 64);
		first.move(65, 64);
		useEditorStore.setState({
			hoveredFailureInfo: { text: "Failed", screenX: 0, screenY: 0 },
		});
		first.move(100, 64);
		expect(useEditorStore.getState().hoveredFailureInfo).toBeNull();
	});
});

describe("two fingers", () => {
	/** why: the point of the map under the middle of the fingers, which a pinch must keep there. */
	const worldAt = (x: number, y: number) => {
		const state = viewport.state;
		return [(x - state.x) / state.zoom, (y - state.y) / state.zoom];
	};

	it("zoom and move about the point between them, and never click", () => {
		first.down(100, 200);
		second.down(200, 200);
		const under = worldAt(150, 200);
		first.move(50, 200);
		second.move(250, 200);
		expect(viewport.state.zoom).toBe(2);
		expect(worldAt(150, 200)).toEqual(under);

		first.move(50, 240);
		second.move(250, 240);
		expect(worldAt(150, 240)[0]).toBeCloseTo(defined(under[0]));
		expect(worldAt(150, 240)[1]).toBeCloseTo(defined(under[1]));
		first.up(50, 240);
		second.up(250, 240);
		expect(placed()).toBe(0);
	});

	it("stops at the zoom limits", () => {
		first.down(100, 100);
		second.down(110, 100);
		second.move(700, 100);
		expect(viewport.state.zoom).toBe(4);
		second.move(101, 100);
		expect(viewport.state.zoom).toBe(0.5);
	});

	it("do not click when tapped together without moving", () => {
		first.down(64, 64);
		second.down(128, 64);
		second.up(128, 64);
		first.up(64, 64);
		expect(placed()).toBe(0);
	});

	it("do not click or jump the map when one lifts and the other carries on", () => {
		first.down(100, 100);
		second.down(200, 100);
		second.up(200, 100);
		const { x, y } = viewport.state;
		first.move(103, 102);
		expect(viewport.state).toEqual({ x: x + 3, y: y + 2, zoom: 1 });
		first.up(103, 102);
		expect(placed()).toBe(0);
	});

	it("ignore a third finger", () => {
		first.down(100, 100);
		second.down(200, 100);
		third.down(300, 300);
		third.move(400, 400);
		expect(viewport.state).toEqual({ x: 0, y: 0, zoom: 1 });
		third.up(400, 400);
		first.up(100, 100);
		second.up(200, 100);
		expect(placed()).toBe(0);
	});

	it("carry on with the finger left when the other is taken away", () => {
		first.down(100, 100);
		second.down(200, 100);
		second.cancel(200, 100);
		first.move(120, 100);
		expect(viewport.state).toEqual({ x: 20, y: 0, zoom: 1 });
	});
});

describe("with the Select tool drawing", () => {
	beforeEach(() => {
		useEditorStore.getState().setTool("select");
		oneFingerPans = false;
	});

	it("draws an area with one finger and leaves the map alone", () => {
		first.down(0, 0);
		first.move(64, 0);
		first.up(64, 0);
		expect(selectedArea()).not.toBeNull();
		expect(viewport.state.x).toBe(0);
	});

	it("selects on a wobbling tap instead of drawing", () => {
		first.down(30, 0);
		first.move(39, 0);
		first.up(39, 0);
		expect(selectedArea()).toBeNull();
	});

	it("turns into a pinch at a second finger, and stops drawing", () => {
		first.down(0, 0);
		first.move(64, 0);
		const drawn = selectedArea();
		second.down(200, 0);
		first.move(160, 100);
		expect(selectedArea()).toBe(drawn);
		expect(viewport.state).not.toEqual({ x: 0, y: 0, zoom: 1 });
	});

	it("forgets the drag when the browser takes the touch away", () => {
		first.down(0, 0);
		first.cancel(0, 0);
		fire("pointermove", 200, 0);
		expect(selectedArea()).toBeNull();
	});
});

describe("a mouse", () => {
	const click = (x: number, y: number) => {
		fire("pointerdown", x, y, { pointerType: "mouse" });
		fire("pointerup", x, y, { pointerType: "mouse" });
	};

	it("clicks straight after a pinch", () => {
		first.down(100, 100);
		second.down(200, 100);
		first.up(100, 100);
		second.up(200, 100);
		click(64, 64);
		expect(placed()).toBe(1);
	});

	it("still drags past three pixels and moves no map", () => {
		fire("pointerdown", 64, 64, { pointerType: "mouse" });
		fire("pointermove", 68, 64, { pointerType: "mouse", buttons: 1 });
		fire("pointerup", 68, 64, { pointerType: "mouse" });
		expect(placed()).toBe(0);
		expect(viewport.state.x).toBe(0);
	});
});
