// @vitest-environment jsdom

import {
	createTrackData,
	ExitType,
	isInArea,
	Platform,
	SignalAspect,
	SignalType,
	StraightType,
} from "@rail-op-sim/shared";
import { Container, Graphics } from "pixi.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	PlacementController,
	resolveClickTarget,
} from "#/editor/PlacementController";
import {
	resetStores,
	stubLayers,
	stubTextures,
} from "#/editor/tools/__tests__/toolHarness";
import { pngImage } from "#/lib/__tests__/pictures.fixture";
import { worldToGrid } from "#/lib/grid";
import { decodePicture } from "#/renderer/decodePicture";
import {
	GESTURE_INVALID_COLOR,
	GESTURE_START_COLOR,
} from "#/renderer/gestureOverlay";
import { createHeatmapLayer } from "#/renderer/layers/HeatmapLayer";
import { useEditorStore } from "#/store/editor-store";
import { useModeStore } from "#/store/mode-store";
import { useTimetableStore } from "#/store/timetable-store";
import { defined } from "../../lib/__tests__/test-helpers";

vi.mock("#/renderer/decodePicture", () => ({
	decodePicture: vi.fn(() => new Promise(() => {})),
}));

describe("resolveClickTarget", () => {
	it("sends every click in operate mode to the signalling", () => {
		expect(resolveClickTarget("operate", 0, false)).toBe("operate");
		expect(resolveClickTarget("operate", 2, true)).toBe("operate");
	});

	it("lets a pending cell pick borrow a primary click in any other mode", () => {
		expect(resolveClickTarget("railway", 0, true)).toBe("cellPick");
		expect(resolveClickTarget("timetable", 0, true)).toBe("cellPick");
	});

	it("gives right-clicks to the tool, even with a cell pick pending", () => {
		expect(resolveClickTarget("railway", 2, true)).toBe("tool");
	});

	it("keeps the map read-only outside railway mode", () => {
		expect(resolveClickTarget("timetable", 0, false)).toBeNull();
		expect(resolveClickTarget("timetable", 2, false)).toBeNull();
		expect(resolveClickTarget("railway", 0, false)).toBe("tool");
	});
});

/** Grid cell → client position, for a world at the origin and scale 1. */
const cx = (gx: number) => gx * 32;
const cy = (gy: number) => -gy * 32;

describe("PlacementController dispatch", () => {
	let canvas: HTMLCanvasElement;
	let world: Container;
	let layers: ReturnType<typeof stubLayers>;
	let viewport: {
		isPanning: boolean;
		isTouchGesture: boolean;
		state: { zoom: number };
		zoomTo(): void;
		fitToView(): void;
		centreOn(): void;
		frame(): void;
		visibleRect(): null;
	};
	let controller: PlacementController;

	function press(
		gx: number,
		gy: number,
		opts: { button?: number; toGx?: number; toGy?: number } = {},
	): void {
		const button = opts.button ?? 0;
		const fire = (type: string, x: number, y: number) =>
			canvas.dispatchEvent(
				new MouseEvent(type, { button, clientX: x, clientY: y }),
			);
		fire("pointerdown", cx(gx), cy(gy));
		fire("pointerup", cx(opts.toGx ?? gx), cy(opts.toGy ?? gy));
	}

	function selectStraight(): void {
		const editor = useEditorStore.getState();
		editor.setTool("add");
		editor.selectKind("straight");
		editor.selectSubtype(StraightType.STRAIGHTH);
	}

	beforeEach(() => {
		resetStores();
		localStorage.clear();
		canvas = document.createElement("canvas");
		layers = stubLayers();
		world = new Container();
		viewport = {
			isPanning: false,
			isTouchGesture: false,
			state: { zoom: 1 },
			zoomTo() {},
			fitToView() {},
			centreOn() {},
			frame() {},
			visibleRect: () => null,
		};
		controller = new PlacementController({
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
			textures: stubTextures(),
			viewport,
		});
		controller.attach();
	});

	afterEach(() => controller.detach());

	it("undoes and redoes each step with a picture, and draws it again each time", () => {
		const { map } = controller;
		const editor = useEditorStore.getState();
		editor.setTool("text");
		editor.setLabelKind("picture");
		editor.setPictureToPlace(pngImage("station"));
		const places = () =>
			map.getPictures().map((p) => [p.getLocationX(), p.getLocationY()]);
		const redrawn = (step: () => void) => {
			layers.picture.sync.mockClear();
			step();
			expect(layers.picture.sync).toHaveBeenCalledWith(map);
			return places();
		};

		press(2, 1);
		const [picture = null] = map.getPictures();
		layers.picture.hitTest.mockReturnValue(picture);
		press(2, 1, { toGx: 5 });
		press(5, 1, { button: 2 });
		expect(places()).toEqual([]);

		expect(redrawn(() => controller.undo())).toEqual([[5, 1]]);
		expect(redrawn(() => controller.undo())).toEqual([[2, 1]]);
		expect(redrawn(() => controller.undo())).toEqual([]);
		expect(useEditorStore.getState().canUndo).toBe(false);
		expect(redrawn(() => controller.redo())).toEqual([[2, 1]]);
		expect(redrawn(() => controller.redo())).toEqual([[5, 1]]);
		expect(redrawn(() => controller.redo())).toEqual([]);
	});

	it("a load stops the placing of a picture of the railway before it", () => {
		useEditorStore.getState().setPictureToPlace(pngImage("station"));
		controller.loadFromData(controller.serialize());
		expect(useEditorStore.getState().pictureToPlace).toBeNull();
	});

	it("routes a click to the active tool, and undo reverses it", () => {
		selectStraight();
		press(2, 1);
		expect(controller.map.getTrackAt(2, 1)).not.toBeNull();
		expect(useEditorStore.getState().undoLabel).toBe("Add straight track");

		controller.undo();
		expect(controller.map.getTrackAt(2, 1)).toBeNull();
		controller.redo();
		expect(controller.map.getTrackAt(2, 1)).not.toBeNull();
	});

	it("routes a right-click to the active tool's delete", () => {
		selectStraight();
		press(2, 1);
		press(2, 1, { button: 2 });
		expect(controller.map.getTrackAt(2, 1)).toBeNull();
	});

	it("a drag past the threshold is not a click", () => {
		selectStraight();
		press(2, 1, { toGx: 4 });
		expect(controller.map.getTrackAt(2, 1)).toBeNull();
		expect(controller.map.getTrackAt(4, 1)).toBeNull();
	});

	it("a press that began a pan is not a click", () => {
		selectStraight();
		viewport.isPanning = true;
		press(2, 1);
		expect(controller.map.getTrackAt(2, 1)).toBeNull();
	});

	it("outside railway mode the map is not edited", () => {
		selectStraight();
		useModeStore.setState({ mode: "timetable" });
		press(2, 1);
		expect(controller.map.getTrackAt(2, 1)).toBeNull();
	});

	it("a pending cell pick takes the click instead of the tool", () => {
		selectStraight();
		const completeCellPick = vi.fn();
		useTimetableStore.setState({
			pendingCellPick: { serviceRef: "1A01", actionIndex: 0, field: "front" },
			completeCellPick,
		});
		press(2, 1);
		expect(completeCellPick).toHaveBeenCalledWith(
			{ gx: 2, gy: 1 },
			controller.map,
		);
		expect(controller.map.getTrackAt(2, 1)).toBeNull();
	});

	it("hands over between tools on a tool change", () => {
		useEditorStore.getState().setTool("direction");
		expect(layers.direction.container.visible).toBe(true);
		expect(canvas.style.cursor).toBe("pointer");

		useEditorStore.getState().setTool("text");
		expect(layers.direction.container.visible).toBe(false);
		expect(canvas.style.cursor).toBe("text");
	});

	it("applies the Add cursor once something is selected", () => {
		useEditorStore.getState().setTool("add");
		expect(canvas.style.cursor).toBe("");
		selectStraight();
		expect(canvas.style.cursor).toBe("crosshair");
	});

	it("loading a file replaces the map and clears the history", () => {
		selectStraight();
		press(2, 1);
		const saved = controller.serialize();
		press(3, 1);

		controller.loadFromData(saved);
		expect(controller.map.getTrackAt(2, 1)).not.toBeNull();
		expect(controller.map.getTrackAt(3, 1)).toBeNull();
		expect(useEditorStore.getState().canUndo).toBe(false);
	});

	describe("selecting an element", () => {
		const selected = () => useEditorStore.getState().selectedElement;
		const edit = (mainSpeed: number, name: string | null = null) =>
			controller.applyElementEdit({
				speedAndLength: { mainSpeed, mainLength: 100 },
				name,
				aspect: null,
			});

		beforeEach(() => {
			selectStraight();
			press(2, 1);
			useEditorStore.getState().setTool("select");
			press(2, 1);
		});

		it("follows an edit through undo and redo", () => {
			edit(80);
			expect(useEditorStore.getState().undoLabel).toBe("Edit element");
			expect(selected()?.track?.mainSpeed).toBe(80);

			controller.undo();
			expect(controller.map.getTrackAt(2, 1)?.getTrackMainSpeed()).toBe(200);
			expect(selected()?.track?.mainSpeed).toBe(200);

			controller.redo();
			expect(selected()?.track?.mainSpeed).toBe(80);
		});

		it("adds no undo step when nothing changed", () => {
			edit(200, "");
			expect(useEditorStore.getState().undoLabel).toBe("Add straight track");
		});

		it("undoes a new name and speed together", () => {
			controller.map.addPlatform(Platform.UP, 2, 1);
			controller.map.addTrack(
				createTrackData("straight", StraightType.STRAIGHTH),
				3,
				1,
			);
			controller.map.addPlatform(Platform.UP, 3, 1);
			press(2, 1);
			edit(80, " Alton ");
			expect(selected()?.name?.text).toBe("Alton");
			// why: naming one platform names the platforms joined to it, as the Text tool does.
			expect(
				controller.map.getTrackAt(3, 1)?.getText()?.getReadableText(),
			).toBe("Alton");

			controller.undo();
			expect(selected()).toMatchObject({
				track: { mainSpeed: 200 },
				name: { text: "" },
			});

			controller.redo();
			edit(80, "Borden");
			expect(selected()?.name?.text).toBe("Borden");
			edit(80, "");
			expect(controller.map.getTrackAt(2, 1)?.getNamed()).toBe(false);
		});

		it("changes only the aspects of a signal, and undoes it", () => {
			const signal = controller.map.addTrack(
				createTrackData("signal", SignalType.SIGNALLEFT),
				5,
				1,
			);
			signal.setTrackMainSpeed(70);
			// why: undo drops a direction that runs onto empty ground, so the signal needs a line around it.
			for (const [subtype, gx] of [
				[ExitType.EXITLEFT, 4],
				[ExitType.EXITRIGHT, 6],
			] as const) {
				controller.map
					.addTrack(createTrackData("exit", subtype), gx, 1)
					.addPreferredDirection(5, 3);
			}
			signal.addPreferredDirection(5, 3);
			press(5, 1);
			const before = controller.serialize();
			layers.track.sync.mockClear();

			controller.applyElementEdit({
				speedAndLength: null,
				name: null,
				aspect: SignalAspect.SHUNT,
			});
			expect(selected()?.track).toMatchObject({
				aspect: 1,
				aspectLabel: "Shunt",
				mainSpeed: 70,
				directionLabel: "right → left",
			});
			// why: the track layer picks its texture by aspect, so a sync is the redraw.
			expect(layers.track.sync).toHaveBeenCalled();

			controller.undo();
			expect(controller.serialize()).toEqual(before);
			expect(selected()?.track?.aspect).toBe(4);
			controller.redo();
			expect(controller.map.getTrackAt(5, 1)?.getAspect()).toBe(1);
		});

		it("deletes the whole cell in one step", () => {
			controller.map.addPlatform(Platform.UP, 2, 1);
			controller.map.addTrack(
				createTrackData("straight", StraightType.STRAIGHTH),
				3,
				1,
			);
			controller.map.addPlatform(Platform.UP, 3, 1);
			controller.nameElementAt(2, 1, "Alton", "platform");
			const before = controller.serialize();

			controller.deleteSelection();
			expect(controller.map.getTrackAt(2, 1)).toBeNull();
			expect(selected()).toBeNull();
			expect(
				controller.map.getTrackAt(3, 1)?.getText()?.getReadableText(),
			).toBe("Alton");

			controller.undo();
			expect(controller.serialize()).toEqual(before);
			controller.redo();
			expect(controller.map.getTrackAt(2, 1)).toBeNull();
		});

		it("deletes a track along with the named location on it", () => {
			controller.map.createAddNamedLocation(2, 1);
			expect(controller.map.getNamedLocationAt(2, 1)).not.toBeNull();
			controller.deleteSelection();
			expect(controller.map.getElementAt(2, 1)).toBeNull();
			expect(controller.map.getNamedLocationAt(2, 1)).toBeNull();

			controller.undo();
			expect(controller.map.getTrackAt(2, 1)).not.toBeNull();
			expect(controller.map.getNamedLocationAt(2, 1)).not.toBeNull();
		});

		it("deletes nothing with nothing selected", () => {
			useEditorStore.getState().setSelectedElement(null);
			controller.deleteSelection();
			expect(controller.map.getTrackAt(2, 1)).not.toBeNull();
		});

		it("clears when undo or redo takes the element away", () => {
			controller.undo();
			expect(selected()).toBeNull();

			controller.redo();
			press(2, 1, { button: 2 });
			expect(selected()).toBeNull();
			expect(controller.map.getTrackAt(2, 1)).not.toBeNull();
		});

		it("clears when a railway is loaded, even with track in the same cell", () => {
			controller.loadFromData(controller.serialize());
			expect(controller.map.getTrackAt(2, 1)).not.toBeNull();
			expect(selected()).toBeNull();
		});

		it("clears on a change of tool and on leaving railway mode", () => {
			useEditorStore.getState().setTool("text");
			expect(selected()).toBeNull();

			useEditorStore.getState().setTool("select");
			press(2, 1);
			useEditorStore.setState({
				trackStatus: {
					total: 1,
					connected: true,
					complete: true,
					dangling: 0,
					unpairedLinked: 0,
					unnamed: 0,
					undirected: 0,
					brokenRoutes: 0,
					issues: [],
				},
			});
			expect(useModeStore.getState().setMode("timetable")).toBe(true);
			expect(selected()).toBeNull();
		});

		it("does nothing outside railway mode", () => {
			useEditorStore.getState().setSelectedElement(null);
			for (const mode of ["timetable", "operate"] as const) {
				useModeStore.setState({ mode });
				press(2, 1);
				expect(selected(), mode).toBeNull();
			}
		});
	});

	describe("selecting an area", () => {
		const area = () => useEditorStore.getState().selectedArea;
		const fire = (type: string, gx: number, gy: number, buttons = 1) =>
			canvas.dispatchEvent(
				new MouseEvent(type, { clientX: cx(gx), clientY: cy(gy), buttons }),
			);

		beforeEach(() => {
			selectStraight();
			for (const gx of [0, 1, 2, 3]) press(gx, 0);
			useEditorStore.getState().setTool("select");
		});

		it("deletes it in one step, which undo and redo reverse", () => {
			const before = controller.serialize();
			press(1, -1, { toGx: 2, toGy: 1 });
			expect(area()).toEqual({ left: 1, bottom: -1, right: 2, top: 1 });

			controller.deleteSelection();
			expect(controller.map.getTotalTrack()).toBe(2);
			expect(area()).toBeNull();
			expect(useEditorStore.getState().undoLabel).toBe("Delete area");

			controller.undo();
			expect(controller.serialize()).toEqual(before);
			controller.redo();
			expect(controller.map.getTotalTrack()).toBe(2);
		});

		it("is filled in one step, which undo and redo reverse, and stays selected", () => {
			const before = controller.serialize();
			press(1, -1, { toGx: 2, toGy: 1 });
			const selectedArea = area();
			const concourse = {
				kind: "concourse",
				subtype: "CONCOURSE_SET",
				aspect: SignalAspect.FOUR_ASPECT,
			} as const;

			expect(controller.fillSelection(concourse)).toBe(true);
			expect(controller.map.getConcourseList()).toHaveLength(4);
			expect(area()).toBe(selectedArea);
			expect(useEditorStore.getState().undoLabel).toBe("Fill area");

			const { historyRevision } = useEditorStore.getState();
			expect(controller.fillSelection(concourse)).toBe(false);
			expect(useEditorStore.getState().historyRevision).toBe(historyRevision);

			const filled = controller.serialize();
			controller.undo();
			expect(controller.serialize()).toEqual(before);
			controller.redo();
			expect(controller.serialize()).toEqual(filled);
			expect(controller.fillSelection(concourse)).toBe(false);
		});

		it("adds no undo step when the area is empty", () => {
			press(5, 5, { toGx: 8 });
			controller.deleteSelection();
			expect(useEditorStore.getState().undoLabel).toBe("Add straight track");
		});

		it("is not drawn with the right button", () => {
			press(0, 0, { toGx: 3, button: 2 });
			expect(area()).toBeNull();
		});

		it("is not drawn while the view is panned", () => {
			viewport.isPanning = true;
			press(0, 0, { toGx: 3 });
			expect(area()).toBeNull();
		});

		it("is not drawn outside railway mode", () => {
			for (const mode of ["timetable", "operate"] as const) {
				useModeStore.setState({ mode });
				press(0, 0, { toGx: 3 });
				expect(area(), mode).toBeNull();
			}
		});

		it("is not finished in a mode entered during the press", () => {
			fire("pointerdown", 0, 0);
			useModeStore.setState({ mode: "timetable" });
			fire("pointermove", 3, 0);
			fire("pointerup", 3, 0, 0);
			expect(area()).toBeNull();
		});

		it("stops at the edge of the canvas and carries on when the pointer comes back", () => {
			fire("pointerdown", 0, 0);
			fire("pointermove", 2, 0);
			fire("pointerleave", 9, 0);
			expect(area()?.right).toBe(2);
			fire("pointermove", 3, 0);
			expect(area()?.right).toBe(3);
			fire("pointerup", 3, 0, 0);
			expect(area()?.right).toBe(3);
		});

		it("ends at the edge when the button is let go outside", () => {
			fire("pointerdown", 0, 0);
			fire("pointermove", 2, 0);
			fire("pointerleave", 9, 0);
			fire("pointermove", 3, 0, 0);
			expect(area()?.right).toBe(2);
			fire("pointermove", 1, 0, 0);
			expect(area()?.right).toBe(2);
		});

		it("clears on undo, redo, a load, and a change of tool", () => {
			const select = () => {
				useEditorStore.getState().setTool("select");
				press(0, 0, { toGx: 3 });
				expect(area()).not.toBeNull();
			};
			for (const act of [
				() => controller.undo(),
				() => controller.redo(),
				() => controller.loadFromData(controller.serialize()),
				() => useEditorStore.getState().setTool("add"),
			]) {
				select();
				act();
				expect(area()).toBeNull();
			}
		});
	});

	describe("holding a piece", () => {
		const editor = () => useEditorStore.getState();
		const held = () => editor().heldPiece;
		const move = (gx: number, gy: number) =>
			canvas.dispatchEvent(
				new MouseEvent("pointermove", { clientX: cx(gx), clientY: cy(gy) }),
			);
		const leave = () => canvas.dispatchEvent(new MouseEvent("pointerleave"));
		const drawn = () =>
			world.children.filter((child) => child.label === "held-piece");
		const follower = () => defined(defined(drawn()[0]).children.at(-1));
		const shownAt = () => {
			const { x, y } = follower().position;
			const { gx, gy } = worldToGrid(x, y);
			return `${gx},${gy}`;
		};
		const outlineColor = () =>
			new Set(
				follower()
					.children.filter((child) => child instanceof Graphics)
					.flatMap((gfx) => gfx.context.instructions)
					.flatMap(({ action, data }) =>
						action === "stroke" ? [data.style.color] : [],
					),
			);
		const nameAt = (gx: number, gy: number) =>
			controller.map.getTrackAt(gx, gy)?.getText()?.getReadableText();
		const trackAt = (cells: [number, number][]) =>
			cells.map(([gx, gy]) => controller.map.hasTrackAt(gx, gy));

		/** A named station on (0,0) to (2,0), selected with the row above it. */
		beforeEach(() => {
			selectStraight();
			for (const gx of [0, 1, 2]) {
				press(gx, 0);
				controller.map.addPlatform(Platform.UP, gx, 0);
			}
			controller.nameElementAt(0, 0, "Alton", "platform");
			editor().setTool("select");
			press(0, 0, { toGx: 2, toGy: 1 });
			leave();
		});

		it("shows a cut where the original is until the pointer is on the map", () => {
			const before = controller.serialize();
			controller.cutSelection();
			expect(held()).toEqual({
				moving: true,
				width: 3,
				height: 2,
				replaced: 0,
			});
			expect(shownAt()).toBe("0,0");
			move(10, 5);
			// why: held by its middle, the cell at (1, 1) from its bottom left.
			expect(shownAt()).toBe("9,4");
			expect(controller.serialize()).toEqual(before);
		});

		it("is held by the cell the pointer is over", () => {
			move(2, 0);
			controller.copySelection();
			move(12, 5);
			press(12, 5);
			expect(editor().selectedArea).toEqual({
				left: 10,
				bottom: 5,
				right: 12,
				top: 6,
			});
		});

		it("follows a view that moves under a still pointer", () => {
			move(0, 0);
			controller.cutSelection();
			world.position.set(-64, 0);
			editor().setZoom(1);
			expect(shownAt()).toBe("2,0");
		});

		it("moves in one undo step, with the name, and selects the new place", () => {
			const before = controller.serialize();
			move(0, 0);
			controller.cutSelection();
			move(20, 5);
			press(20, 5);

			expect(held()).toBeNull();
			expect(drawn()).toEqual([]);
			expect(controller.map.getTotalTrack()).toBe(3);
			expect(nameAt(20, 5)).toBe("Alton");
			expect(editor().undoLabel).toBe("Move area");
			expect(editor().selectedArea).toEqual({
				left: 20,
				bottom: 5,
				right: 22,
				top: 6,
			});

			const after = controller.serialize();
			controller.undo();
			expect(controller.serialize()).toEqual(before);
			controller.redo();
			expect(controller.serialize()).toEqual(after);
		});

		it("moves onto part of itself, replacing nothing", () => {
			move(0, 0);
			controller.cutSelection();
			move(1, 0);
			expect(held()?.replaced).toBe(0);
			press(1, 0);
			expect(controller.map.getTotalTrack()).toBe(3);
			expect(
				trackAt([
					[0, 0],
					[1, 0],
					[3, 0],
				]),
			).toEqual([false, true, true]);
			expect(nameAt(3, 0)).toBe("Alton");
		});

		it("put back where it was adds no undo step", () => {
			const { historyRevision, selectedArea } = editor();
			move(0, 0);
			controller.cutSelection();
			press(0, 0);
			expect(held()).toBeNull();
			expect(editor().historyRevision).toBe(historyRevision);
			expect(editor().selectedArea).toEqual(selectedArea);
		});

		it.each(["cutSelection", "copySelection"] as const)(
			"pastes a second time without names after %s",
			(pickUp) => {
				move(0, 0);
				controller[pickUp]();
				press(0, 5);
				expect(nameAt(0, 5)).toBe(
					pickUp === "cutSelection" ? "Alton" : undefined,
				);
				for (const gy of [10, 15]) {
					move(1, gy);
					controller.paste();
					expect(held()?.moving).toBe(false);
					press(1, gy);
					expect(editor().undoLabel).toBe("Paste area");
				}
				expect(controller.map.getTotalTrack()).toBe(
					pickUp === "cutSelection" ? 9 : 12,
				);
				expect(nameAt(0, 9)).toBeUndefined();
				expect(controller.map.getTextList()).toHaveLength(1);
				controller.undo();
				expect(controller.map.getTotalTrack()).toBe(
					pickUp === "cutSelection" ? 6 : 9,
				);
			},
		);

		it("stays a move when paste is pressed while a cut is held", () => {
			controller.cutSelection();
			controller.paste();
			expect(held()?.moving).toBe(true);
		});

		it("counts what it would replace, and turns the outline red", () => {
			move(0, 0);
			controller.copySelection();
			expect(held()?.replaced).toBe(3);
			expect(outlineColor()).toEqual(new Set([GESTURE_INVALID_COLOR]));
			move(2, 0);
			expect(held()?.replaced).toBe(1);
			move(3, 0);
			expect(held()?.replaced).toBe(0);
			expect(outlineColor()).toEqual(new Set([GESTURE_START_COLOR]));
		});

		it("is not picked up from an area with nothing in it", () => {
			press(10, 10, { toGx: 12 });
			controller.cutSelection();
			controller.copySelection();
			controller.paste();
			expect(held()).toBeNull();
			expect(drawn()).toEqual([]);
		});

		it("is dropped by a right click, leaving nothing to undo", () => {
			const { historyRevision, selectedArea } = editor();
			const before = controller.serialize();
			controller.cutSelection();
			move(10, 10);
			press(10, 10, { button: 2 });
			expect(held()).toBeNull();
			expect(drawn()).toEqual([]);
			expect(editor().selectedArea).toBe(selectedArea);
			expect(editor().historyRevision).toBe(historyRevision);
			expect(controller.serialize()).toEqual(before);
		});

		it.each<[string, () => void]>([
			["undo", () => controller.undo()],
			[
				"redo",
				() => {
					controller.undo();
					press(0, 0, { toGx: 2 });
					controller.copySelection();
					expect(held()).not.toBeNull();
					controller.redo();
				},
			],
			["a load", () => controller.loadFromData(controller.serialize())],
			["another tool", () => editor().setTool("add")],
			["the select tool again", () => editor().setTool("select")],
			["another mode", () => useModeStore.setState({ mode: "timetable" })],
			["Escape", () => editor().setHeldPiece(null)],
			["the canvas going", () => controller.detach()],
		])("is dropped by %s, and can be pasted again", (name, drop) => {
			controller.cutSelection();
			expect(drawn()).toHaveLength(1);
			drop();
			expect(held()).toBeNull();
			expect(drawn()).toEqual([]);
			if (name === "the canvas going") return;
			useModeStore.setState({ mode: "railway" });
			controller.paste();
			expect(held()?.moving).toBe(false);
		});

		it("is pasted from another tool, which gives way to Select", () => {
			controller.copySelection();
			selectStraight();
			controller.paste();
			expect(editor().tool).toBe("select");
			expect(held()).not.toBeNull();
			press(10, 10);
			expect(controller.map.getTotalTrack()).toBe(6);
		});

		it("takes the place of the panel of a selected element", () => {
			controller.copySelection();
			editor().setHeldPiece(null);
			press(1, 0);
			expect(editor().selectedElement).not.toBeNull();
			controller.paste();
			expect(editor().selectedElement).toBeNull();
		});

		it("stays held through a pan and a drag", () => {
			controller.cutSelection();
			viewport.isPanning = true;
			press(5, 5);
			viewport.isPanning = false;
			press(5, 5, { toGx: 8 });
			expect(held()).not.toBeNull();
			expect(editor().selectedArea?.right).toBe(2);
		});

		describe("turning", () => {
			const subtypeAt = (gx: number, gy: number) =>
				controller.map.getTrackAt(gx, gy)?.data.subtype;
			const drawnSubtypes = () =>
				controller.map.getTrackList().map((track) => track.data.subtype);

			it("flips an area where it lies in one undo step, and keeps it selected", () => {
				const before = controller.serialize();
				const { selectedArea } = editor();
				controller.turnSelection("flip");
				expect(held()).toBeNull();
				expect(
					trackAt([
						[0, 0],
						[0, 1],
						[2, 1],
					]),
				).toEqual([false, true, true]);
				expect(nameAt(0, 1)).toBe("Alton");
				expect(editor().selectedArea).toEqual(selectedArea);
				expect(editor().undoLabel).toBe("Turn area");

				const after = controller.serialize();
				controller.undo();
				expect(controller.serialize()).toEqual(before);
				expect(editor().canUndo).toBe(true);
				controller.redo();
				expect(controller.serialize()).toEqual(after);
			});

			it("rotates a square where it lies", () => {
				press(0, 0, { toGx: 2, toGy: 2 });
				controller.turnSelection("right");
				expect(held()).toBeNull();
				expect([0, 1, 2].map((gy) => subtypeAt(0, gy))).toEqual(
					Array(3).fill(StraightType.STRAIGHTV),
				);
				expect(controller.map.getTotalTrack()).toBe(3);
			});

			it("picks up an area that is not square, already rotated, and moves it in one step", () => {
				const before = controller.serialize();
				controller.turnSelection("right");
				expect(held()).toMatchObject({ moving: true, width: 2, height: 3 });
				expect(controller.serialize()).toEqual(before);

				move(20, 5);
				press(20, 5);
				const area = defined(editor().selectedArea);
				expect(isInArea(area, 20, 5)).toBe(true);
				expect([area.right - area.left, area.top - area.bottom]).toEqual([
					1, 2,
				]);
				expect(drawnSubtypes()).toEqual(Array(3).fill(StraightType.STRAIGHTV));
				expect(nameAt(area.left, area.bottom)).toBe("Alton");
				expect(editor().undoLabel).toBe("Move area");
				controller.undo();
				expect(controller.serialize()).toEqual(before);
			});

			it("keeps the grabbed track under the pointer in the hand", () => {
				move(2, 0);
				controller.copySelection();
				move(10, 5);
				controller.turnSelection("left");
				press(10, 5);
				// why: grabbed by the right end of the line, which a left turn makes the top.
				expect([3, 4, 5, 6].map((gy) => subtypeAt(10, gy))).toEqual([
					...Array(3).fill(StraightType.STRAIGHTV),
					undefined,
				]);
			});

			it("gives the turned copy, without names, when pasted again", () => {
				controller.cutSelection();
				controller.turnSelection("right");
				move(20, 5);
				press(20, 5);
				move(30, 5);
				controller.paste();
				expect(held()).toMatchObject({ moving: false, width: 2, height: 3 });
				press(30, 5);
				const { left, bottom } = defined(editor().selectedArea);
				expect(subtypeAt(left, bottom)).toBe(StraightType.STRAIGHTV);
				expect(nameAt(left, bottom)).toBeUndefined();
				expect(controller.map.getTextList()).toHaveLength(1);
			});

			it("changes the map when a turned cut is put back where it was", () => {
				move(1, 0);
				controller.cutSelection();
				controller.turnSelection("flip");
				move(1, 1);
				press(1, 1);
				expect(editor().selectedArea?.bottom).toBe(0);
				expect(editor().undoLabel).toBe("Move area");
				expect(trackAt([[1, 1]])).toEqual([true]);
			});

			it("draws the turned piece", () => {
				controller.cutSelection();
				const outline = () =>
					defined(follower().children.at(-1)).getLocalBounds();
				expect(outline().width).toBeGreaterThan(outline().height);
				controller.turnSelection("left");
				expect(outline().width).toBeLessThan(outline().height);
			});

			it("is cancelled with nothing to undo", () => {
				const { historyRevision } = editor();
				controller.turnSelection("left");
				editor().setHeldPiece(null);
				expect(editor().historyRevision).toBe(historyRevision);
			});

			it.each(["flip", "right"] as const)(
				"does nothing to an area with nothing in it, %s",
				(turn) => {
					press(10, 10, { toGx: 12 });
					const { historyRevision } = editor();
					controller.turnSelection(turn);
					expect(held()).toBeNull();
					expect(editor().historyRevision).toBe(historyRevision);
				},
			);
		});

		describe("with a picture", () => {
			const places = () =>
				controller.map
					.getPictures()
					.map((p) => [p.getLocationX(), p.getLocationY()]);

			beforeEach(() => {
				vi.mocked(decodePicture).mockClear();
				controller.map.addPicture(pngImage("station"), 0, 1);
				controller.map.addPicture(pngImage("far away"), 30, 30);
			});

			it("moves it in one undo step, and draws the pictures again each time", () => {
				const step = (act: () => void) => {
					layers.picture.sync.mockClear();
					act();
					expect(layers.picture.sync).toHaveBeenCalledWith(controller.map);
				};
				const before = controller.serialize();
				move(0, 0);
				controller.cutSelection();
				step(() => press(10, 5));
				expect(places()).toEqual([
					[30, 30],
					[10, 6],
				]);
				step(() => controller.undo());
				expect(controller.serialize()).toEqual(before);
				step(() => controller.redo());
				expect(places()).toContainEqual([10, 6]);
			});

			it("shows it beneath the held piece, decoded once however it is turned", () => {
				controller.cutSelection();
				controller.turnSelection("right");
				const art = defined(follower().children[0]);
				expect(art.children[0]?.label).toBe("picture-layer");
				expect(vi.mocked(decodePicture).mock.calls).toEqual([
					[expect.objectContaining({ name: "station" })],
				]);
			});

			it("deletes it with the area", () => {
				controller.deleteSelection();
				expect(places()).toEqual([[30, 30]]);
			});

			it("refuses a paste that goes over the limit, changing nothing and saying why", () => {
				controller.copySelection();
				for (const picture of [...controller.map.getPictures()]) {
					controller.map.deletePicture(picture);
				}
				for (let seed = 1; seed <= 5; seed++) {
					const image = pngImage(`large${seed}`, seed, 2 * 1024 * 1024);
					controller.map.addPicture(image, 50 + seed, 50);
				}
				const before = controller.serialize();
				const { historyRevision } = editor();
				press(10, 10);
				expect(controller.serialize()).toEqual(before);
				expect(editor().historyRevision).toBe(historyRevision);
				expect(useTimetableStore.getState().loadError).toMatch(
					/“station” takes the railway over 10 MB/,
				);
				expect(drawn()).toEqual([]);
			});
		});

		it("is drawn again when the theme changes", () => {
			controller.cutSelection();
			const art = () => defined(follower().children[0]?.children[2]);
			const sprites = () => defined(art().children[0]).children;
			const [before] = sprites();
			controller.refreshGhost();
			expect(sprites()).toHaveLength(3);
			expect(sprites()[0]).not.toBe(before);
			expect(before?.destroyed).toBe(true);
		});
	});

	describe("text drag", () => {
		/** A text at grid (2, 2) that the stub layer reports under every pointer. */
		function placeHitText() {
			useEditorStore.getState().setTool("text");
			controller.placeText(64, -64, "Hello", { family: "sans", pointSize: 12 });
			const text = defined(controller.map.getTextList()[0], "getTextList()[0]");
			layers.text.hitTest.mockReturnValue(text);
			return text;
		}

		it("moves a text in railway mode", () => {
			const text = placeHitText();
			press(2, 2, { toGx: 4 });
			expect(text.getLocationX()).toBeCloseTo(4);
		});

		it("cannot start outside railway mode, where the map is read-only", () => {
			const text = placeHitText();
			useModeStore.setState({ mode: "timetable" });
			press(2, 2, { toGx: 4 });
			expect(text.getLocationX()).toBeCloseTo(2);
		});

		it("cannot start while a cell pick has borrowed the press", () => {
			const text = placeHitText();
			useTimetableStore.setState({
				pendingCellPick: { serviceRef: "1A01", actionIndex: 0, field: "rear" },
				completeCellPick: vi.fn(),
			});
			press(2, 2, { toGx: 4 });
			expect(text.getLocationX()).toBeCloseTo(2);
		});
	});

	describe("document operations from the dialogs and panels", () => {
		it("edits and deletes a text by its grid location", () => {
			controller.placeText(64, -64, "Hello", { family: "sans", pointSize: 12 });
			const text = defined(controller.map.getTextList()[0], "getTextList()[0]");
			const [tx, ty] = [text.getLocationX(), text.getLocationY()];
			expect(controller.getTextByLocation(tx, ty)).toBe(text);

			controller.updateTextAt(tx, ty, "World");
			expect(text.getReadableText()).toBe("World");
			controller.updateTextAt(tx, ty, "");
			expect(controller.map.getTextList()).toHaveLength(0);
		});

		it("applies and restores speed across the selected section", () => {
			selectStraight();
			press(0, 1);
			press(1, 1);
			useEditorStore.getState().setSectionEnd({ gx: 1, gy: 1 }, [
				{ gx: 0, gy: 1 },
				{ gx: 1, gy: 1 },
			]);
			const track = controller.map.getTrackAt(1, 1);
			const before = track?.getTrackMainSpeed();

			controller.applySectionEdit({ mainSpeed: 40, mainLength: 100 });
			expect(track?.getTrackMainSpeed()).toBe(40);
			controller.restoreSection();
			expect(track?.getTrackMainSpeed()).toBe(before);
		});

		it("clears the section highlight from the map", () => {
			layers.linkHighlight.clearSectionHighlight.mockClear();
			controller.clearSectionHighlight();
			expect(layers.linkHighlight.clearSectionHighlight).toHaveBeenCalledOnce();
		});

		it("names a platform track", () => {
			selectStraight();
			press(0, 1);
			controller.map.addPlatform(Platform.UP, 0, 1);
			controller.nameElementAt(0, 1, "Ashfield", "platform");
			expect(controller.map.getTrackAt(0, 1)?.getNamed()).toBe(true);
		});

		describe("a change of name", () => {
			const unnamed = () => useEditorStore.getState().trackStatus?.unnamed;
			const unknownStops = () =>
				useTimetableStore
					.getState()
					.issues.filter((i) => i.code === "unknown-location").length;

			beforeEach(() => {
				selectStraight();
				press(0, 1);
				const editor = useEditorStore.getState();
				editor.selectKind("platform");
				editor.selectSubtype("PLATFORM_UP_SET");
				press(0, 1);
			});

			it("updates how many elements still need one", () => {
				expect(unnamed()).toBe(1);
				controller.nameElementAt(0, 1, "Ashfield", "platform");
				expect(unnamed()).toBe(0);

				controller.undo();
				expect(unnamed()).toBe(1);
				controller.redo();
				expect(unnamed()).toBe(0);

				press(0, 1, { button: 2 });
				expect(unnamed()).toBe(0);
				controller.undo();
				expect(unnamed()).toBe(0);
			});

			it("rechecks the timetable booked against the old one", () => {
				controller.nameElementAt(0, 1, "Ashfield", "platform");
				const { addService, addAction } = useTimetableStore.getState();
				const ref = addService(controller.map);
				addAction(
					ref,
					{ kind: "stop", location: "Ashfield", arrive: 21_600 },
					controller.map,
				);
				expect(unknownStops()).toBe(0);

				const text = defined(controller.map.getTextList()[0], "the label");
				const [tx, ty] = [text.getLocationX(), text.getLocationY()];
				controller.updateTextAt(tx, ty, "Barton");
				expect(unknownStops()).toBe(1);
				controller.updateTextAt(tx, ty, "Ashfield");
				expect(unknownStops()).toBe(0);
				controller.updateTextAt(tx, ty, "");
				expect(unknownStops()).toBe(1);
				expect(unnamed()).toBe(1);
			});
		});

		it("rebuilds the ghost after the textures change", () => {
			selectStraight();
			controller.refreshGhost();
			expect(controller.ghost.children).toHaveLength(1);
		});
	});
});
