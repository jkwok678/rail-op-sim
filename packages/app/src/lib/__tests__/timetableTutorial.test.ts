// @vitest-environment jsdom
import {
	createDefaultTrainSpec,
	createEmptyTimetable,
	deserializeMap,
	ExitType,
	Map as RailMap,
	type SerializedMap,
	SignalType,
	StraightType,
	serializeMap,
	type Timetable,
	validateTimetable,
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
import { startEngineHost } from "#/host/engine-host";
import {
	applyOperateIntent,
	changeSpeed,
	runOrPause,
} from "#/lib/operateActions";
import {
	type PracticeRailway,
	practiceRailway,
	readPracticeLine,
} from "#/lib/practiceLine";
import {
	continueToTimetableTutorial,
	startTimetableTutorial,
} from "#/lib/timetableLesson";
import {
	NOTHING_RUN,
	TIMETABLE_STEPS,
	type TimetableSession,
	timetableCard,
} from "#/lib/timetableTutorial";
import { loadScenario } from "#/lib/welcomeActions";
import { createHeatmapLayer } from "#/renderer/layers/HeatmapLayer";
import { TUTORIAL } from "#/scenarios";
import { type AddKind, useEditorStore } from "#/store/editor-store";
import { useModeStore } from "#/store/mode-store";
import { useOperateStore } from "#/store/operate-store";
import { useReplacePromptStore } from "#/store/replace-prompt-store";
import { closeSimSession, openSimSession } from "#/store/sim-bridge";
import { useTimetableStore } from "#/store/timetable-store";
import {
	endTutorial,
	finishLesson,
	useTutorialStore,
} from "#/store/tutorial-store";
import { useWelcomeStore } from "#/store/welcome-store";
import { memoryTransports } from "#/transport/__tests__/memory";
import type { EngineToHost, HostToEngine } from "#/transport/types";
import { defined, simView, trainView } from "./test-helpers";

const CELL = 32;
const { railway: tutorialRailway } = await loadScenario(
	TUTORIAL,
	TUTORIAL.defaultTimetable,
);

let canvas: HTMLCanvasElement;
let controller: PlacementController;
let now = 0;
const frameView = vi.fn();
let frame: () => void = () => {};

const editor = () => useEditorStore.getState();
const tt = () => useTimetableStore.getState();
const card = () => defined(useTutorialStore.getState().card, "timetable card");
const step = () => card().step;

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

function place(kind: AddKind, subtype: string, gy: number, ...cells: number[]) {
	if (editor().tool !== "add") editor().setTool("add");
	editor().selectKind(kind);
	editor().selectSubtype(subtype);
	for (const gx of cells) click(gx, gy);
}

/** Build a complete 10-cell practice line starting at `(x, y)`. */
function buildPracticeLine(x: number, y: number, name = "Oakridge") {
	place("exit", ExitType.EXITLEFT, y, x);
	place(
		"straight",
		StraightType.STRAIGHTH,
		y,
		...[1, 3, 4, 5, 6, 8].map((dx) => x + dx),
	);
	place("signal", SignalType.SIGNALRIGHT, y, x + 2, x + 7);
	place("exit", ExitType.EXITRIGHT, y, x + 9);
	place("platform", "PLATFORM_UP_SET", y, x + 4, x + 5);

	editor().setTool("text");
	click(x + 4, y);
	const target = defined(editor().pendingNameTarget, "name dialog");
	controller.nameElementAt(target.gx, target.gy, name, target.kind);
	editor().setPendingNameTarget(null);

	editor().setTool("section");
	click(x, y);
	click(x + 9, y);
	controller.applySectionEdit({ mainSpeed: 100, mainLength: 100 });

	editor().setTool("direction");
	click(x, y);
	click(x + 9, y);
}

/** The real engine host, on a clock the test moves. */
function openSession(map: SerializedMap, timetable: Timetable) {
	const [host, engine] = memoryTransports<HostToEngine, EngineToHost>();
	startEngineHost(
		engine,
		{
			now: () => now,
			schedule: (run) => {
				frame = run;
				return () => {
					frame = () => {};
				};
			},
		},
		() => 0,
	);
	openSimSession(map, timetable, host);
}

function runUntil(done: () => boolean, realSeconds = 60): number {
	const from = now;
	while (!done()) {
		if (now - from > realSeconds * 1000) {
			throw new Error(`still at: ${card().title} — ${card().text}`);
		}
		now += 100;
		frame();
	}
	return (now - from) / 1000;
}

async function setRoute(
	from: { gx: number; gy: number },
	to: { gx: number; gy: number },
) {
	const kind = "preferred";
	await applyOperateIntent({ type: "startRoute", at: from, kind });
	const { routeStart } = useOperateStore.getState();
	await applyOperateIntent({
		type: "finishRoute",
		from: defined(routeStart, "route start"),
		to,
		via: [],
		kind,
	});
	expect(useOperateStore.getState().notice).toBeNull();
}

function sessionOf(
	railway: PracticeRailway,
	overrides: Partial<TimetableSession> = {},
): TimetableSession {
	const timetable = overrides.timetable ?? createEmptyTimetable();
	return {
		railway,
		mode: "timetable",
		timetable,
		issues: [],
		selectedServiceRef: timetable.services[0]?.ref ?? null,
		selectedActionIndex: null,
		pendingCellPick: null,
		operate: { view: null, status: "idle", cancelArmed: false },
		progress: NOTHING_RUN,
		...overrides,
	};
}

const OAKRIDGE: PracticeRailway = {
	westExit: { gx: -4, gy: 2 },
	nextCell: { gx: -3, gy: 2 },
	signal1: { gx: -2, gy: 2 },
	signal2: { gx: 3, gy: 2 },
	eastExit: { gx: 5, gy: 2 },
	station: "Oakridge",
};

beforeEach(() => {
	resetStores();
	frameView.mockClear();
	now = 0;
	frame = () => {};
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
			frame: frameView,
			visibleRect: () => null,
		},
	});
	controller.attach();
	placement.current = controller;
	useModeStore.setState({ confirmLeaveOperate: () => true });
	useWelcomeStore.setState({ open: false, booted: true });
	useReplacePromptStore.setState(useReplacePromptStore.getInitialState(), true);
});

afterEach(() => {
	endTutorial();
	closeSimSession();
	controller.detach();
	placement.current = null;
	resetStores();
});

describe("practiceRailway", () => {
	it("extracts landmarks from a user-built line at non-zero coordinates", () => {
		buildPracticeLine(-4, 2, "Oakridge");
		expect(practiceRailway(readPracticeLine(controller.map))).toEqual(OAKRIDGE);
	});

	it("extracts landmarks from the ready-made tutorial railway", () => {
		const map = new RailMap();
		deserializeMap(tutorialRailway.map, map);
		expect(practiceRailway(readPracticeLine(map))).toEqual({
			westExit: { gx: 0, gy: 0 },
			nextCell: { gx: 1, gy: 0 },
			signal1: { gx: 4, gy: 0 },
			signal2: { gx: 12, gy: 0 },
			eastExit: { gx: 15, gy: 0 },
			station: "Elmfield",
		});
	});

	it("returns null for an empty or incomplete line", () => {
		expect(practiceRailway(readPracticeLine(controller.map))).toBeNull();

		// Missing east exit and platform
		place("exit", ExitType.EXITLEFT, 0, 0);
		place("straight", StraightType.STRAIGHTH, 0, 1);
		place("signal", SignalType.SIGNALRIGHT, 0, 2);
		expect(practiceRailway(readPracticeLine(controller.map))).toBeNull();

		// Has both signals and east exit, but no named platform
		place("straight", StraightType.STRAIGHTH, 0, 3, 4, 5, 6, 8);
		place("signal", SignalType.SIGNALRIGHT, 0, 7);
		place("exit", ExitType.EXITRIGHT, 0, 9);
		expect(practiceRailway(readPracticeLine(controller.map))).toBeNull();
	});
});

describe("doing what the timetable tutorial says", () => {
	it("walks through all 9 steps on a user-built line at non-zero coords using a real engine", async () => {
		buildPracticeLine(-4, 2, "Oakridge");
		expect(await continueToTimetableTutorial()).toEqual({ ok: true });
		expect(useModeStore.getState().mode).toBe("timetable");

		const titles: string[] = [];
		const record = () => {
			expect(card().canNext).toBe(false);
			titles.push(card().title);
		};

		// Step 1: Set when the day starts
		expect(step()).toBe(1);
		expect(card().canRestart).toBe(false);
		record();
		tt().setStartTime(6 * 3600, controller.map);

		// Step 2: Add a service
		expect(step()).toBe(2);
		expect(card().canRestart).toBe(false);
		record();
		const ref = tt().addService(controller.map);

		// Step 3: Start a new train (non-zero coords pick guidance)
		expect(step()).toBe(3);
		expect(card().canRestart).toBe(false);
		record();
		expect(card().text).toMatch(/Start a new train/);
		tt().addAction(
			ref,
			{
				kind: "startNew",
				time: 6 * 3600,
				rear: { gx: 0, gy: 0 },
				front: { gx: 0, gy: 0 },
			},
			controller.map,
		);
		tt().selectAction(0);
		expect(card().text).toMatch(
			/Rear is at \(0, 0\), not your west exit.*crosshair next to Rear/,
		);
		tt().beginCellPick({ serviceRef: ref, actionIndex: 0, field: "rear" });
		expect(card().text).toMatch(/Click the west exit on the map/);
		tt().completeCellPick(OAKRIDGE.westExit, controller.map);

		expect(card().text).toMatch(/crosshair next to Front/);
		tt().beginCellPick({ serviceRef: ref, actionIndex: 0, field: "front" });
		expect(card().text).toMatch(
			/Click the square just to the right of the west exit/,
		);
		tt().completeCellPick(OAKRIDGE.nextCell, controller.map);

		// Step 4: Stop at the station
		expect(step()).toBe(4);
		expect(card().canRestart).toBe(false);
		record();
		tt().addAction(
			ref,
			{
				kind: "stop",
				location: "Oakridge",
				arrive: 6 * 3600 + 60,
				depart: 6 * 3600 + 120,
			},
			controller.map,
		);

		// Step 5: Leave the map
		expect(step()).toBe(5);
		expect(card().canRestart).toBe(false);
		record();
		tt().addAction(
			ref,
			{
				kind: "finishExit",
				time: 6 * 3600 + 180,
				exits: [],
			},
			controller.map,
		);
		expect(card().text).toMatch(/Press Add an exit/);
		tt().beginCellPick({
			serviceRef: ref,
			actionIndex: 2,
			field: "exit",
			exitIndex: 0,
		});
		expect(card().text).toMatch(/Click the east exit on the map/);
		tt().completeCellPick(OAKRIDGE.eastExit, controller.map);

		// Step 6: Open Operate
		expect(step()).toBe(6);
		expect(card().canRestart).toBe(false);
		expect(tt().issues).toEqual([]);
		expect(card().text).toMatch(/No problems found/);
		record();

		expect(useModeStore.getState().setMode("operate")).toBe(true);

		// Step 7: Set both routes and press Run
		expect(step()).toBe(7);
		expect(card().canRestart).toBe(false);
		record();
		openSession(serializeMap(controller.map), tt().timetable);
		expect(card().canRestart).toBe(false);
		await setRoute(OAKRIDGE.signal1, OAKRIDGE.signal2);
		expect(card().text).toMatch(/second signal, then the east exit/);
		await setRoute(OAKRIDGE.signal2, OAKRIDGE.eastExit);
		expect(card().text).toMatch(/Both routes are set/);
		changeSpeed(1);
		changeSpeed(1);
		runOrPause();

		// Step 8: Watch your train
		expect(step()).toBe(8);
		expect(card().canRestart).toBe(true);
		record();
		runUntil(() => /standing at Oakridge/.test(card().text));
		expect(card().text).toMatch(/It leaves at 06:02/);
		runUntil(() => /heading out/.test(card().text));
		expect(
			defined(useOperateStore.getState().view, "view").time,
		).toBeGreaterThanOrEqual(6 * 3600 + 120);
		runUntil(() => step() === 9, 60);

		// Step 9: That's it
		expect(step()).toBe(9);
		expect(card().canRestart).toBe(true);
		record();

		expect(titles).toEqual([
			"Set when the day starts",
			"Add a service",
			"Start a new train",
			"Stop at the station",
			"Leave the map",
			"Open Operate",
			"Set both routes and press Run",
			"Watch your train",
			"That's it",
		]);
		expect(titles).toHaveLength(TIMETABLE_STEPS);
	});
});

describe("custom working times", () => {
	function makeTimetable(
		startTime: number,
		trainTime: number,
		arrive = trainTime + 60,
		depart = trainTime + 120,
		exitTime = trainTime + 180,
	): Timetable {
		return {
			...createEmptyTimetable(),
			startTime,
			services: [
				{
					ref: "1A01",
					actions: [
						{
							kind: "startNew",
							time: trainTime,
							rear: OAKRIDGE.westExit,
							front: OAKRIDGE.nextCell,
						},
						{ kind: "stop", location: OAKRIDGE.station, arrive, depart },
						{ kind: "finishExit", time: exitTime, exits: [OAKRIDGE.eastExit] },
					],
				},
			],
		};
	}

	it("accepts custom times like 08:00, 08:01–08:02, 08:03 without arguing", () => {
		const timetable = makeTimetable(8 * 3600, 8 * 3600);
		const result = timetableCard(sessionOf(OAKRIDGE, { timetable }));
		expect(result).toMatchObject({ step: 6, stuck: false, canNext: false });
		expect(result.text).toMatch(/No problems found/);
	});

	it("accepts 00:00 Day starts with a 00:00 train, but rejects 00:00 with a 06:00 train", () => {
		const midnight = makeTimetable(0, 0);
		expect(
			timetableCard(sessionOf(OAKRIDGE, { timetable: midnight })).step,
		).toBe(6);

		const mismatch = makeTimetable(0, 6 * 3600);
		const cardResult = timetableCard(
			sessionOf(OAKRIDGE, { timetable: mismatch }),
		);
		expect(cardResult.step).toBe(1);
		expect(cardResult.text).toMatch(/06:00/);
	});

	it("stays on Step 3 when train starts more than 10 minutes after Day starts", () => {
		const late = makeTimetable(6 * 3600, 6 * 3600 + 11 * 60);
		const cardResult = timetableCard(sessionOf(OAKRIDGE, { timetable: late }));
		expect(cardResult.step).toBe(3);
		expect(cardResult.text).toMatch(/within ten minutes/);
	});
});

describe("error and recovery states", () => {
	it("shows the editor's exact issue message at Step 6 when validation fails", () => {
		buildPracticeLine(-4, 2, "Oakridge");
		const badTimetable: Timetable = {
			...createEmptyTimetable(),
			startTime: 6 * 3600,
			services: [
				{
					ref: "1A01",
					actions: [
						{
							kind: "startNew",
							time: 6 * 3600,
							rear: OAKRIDGE.westExit,
							front: OAKRIDGE.nextCell,
						},
						{
							kind: "stop",
							location: OAKRIDGE.station,
							arrive: 6 * 3600 + 60,
							depart: 6 * 3600 + 120,
						},
						{
							kind: "finishExit",
							time: 6 * 3600 + 180,
							exits: [OAKRIDGE.eastExit],
						},
					],
				},
			],
		};
		const issues = validateTimetable(badTimetable, controller.map);
		const firstError = defined(
			issues.find((i) => i.severity === "error"),
			"validation error",
		);
		const result = timetableCard(
			sessionOf(OAKRIDGE, { timetable: badTimetable, issues }),
		);
		expect(result.step).toBe(6);
		expect(result.text).toContain(firstError.message);
	});

	it.each(["crashed", "spad"] as const)(
		"sets stuck and canRestart on %s while leaving the timetable untouched",
		(status) => {
			const timetable: Timetable = {
				...createEmptyTimetable(),
				startTime: 6 * 3600,
				services: [
					{
						ref: "1A01",
						actions: [
							{
								kind: "startNew",
								time: 6 * 3600,
								rear: OAKRIDGE.westExit,
								front: OAKRIDGE.nextCell,
							},
							{
								kind: "stop",
								location: OAKRIDGE.station,
								arrive: 6 * 3600 + 60,
								depart: 6 * 3600 + 120,
							},
							{
								kind: "finishExit",
								time: 6 * 3600 + 180,
								exits: [OAKRIDGE.eastExit],
							},
						],
					},
				],
			};
			const snapshot = structuredClone(timetable);
			const view = simView({ run: "running", trains: [trainView({ status })] });
			const result = timetableCard(
				sessionOf(OAKRIDGE, {
					mode: "operate",
					timetable,
					operate: { view, status: "ready", cancelArmed: false },
				}),
			);
			expect(result.stuck).toBe(true);
			expect(result.canRestart).toBe(true);
			expect(timetable).toEqual(snapshot);
		},
	);

	it("sets stuck and canRestart when the stop is missed", () => {
		const timetable: Timetable = {
			...createEmptyTimetable(),
			startTime: 6 * 3600,
			services: [
				{
					ref: "1A01",
					actions: [
						{
							kind: "startNew",
							time: 6 * 3600,
							rear: OAKRIDGE.westExit,
							front: OAKRIDGE.nextCell,
						},
						{
							kind: "stop",
							location: OAKRIDGE.station,
							arrive: 6 * 3600 + 60,
							depart: 6 * 3600 + 120,
						},
						{
							kind: "finishExit",
							time: 6 * 3600 + 180,
							exits: [OAKRIDGE.eastExit],
						},
					],
				},
			],
		};
		const view = simView({
			run: "running",
			trains: [trainView({ timetableIndex: 2 })],
		});
		const result = timetableCard(
			sessionOf(OAKRIDGE, {
				mode: "operate",
				timetable,
				operate: { view, status: "ready", cancelArmed: false },
			}),
		);
		expect(result.stuck).toBe(true);
		expect(result.canRestart).toBe(true);
	});

	it("appends hints for paused clock and locked routes, and prompts to turn off Cancel", () => {
		const timetable: Timetable = {
			...createEmptyTimetable(),
			startTime: 6 * 3600,
			services: [
				{
					ref: "1A01",
					actions: [
						{
							kind: "startNew",
							time: 6 * 3600,
							rear: OAKRIDGE.westExit,
							front: OAKRIDGE.nextCell,
						},
						{
							kind: "stop",
							location: OAKRIDGE.station,
							arrive: 6 * 3600 + 60,
							depart: 6 * 3600 + 120,
						},
						{
							kind: "finishExit",
							time: 6 * 3600 + 180,
							exits: [OAKRIDGE.eastExit],
						},
					],
				},
			],
		};
		const paused = timetableCard(
			sessionOf(OAKRIDGE, {
				mode: "operate",
				timetable,
				operate: {
					view: simView({ run: "paused" }),
					status: "ready",
					cancelArmed: false,
				},
			}),
		);
		expect(paused.text).toMatch(/The clock is paused/);

		const locked = timetableCard(
			sessionOf(OAKRIDGE, {
				mode: "operate",
				timetable,
				operate: {
					view: simView({
						run: "running",
						lockedRoutes: [{ id: "L1", segs: [], releaseAt: 60 }],
					}),
					status: "ready",
					cancelArmed: false,
				},
			}),
		);
		expect(locked.text).toMatch(/locked/);

		const cancel = timetableCard(
			sessionOf(OAKRIDGE, {
				mode: "operate",
				timetable,
				operate: {
					view: simView({ run: "prestart" }),
					status: "ready",
					cancelArmed: true,
				},
			}),
		);
		expect(cancel.text).toMatch(/Turn off Cancel/);
	});

	it("keeps the lesson running when returning to Timetable and ends it when going to Railway", async () => {
		buildPracticeLine(-4, 2, "Oakridge");
		tt().replaceTimetable(
			{
				...createEmptyTimetable(),
				startTime: 6 * 3600,
				services: [
					{
						ref: "1A01",
						train: createDefaultTrainSpec(),
						actions: [
							{
								kind: "startNew",
								time: 6 * 3600,
								rear: OAKRIDGE.westExit,
								front: OAKRIDGE.nextCell,
							},
							{
								kind: "stop",
								location: OAKRIDGE.station,
								arrive: 6 * 3600 + 60,
								depart: 6 * 3600 + 120,
							},
							{
								kind: "finishExit",
								time: 6 * 3600 + 180,
								exits: [OAKRIDGE.eastExit],
							},
						],
					},
				],
			},
			controller.map,
		);
		// Start lesson directly in timetable mode
		useModeStore.setState({ mode: "timetable" });
		const service = tt().timetable.services[0];
		expect(service).toBeDefined();
		expect(await continueToTimetableTutorial()).toEqual({ ok: true });
		expect(step()).toBe(6);

		// Go to operate, then back to timetable
		expect(useModeStore.getState().setMode("operate")).toBe(true);
		expect(step()).toBe(7);
		expect(useModeStore.getState().setMode("timetable")).toBe(true);
		expect(useTutorialStore.getState().card).not.toBeNull();
		expect(step()).toBe(6);

		// Edit timetable -> steps back to earlier step
		tt().setStartTime(0, controller.map);
		expect(step()).toBe(1);

		// Going to railway ends the lesson
		expect(useModeStore.getState().setMode("railway")).toBe(true);
		expect(useTutorialStore.getState().card).toBeNull();
	});
});

describe("starting from both railways and finishing", () => {
	it("frames the railway again for the panel of each mode, until the lesson ends", async () => {
		vi.useFakeTimers();
		try {
			buildPracticeLine(-4, 2, "Oakridge");
			await continueToTimetableTutorial();
			vi.runAllTimers();
			expect(frameView).toHaveBeenCalledTimes(1);
			for (const [mode, times] of [
				["operate", 2],
				["timetable", 3],
				["railway", 3],
			] as const) {
				useModeStore.setState({ mode });
				vi.runAllTimers();
				expect(frameView).toHaveBeenCalledTimes(times);
			}
		} finally {
			vi.useRealTimers();
		}
	});

	it("loads the ready-made tutorial railway with an empty timetable and begins the lesson", async () => {
		expect(await startTimetableTutorial()).toEqual({ ok: true });
		expect(useModeStore.getState().mode).toBe("timetable");
		expect(tt().timetable.services).toEqual([]);
		expect(practiceRailway(readPracticeLine(controller.map))).toEqual({
			westExit: { gx: 0, gy: 0 },
			nextCell: { gx: 1, gy: 0 },
			signal1: { gx: 4, gy: 0 },
			signal2: { gx: 12, gy: 0 },
			eastExit: { gx: 15, gy: 0 },
			station: "Elmfield",
		});
		expect(card().step).toBe(1);
	});

	it("does not begin the lesson if startTimetableOn is cancelled", async () => {
		buildPracticeLine(0, 0, "KeepMe");
		const promise = startTimetableTutorial("dialog");
		await vi.waitFor(() =>
			expect(useReplacePromptStore.getState().open).toBe(true),
		);
		useReplacePromptStore.getState().answer(false);
		expect(await promise).toEqual({ ok: false, message: null });
		expect(useTutorialStore.getState().card).toBeNull();
	});

	it("keeps the user's built railway when continuing from the build tutorial", async () => {
		buildPracticeLine(-4, 2, "Oakridge");
		expect(await continueToTimetableTutorial()).toEqual({ ok: true });
		expect(useModeStore.getState().mode).toBe("timetable");
		expect(practiceRailway(readPracticeLine(controller.map))).toEqual(OAKRIDGE);
		expect(card().step).toBe(1);
	});

	it("leads on to passing two trains", async () => {
		expect(await startTimetableTutorial()).toEqual({ ok: true });
		finishLesson();
		expect(useTutorialStore.getState().lesson).toBeNull();
		await vi.waitFor(() =>
			expect(useReplacePromptStore.getState().open).toBe(true),
		);
		useReplacePromptStore.getState().answer(true);
		await vi.waitFor(() => expect(card().title).toBe("Two trains, one line"));
		expect(useModeStore.getState().mode).toBe("operate");
		expect(tt().timetable.services.map(({ ref }) => ref)).toEqual([
			"1T01",
			"1T02",
		]);
	});
});
