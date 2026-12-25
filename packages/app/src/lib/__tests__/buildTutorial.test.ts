// @vitest-environment jsdom
import {
	ExitType,
	SignalType,
	StraightType,
	SwitchType,
} from "@rail-op-sim/shared";
import { Container } from "pixi.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlacementController } from "#/editor/PlacementController";
import { placement } from "#/editor/placement";
import {
	resetStores,
	stubLayers,
	stubTextures,
} from "#/editor/tools/__tests__/toolHarness";
import { startBuildTutorial } from "#/lib/buildLesson";
import { BUILD_STEPS } from "#/lib/buildTutorial";
import { readPracticeLine } from "#/lib/practiceLine";
import { createHeatmapLayer } from "#/renderer/layers/HeatmapLayer";
import { type AddKind, useEditorStore } from "#/store/editor-store";
import { useModeStore } from "#/store/mode-store";
import { useReplacePromptStore } from "#/store/replace-prompt-store";
import {
	endTutorial,
	finishLesson,
	nextStep,
	useTutorialStore,
} from "#/store/tutorial-store";
import { useWelcomeStore } from "#/store/welcome-store";
import { defined } from "./test-helpers";

const CELL = 32;
let canvas: HTMLCanvasElement;
let controller: PlacementController;

const editor = () => useEditorStore.getState();
const card = () => defined(useTutorialStore.getState().card, "card");

/** A real click on the canvas, which the active tool answers. */
function click(gx: number, gy = 0, button = 0) {
	for (const type of ["pointerdown", "pointerup"]) {
		canvas.dispatchEvent(
			new MouseEvent(type, {
				button,
				clientX: gx * CELL,
				clientY: -gy * CELL,
			}),
		);
	}
}

function place(kind: AddKind, subtype: string, ...cells: number[]) {
	if (editor().tool !== "add") editor().setTool("add");
	editor().selectKind(kind);
	editor().selectSubtype(subtype);
	for (const gx of cells) click(gx);
}

const exitAt = (gx: number, type = ExitType.EXITLEFT) =>
	place("exit", type, gx);
const straights = (...cells: number[]) =>
	place("straight", StraightType.STRAIGHTH, ...cells);
const signals = (...cells: number[]) =>
	place("signal", SignalType.SIGNALRIGHT, ...cells);
const platforms = (...cells: number[]) =>
	place("platform", "PLATFORM_UP_SET", ...cells);

/** The ten squares the tutorial asks for, from the exit at `x`. */
function layTrack(x = 0) {
	exitAt(x);
	straights(...[1, 3, 4, 5, 6, 8].map((gx) => x + gx));
	signals(x + 2, x + 7);
	exitAt(x + 9, ExitType.EXITRIGHT);
}

function nameStation(gx: number, name = "Elmfield") {
	editor().setTool("text");
	click(gx);
	const target = defined(editor().pendingNameTarget, "name dialog");
	controller.nameElementAt(target.gx, target.gy, name, target.kind);
	editor().setPendingNameTarget(null);
}

function limitSpeed(from: number, to: number) {
	editor().setTool("section");
	click(from);
	click(to);
	controller.applySectionEdit({ mainSpeed: 100, mainLength: 100 });
}

function direct(from: number, to: number) {
	editor().setTool("direction");
	click(from);
	click(to);
}

beforeEach(async () => {
	resetStores();
	canvas = document.createElement("canvas");
	const layers = stubLayers();
	controller = new PlacementController({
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
		textures: stubTextures(),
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
	placement.current = controller;
	useWelcomeStore.setState({ open: false, booted: true });
	expect(await startBuildTutorial()).toEqual({ ok: true });
});

afterEach(() => {
	endTutorial();
	controller.detach();
	placement.current = null;
	resetStores();
});

describe("doing what the tutorial says", () => {
	it("reaches every step in order and ends with a complete railway", () => {
		const titles = [card().title];
		const reached = () => titles.push(card().title);

		nextStep();
		reached();
		expect(card().text).toMatch(/Choose Add \(2\).*EXITLEFT/);
		exitAt(0);
		expect(card().text).toMatch(/go back|back arrow.*STRAIGHTH/);
		straights(1);
		expect(card().text).toMatch(/SIGNALRIGHT/);
		signals(2);
		reached();
		straights(3, 4, 5);
		expect(card().text).toBe(
			"The station needs one more straight. Click the next square to the right.",
		);
		straights(6);
		reached();
		signals(7);
		straights(8);
		expect(card().text).toMatch(/EXITRIGHT/);
		exitAt(9, ExitType.EXITRIGHT);
		reached();
		platforms(4);
		expect(card().text).toMatch(/needs one more/);
		platforms(5);
		reached();
		nameStation(4);
		reached();
		editor().setTool("section");
		click(0);
		expect(card().text).toMatch(/the limit ends/);
		click(9);
		expect(card().text).toMatch(/press Apply/);
		controller.applySectionEdit({ mainSpeed: 100, mainLength: 100 });
		reached();
		editor().setTool("direction");
		click(0);
		expect(card().text).toMatch(/exit on the right/);
		click(9);
		reached();

		expect(titles).toEqual([
			"Welcome",
			"The way in",
			"The station track",
			"The way out",
			"Add two platforms",
			"Name the station",
			"Set a speed limit",
			"Set the direction",
			"That's it",
		]);
		expect(titles).toHaveLength(BUILD_STEPS);
		expect(card().text).toMatch(/call at Elmfield/);
		expect(editor().trackStatus?.complete).toBe(true);

		finishLesson();
		expect(useModeStore.getState().mode).toBe("timetable");
		expect(useTutorialStore.getState().lesson?.modes).toEqual([
			"timetable",
			"operate",
		]);
		expect(card().step).toBe(1);
	});

	it("works anywhere on the map, in any order, and goes back a step on undo", () => {
		layTrack(-20);
		expect(card().step).toBe(5);
		platforms(-16, -15);
		direct(-20, -11);
		limitSpeed(-18, -12);
		nameStation(-15);
		expect(card().step).toBe(BUILD_STEPS);
		controller.undo();
		expect(card().title).toBe("Name the station");
		controller.redo();
		expect(card().step).toBe(BUILD_STEPS);
	});
});

describe("mistakes", () => {
	it.each([
		[
			"a signal facing the wrong way",
			SignalType.SIGNALLEFT,
			/facing the wrong way/,
		],
		["a signal across the line", SignalType.SIGNALUP, /does not join/],
	])("explains %s, until it is taken away", (_, type, text) => {
		exitAt(0);
		straights(1);
		place("signal", type, 2);
		expect(card()).toMatchObject({ title: "The way in" });
		expect(card().text).toMatch(/^Piece 3 from the left/);
		expect(card().text).toMatch(text);
		click(2, 0, 2);
		expect(card().text).toMatch(/^Now a signal/);
	});

	it("does not take a wrong-way second signal for a finished line, though the editor does", () => {
		exitAt(0);
		straights(1, 3, 4, 5, 6, 8);
		signals(2);
		place("signal", SignalType.SIGNALLEFT, 7);
		exitAt(9, ExitType.EXITRIGHT);
		platforms(4, 5);
		nameStation(4);
		direct(0, 9);
		expect(editor().trackStatus?.complete).toBe(true);
		expect(card()).toMatchObject({ title: "The way out" });
		expect(card().text).toMatch(/^Piece 8 from the left.*wrong way/);
	});

	it("says how to take a piece away when Add is not chosen", () => {
		exitAt(0);
		exitAt(1, ExitType.EXITRIGHT);
		expect(card().text).toMatch(/is an exit.*not finished\. Right-click/);
		editor().setTool("select");
		expect(card().text).toMatch(/Choose Add \(2\), then right-click it/);
	});

	it.each([
		[
			"shortStation",
			() => {
				straights(3);
				signals(4);
			},
		],
		[
			"extraSignal",
			() => {
				straights(3, 4, 5, 6);
				signals(7, 8);
			},
		],
		["otherPiece", () => place("switch", SwitchType.SWITCHTIGHT1, 3)],
	])("knows %s", (fault, build) => {
		exitAt(0);
		straights(1);
		signals(2);
		build();
		expect(readPracticeLine(controller.map).fault).toBe(fault);
	});

	it("asks for the arrows again when they run the wrong way", () => {
		layTrack();
		platforms(4, 5);
		nameStation(4);
		limitSpeed(0, 9);
		direct(9, 0);
		expect(editor().trackStatus?.complete).toBe(true);
		expect(card()).toMatchObject({ title: "Set the direction" });
		expect(card().text).toMatch(/left first/);
		direct(0, 9);
		expect(card().step).toBe(BUILD_STEPS);
	});

	it("points at a stray piece that keeps the railway from being complete", () => {
		layTrack();
		platforms(4, 5);
		nameStation(4);
		limitSpeed(0, 9);
		place("straight", StraightType.STRAIGHTH);
		click(3, 5);
		expect(card().text).toMatch(/something else on the map at \(3, 5\)/);
		click(3, 5, 2);
		direct(0, 9);
		expect(card().step).toBe(BUILD_STEPS);
	});

	it("lets a second platform take the name of the first", () => {
		layTrack();
		platforms(4);
		nameStation(4);
		expect(card().title).toBe("Add two platforms");
		platforms(5);
		expect(card().title).toBe("Set a speed limit");
	});
});

describe("starting again", () => {
	it("asks first, then begins with an empty map", async () => {
		nextStep();
		expect(card().canRestart).toBe(false);
		exitAt(0);
		expect(card().canRestart).toBe(true);
		defined(useTutorialStore.getState().lesson).restart();
		expect(useReplacePromptStore.getState().open).toBe(true);
		expect(card().step).toBe(2);
		useReplacePromptStore.getState().answer(true);
		await vi.waitFor(() => expect(card().step).toBe(1));
		expect(controller.map.getTotalTrack()).toBe(0);
	});
});
