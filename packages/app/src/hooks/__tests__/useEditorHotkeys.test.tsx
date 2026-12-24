// @vitest-environment jsdom

import {
	createEmptyTimetable,
	parseSimTime,
	type Timetable,
	type TimetableIssue,
} from "@rail-op-sim/shared";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountPlacementController } from "#/editor/__tests__/mountController";
import type { PlacementController } from "#/editor/PlacementController";
import { placement } from "#/editor/placement";
import { addLine } from "#/editor/tools/__tests__/toolHarness";
import { useEditorHotkeys } from "#/hooks/useEditorHotkeys";
import { loadDocument, saveDocument } from "#/lib/documentActions";
import { SHORTCUTS, shortcutDisplay } from "#/lib/shortcuts";
import { FIT_PADDING } from "#/lib/viewportActions";
import {
	type SelectedElement,
	type TrackStatus,
	useEditorStore,
} from "#/store/editor-store";
import { useModeStore } from "#/store/mode-store";
import { useOperateStore } from "#/store/operate-store";
import { useTimetableStore } from "#/store/timetable-store";
import { useWelcomeStore } from "#/store/welcome-store";
import { defined, simView } from "../../lib/__tests__/test-helpers";

const sent = vi.hoisted((): unknown[] => []);
vi.mock("#/store/sim-bridge", () => ({
	simCommand: async (cmd: unknown) => {
		sent.push(cmd);
		return { ok: true };
	},
}));

vi.mock("#/lib/documentActions", () => ({
	saveDocument: vi.fn(),
	loadDocument: vi.fn(async () => {}),
}));

/**
 * Exercises the bindings end to end against a real DOM, because the things most
 * likely to break — a key firing behind an overlay, or a disabled tool being
 * reachable anyway — only show up once the manager is actually listening.
 */
function Harness() {
	useEditorHotkeys();
	return null;
}

const completeRailway: TrackStatus = {
	total: 4,
	connected: true,
	complete: true,
	dangling: 0,
	unpairedLinked: 0,
	unnamed: 0,
	undirected: 0,
	brokenRoutes: 0,
	firstIssue: null,
};

const concourse: SelectedElement = {
	gx: 1,
	gy: 1,
	title: "Concourse",
	track: null,
	name: { kind: "concourse", text: "" },
};

const reset = () => {
	useModeStore.setState({ mode: "railway" });
	useWelcomeStore.setState({ open: false });
	useTimetableStore.setState({
		timetable: createEmptyTimetable(),
		selectedServiceRef: null,
		selectedCommentIndex: null,
		selectedActionIndex: null,
		issues: [],
		pendingCellPick: null,
		serviceOrder: "timetable",
	});
	useEditorStore.setState({
		tool: "select",
		selectedKind: null,
		pendingText: null,
		pendingNameTarget: null,
		showShortcuts: false,
		showGrid: true,
		trackStatus: null,
		sectionStart: null,
		selectedElement: null,
		selectedArea: null,
		heldPiece: null,
		directionStart: null,
		directionMode: "set",
	});
};

/** Press a key on the document, the way the manager hears it. */
const press = (key: string, init: KeyboardEventInit = {}) => {
	const event = new KeyboardEvent("keydown", {
		key,
		bubbles: true,
		cancelable: true,
		...init,
	});
	document.dispatchEvent(event);
	return event;
};

/** Modifier flags matching `Mod` on whatever platform jsdom reports. */
const modInit = (): KeyboardEventInit =>
	shortcutDisplay("save").startsWith("⌘")
		? { metaKey: true }
		: { ctrlKey: true };

describe("useEditorHotkeys", () => {
	beforeEach(reset);
	// Cleanup is explicit: vitest isn't configured with globals, so testing
	// library's automatic teardown never runs. Without this each test leaves its
	// harness mounted and the next one registers a second set of bindings — every
	// key then fires once per leftover instance, which reads as a toggle that
	// won't toggle.
	afterEach(() => {
		cleanup();
		vi.clearAllMocks();
		document.body.innerHTML = "";
	});

	it("switches tools on the digit keys", () => {
		render(<Harness />);
		press(String(SHORTCUTS.toolAdd.hotkey));
		expect(useEditorStore.getState().tool).toBe("add");
		press(String(SHORTCUTS.toolSelect.hotkey));
		expect(useEditorStore.getState().tool).toBe("select");
	});

	it("toggles the grid", () => {
		render(<Harness />);
		press(String(SHORTCUTS.toggleGrid.hotkey));
		expect(useEditorStore.getState().showGrid).toBe(false);
	});

	it("refuses the direction tool until the railway is connected", () => {
		render(<Harness />);
		press(String(SHORTCUTS.toolDirection.hotkey));
		expect(useEditorStore.getState().tool).toBe("select");
	});

	it("allows the direction tool once the railway is connected", () => {
		const { rerender } = render(<Harness />);
		useEditorStore.setState({
			trackStatus: {
				total: 4,
				connected: true,
				complete: false,
				dangling: 0,
				unpairedLinked: 0,
				unnamed: 0,
				undirected: 4,
				brokenRoutes: 0,
				firstIssue: null,
			},
		});
		rerender(<Harness />);
		press(String(SHORTCUTS.toolDirection.hotkey));
		expect(useEditorStore.getState().tool).toBe("direction");
	});

	// The overlay has no input to focus, so ignoreInputs can't save us here.
	it("does not let single keys through while the shortcuts overlay is open", () => {
		const { rerender } = render(<Harness />);
		useEditorStore.setState({ showShortcuts: true });
		rerender(<Harness />);

		press(String(SHORTCUTS.toolAdd.hotkey));
		press(String(SHORTCUTS.toggleGrid.hotkey));

		expect(useEditorStore.getState().tool).toBe("select");
		expect(useEditorStore.getState().showGrid).toBe(true);
	});

	it("does not let keys through to the map while Home covers it", () => {
		useWelcomeStore.setState({ open: true });
		render(<Harness />);
		press(String(SHORTCUTS.toolAdd.hotkey));
		press(String(SHORTCUTS.toggleGrid.hotkey));
		press("o", modInit());
		expect(useEditorStore.getState()).toMatchObject({
			tool: "select",
			showGrid: true,
		});
		expect(loadDocument).not.toHaveBeenCalled();
	});

	it("ignores keys typed into an input", () => {
		render(<Harness />);
		const input = document.createElement("input");
		document.body.appendChild(input);
		input.focus();

		input.dispatchEvent(
			new KeyboardEvent("keydown", {
				key: String(SHORTCUTS.toolAdd.hotkey),
				bubbles: true,
				cancelable: true,
			}),
		);

		expect(useEditorStore.getState().tool).toBe("select");
	});

	describe("Delete", () => {
		let controller: PlacementController;

		beforeEach(() => {
			controller = mountPlacementController().controller;
			controller.attach();
			controller.map.createAddConcourse(1, 1);
			useEditorStore.getState().setSelectedElement(concourse);
		});
		afterEach(() => controller.detach());

		it.each(["Delete", "Backspace"])("%s removes the element", (key) => {
			render(<Harness />);
			press(key);
			expect(controller.map.getConcourseAt(1, 1)).toBeNull();
			expect(useEditorStore.getState().selectedElement).toBeNull();
		});

		it.each(["Delete", "Backspace"])("%s removes the area", (key) => {
			useEditorStore
				.getState()
				.setSelectedArea({ left: 0, bottom: 0, right: 2, top: 2 });
			render(<Harness />);
			press(key);
			expect(controller.map.getConcourseAt(1, 1)).toBeNull();
			expect(useEditorStore.getState().selectedArea).toBeNull();
		});

		it.each(["text", "number"])("is left to a %s field", (type) => {
			render(<Harness />);
			const input = document.createElement("input");
			input.type = type;
			document.body.appendChild(input);
			input.focus();
			for (const key of ["Delete", "Backspace"]) {
				input.dispatchEvent(
					new KeyboardEvent("keydown", {
						key,
						bubbles: true,
						cancelable: true,
					}),
				);
			}
			expect(controller.map.getConcourseAt(1, 1)).not.toBeNull();
		});

		it("does nothing outside railway mode", () => {
			useModeStore.setState({ mode: "timetable" });
			render(<Harness />);
			press("Delete");
			press("Backspace");
			expect(controller.map.getConcourseAt(1, 1)).not.toBeNull();
		});
	});

	describe("Cut, copy and paste", () => {
		let controller: PlacementController;
		const held = () => useEditorStore.getState().heldPiece;
		const area = { left: 0, bottom: 0, right: 2, top: 2 };

		beforeEach(() => {
			controller = mountPlacementController().controller;
			controller.attach();
			controller.map.createAddConcourse(1, 1);
			useEditorStore.getState().setSelectedArea(area);
		});
		afterEach(() => {
			controller.detach();
			vi.restoreAllMocks();
		});

		it("picks the area up, and Escape drops it but keeps the area", () => {
			render(<Harness />);
			act(() => void press("x", modInit()));
			expect(held()).toMatchObject({ moving: true, width: 3, height: 3 });
			act(() => void press("Escape"));
			expect(held()).toBeNull();
			expect(useEditorStore.getState().selectedArea).toBe(area);

			act(() => void press("c", modInit()));
			expect(held()?.moving).toBe(false);
			act(() => void press("Escape"));
			act(() => void press("v", modInit()));
			expect(held()?.moving).toBe(false);
		});

		it("leaves Mod+C to the browser while text is selected", () => {
			render(<Harness />);
			const text = document.createElement("p");
			text.textContent = "Lea Valley";
			document.body.appendChild(text);
			window.getSelection()?.selectAllChildren(text);
			let event = press("c", modInit());
			expect(event.defaultPrevented).toBe(false);
			expect(held()).toBeNull();

			window.getSelection()?.removeAllRanges();
			act(() => {
				event = press("c", modInit());
			});
			expect(held()).not.toBeNull();
		});

		it("leaves the area alone on Delete while a piece is held", () => {
			render(<Harness />);
			act(() => void press("x", modInit()));
			act(() => void press("Delete"));
			expect(controller.map.getConcourseAt(1, 1)).not.toBeNull();
			expect(held()).not.toBeNull();
		});

		it("does nothing outside railway mode", () => {
			useModeStore.setState({ mode: "timetable" });
			render(<Harness />);
			for (const key of ["x", "c", "v"]) press(key, modInit());
			expect(held()).toBeNull();
		});
	});

	it("Escape clears the selected area", () => {
		render(<Harness />);
		useEditorStore
			.getState()
			.setSelectedArea({ left: 0, bottom: 0, right: 2, top: 2 });
		press("Escape");
		expect(useEditorStore.getState().selectedArea).toBeNull();
	});

	it("Escape clears the selected element", () => {
		render(<Harness />);
		useEditorStore.setState({ selectedElement: concourse });
		press("Escape");
		expect(useEditorStore.getState().selectedElement).toBeNull();
	});

	it("backs out of the add palette before leaving the tool", () => {
		render(<Harness />);
		useEditorStore.getState().setTool("add");
		useEditorStore.getState().selectKind("straight");

		press("Escape");
		expect(useEditorStore.getState().selectedKind).toBeNull();
		expect(useEditorStore.getState().tool).toBe("add");

		press("Escape");
		expect(useEditorStore.getState().tool).toBe("select");
	});

	it("opens and closes the shortcuts overlay on ?", () => {
		const { rerender } = render(<Harness />);
		press("?", { shiftKey: true });
		expect(useEditorStore.getState().showShortcuts).toBe(true);

		// Closing goes through Radix in the real app; here the point is that the
		// key itself stays live while the overlay is up.
		rerender(<Harness />);
		press("?", { shiftKey: true });
		expect(useEditorStore.getState().showShortcuts).toBe(false);
	});
	it("refuses timetable mode until the railway is complete", () => {
		render(<Harness />);
		press(String(SHORTCUTS.modeTimetable.hotkey));
		expect(useModeStore.getState().mode).toBe("railway");
	});

	it("switches between the modes on their keys", () => {
		const { rerender } = render(<Harness />);
		useEditorStore.setState({ trackStatus: completeRailway });
		rerender(<Harness />);

		press(String(SHORTCUTS.modeTimetable.hotkey));
		expect(useModeStore.getState().mode).toBe("timetable");

		rerender(<Harness />);
		press(String(SHORTCUTS.modeRailway.hotkey));
		expect(useModeStore.getState().mode).toBe("railway");
	});

	// The toolbar is off screen in timetable mode, so its keys must be too —
	// otherwise the map is editable from the keyboard behind the timetable.
	it("leaves the railway tools unreachable in timetable mode", () => {
		const { rerender } = render(<Harness />);
		useEditorStore.setState({
			trackStatus: completeRailway,
			canUndo: true,
		});
		useModeStore.getState().setMode("timetable");
		rerender(<Harness />);

		press(String(SHORTCUTS.toolAdd.hotkey));
		press(String(SHORTCUTS.toolDirection.hotkey));
		expect(useEditorStore.getState().tool).toBe("select");

		// View keys are not edits, and stay live.
		press(String(SHORTCUTS.toggleGrid.hotkey));
		expect(useEditorStore.getState().showGrid).toBe(false);
	});

	it("undoes and redoes the timetable, not the railway, in timetable mode", () => {
		const { rerender } = render(<Harness />);
		useEditorStore.setState({ trackStatus: completeRailway });
		useModeStore.getState().setMode("timetable");
		useTimetableStore.getState().addService(null);
		rerender(<Harness />);

		press("z", modInit());
		expect(useTimetableStore.getState().timetable.services).toHaveLength(0);

		rerender(<Harness />);
		press("z", { ...modInit(), shiftKey: true });
		expect(useTimetableStore.getState().timetable.services).toHaveLength(1);
	});

	it("keeps operate keys and Escape quiet behind the lock dialog, and wakes them when it closes", () => {
		sent.length = 0;
		useModeStore.setState({ mode: "operate" });
		useOperateStore.getState().reset();
		useOperateStore.setState({ cancelArmed: true });
		useOperateStore.getState().openLockPrompt({
			at: { gx: 1, gy: 0 },
			clockWasRunning: false,
		});
		const { rerender } = render(<Harness />);
		press("p");
		press("Escape");
		expect(sent).toEqual([]);
		expect(useOperateStore.getState().cancelArmed).toBe(true);

		act(() => useOperateStore.getState().closeLockPrompt());
		rerender(<Harness />);
		press("p");
		expect(sent).toEqual([{ type: "run" }]);
		press("Escape");
		expect(useOperateStore.getState().cancelArmed).toBe(false);
		useOperateStore.getState().reset();
	});

	it("keeps every operate key and Escape quiet behind a message, and wakes them when it closes", () => {
		sent.length = 0;
		const operate = useOperateStore.getState;
		const start = { gx: 1, gy: 0 };
		useModeStore.setState({ mode: "operate" });
		operate().reset();
		operate().setView(simView({ message: { id: 1, text: "Points failed" } }));
		operate().setRouteStart(start);
		const before = operate();
		const { rerender } = render(<Harness />);
		for (const key of ["p", ",", ".", "a", "s", "u", "x", "l", "k", "?"])
			press(key);
		press("A", { shiftKey: true });
		press("Escape");
		expect(sent).toEqual([]);
		expect(operate()).toEqual(before);
		expect(useEditorStore.getState().showShortcuts).toBe(false);

		act(() => operate().setView(simView()));
		rerender(<Harness />);
		press("p");
		expect(sent).toHaveLength(1);
		press("Escape");
		expect(operate().routeStart).toBeNull();
		operate().reset();
	});

	it("shows and hides the actions due with K, only while operating", () => {
		useOperateStore.getState().reset();
		const { rerender } = render(<Harness />);
		press("k");
		expect(useOperateStore.getState().showActionsDue).toBe(true);
		useModeStore.setState({ mode: "operate" });
		rerender(<Harness />);
		press("k");
		expect(useOperateStore.getState().showActionsDue).toBe(false);
		press("k");
		expect(useOperateStore.getState().showActionsDue).toBe(true);
	});

	it("frames the railway with F", () => {
		const { controller } = mountPlacementController();
		addLine(controller.map, 101, 103);
		const frame = vi.spyOn(controller.viewport, "frame");
		render(<Harness />);
		press("f");
		expect(frame).toHaveBeenCalledWith(
			{ left: 3184, top: -16, right: 3344, bottom: 16 },
			FIT_PADDING,
		);
		placement.current = null;
	});

	it("sets the home view with Shift+H and returns to it with Home", () => {
		const { controller } = mountPlacementController();
		const view = { left: 32, top: -64, right: 96, bottom: 16 };
		vi.spyOn(controller.viewport, "visibleRect").mockReturnValue(view);
		const frame = vi.spyOn(controller.viewport, "frame");
		const trainInfo = useEditorStore.getState().showTrainInfo;
		const { rerender } = render(<Harness />);
		press("H", { shiftKey: true });
		expect(controller.map.getHome()).toEqual({
			left: 1,
			bottom: -0.5,
			right: 3,
			top: 2,
		});
		expect(useEditorStore.getState().showTrainInfo).toBe(trainInfo);

		useModeStore.setState({ mode: "operate" });
		controller.map.setHome(null);
		rerender(<Harness />);
		press("H", { shiftKey: true });
		expect(controller.map.getHome()).toBeNull();

		controller.map.setHome({ left: 1, bottom: -0.5, right: 3, top: 2 });
		press("Home");
		expect(frame).toHaveBeenCalledExactlyOnceWith(view, FIT_PADDING);
		placement.current = null;
	});

	it("suppresses save and load hotkeys in operate mode without letting browser defaults through", () => {
		const { rerender } = render(<Harness />);
		press("s", modInit());
		press("o", modInit());
		expect(saveDocument).toHaveBeenCalledOnce();
		expect(loadDocument).toHaveBeenCalledOnce();

		vi.clearAllMocks();
		useModeStore.setState({ mode: "operate" });
		rerender(<Harness />);

		const saveEvent = press("s", modInit());
		const loadEvent = press("o", modInit());
		expect(saveDocument).not.toHaveBeenCalled();
		expect(loadDocument).not.toHaveBeenCalled();
		expect(saveEvent.defaultPrevented).toBe(true);
		expect(loadEvent.defaultPrevented).toBe(true);
	});
});

const twoServices = (): Timetable => ({
	version: 1,
	startTime: parseSimTime("05:00"),
	services: [
		{
			ref: "1A01",
			actions: [
				{ kind: "pass", time: parseSimTime("06:00"), location: "Ashfield" },
				{ kind: "pass", time: parseSimTime("06:10"), location: "Barton" },
				{ kind: "finishRemainHere" },
			],
		},
		{ ref: "1A02", actions: [{ kind: "finishRemainHere" }] },
	],
});

const problems: TimetableIssue[] = [
	{
		severity: "error",
		code: "no-start",
		message: "Ashfield",
		serviceRef: "1A01",
		actionIndex: 0,
	},
	{
		severity: "error",
		code: "no-start",
		message: "Barton",
		serviceRef: "1A01",
		actionIndex: 1,
	},
];

describe("timetable list keys", () => {
	beforeEach(reset);
	afterEach(() => {
		cleanup();
		vi.clearAllMocks();
		document.body.innerHTML = "";
	});

	const seed = () => {
		useModeStore.setState({ mode: "timetable" });
		useTimetableStore.setState({
			timetable: twoServices(),
			issues: problems,
			selectedServiceRef: "1A01",
			selectedCommentIndex: null,
			selectedActionIndex: 1,
			pendingCellPick: null,
		});
	};

	it("cuts, copies, pastes and moves the selected service", () => {
		const refs = () =>
			useTimetableStore.getState().timetable.services.map((s) => s.ref);
		useModeStore.setState({ mode: "timetable" });
		useTimetableStore.setState({
			timetable: twoServices(),
			selectedServiceRef: "1A02",
			selectedCommentIndex: null,
			selectedActionIndex: 0,
			copiedEntry: null,
		});
		render(<Harness />);
		act(() => void press("c", modInit()));
		act(() => void press("v", modInit()));
		expect(refs()).toEqual(["1A01", "1A02", "1A03"]);
		act(() => void press("x", modInit()));
		expect(refs()).toEqual(["1A01", "1A02"]);
		const alt = { altKey: true, shiftKey: true };
		act(() => void press("ArrowUp", alt));
		expect(refs()).toEqual(["1A02", "1A01"]);
		act(() => void press("ArrowDown", alt));
		expect(refs()).toEqual(["1A01", "1A02"]);
	});

	it("leaves cut and copy to the browser while text is selected", () => {
		useModeStore.setState({ mode: "timetable" });
		useTimetableStore.setState({
			timetable: twoServices(),
			selectedServiceRef: "1A01",
			selectedCommentIndex: null,
			copiedEntry: null,
		});
		render(<Harness />);
		const text = document.createElement("p");
		text.textContent = "Lea Valley";
		document.body.appendChild(text);
		window.getSelection()?.selectAllChildren(text);
		for (const key of ["c", "x"]) {
			expect(press(key, modInit()).defaultPrevented).toBe(false);
		}
		expect(useTimetableStore.getState().copiedEntry).toBeNull();
		expect(useTimetableStore.getState().timetable.services).toHaveLength(2);
		window.getSelection()?.removeAllRanges();
	});

	it("steps through services and wraps", () => {
		seed();
		const { rerender } = render(<Harness />);

		press("]");
		expect(useTimetableStore.getState().selectedServiceRef).toBe("1A02");

		rerender(<Harness />);
		press("]");
		expect(useTimetableStore.getState().selectedServiceRef).toBe("1A01");

		rerender(<Harness />);
		press("[");
		expect(useTimetableStore.getState().selectedServiceRef).toBe("1A02");
	});

	it("follows the order on screen, and does not move a service in a sorted list", () => {
		seed();
		const { timetable } = useTimetableStore.getState();
		const services = [...timetable.services, { ref: "0Z01", actions: [] }];
		useTimetableStore.setState({
			timetable: { ...timetable, services },
			serviceOrder: "reference",
		});
		render(<Harness />);

		act(() => void press("["));
		expect(useTimetableStore.getState().selectedServiceRef).toBe("0Z01");
		act(() => void press("]"));
		expect(useTimetableStore.getState().selectedServiceRef).toBe("1A01");

		const alt = { altKey: true, shiftKey: true };
		act(() => void press("ArrowDown", alt));
		expect(useTimetableStore.getState().timetable.services).toBe(services);
		act(() => useTimetableStore.getState().setServiceOrder("timetable"));
		act(() => void press("ArrowDown", alt));
		expect(useTimetableStore.getState().timetable.services).not.toBe(services);
	});

	it("opens the next problem, wrapping within the service", () => {
		seed();
		useTimetableStore.setState({ selectedActionIndex: 0 });
		const { rerender } = render(<Harness />);

		press("N");
		expect(useTimetableStore.getState().selectedActionIndex).toBe(1);

		rerender(<Harness />);
		press("N");
		expect(useTimetableStore.getState().selectedActionIndex).toBe(0);
	});

	it("moves the selected action and follows it", () => {
		seed();
		const { rerender } = render(<Harness />);
		const order = () =>
			defined(
				useTimetableStore.getState().timetable.services[0],
				"services[0]",
			).actions.map((action) =>
				action.kind === "pass" ? action.location : action.kind,
			);

		press("ArrowDown", { altKey: true, code: "ArrowDown" });
		expect(useTimetableStore.getState().selectedActionIndex).toBe(2);
		expect(order()).toEqual(["Ashfield", "finishRemainHere", "Barton"]);

		rerender(<Harness />);
		press("ArrowUp", { altKey: true, code: "ArrowUp" });
		expect(useTimetableStore.getState().selectedActionIndex).toBe(1);
		expect(order()).toEqual(["Ashfield", "Barton", "finishRemainHere"]);
	});

	it("refuses the move at the end of the list", () => {
		seed();
		useTimetableStore.setState({ selectedActionIndex: 2 });
		render(<Harness />);

		press("ArrowDown", { altKey: true, code: "ArrowDown" });
		expect(useTimetableStore.getState().selectedActionIndex).toBe(2);
	});

	it("does not run while a cell pick is armed, or outside timetable mode", () => {
		seed();
		useTimetableStore.setState({
			pendingCellPick: {
				serviceRef: "1A01",
				actionIndex: 1,
				field: "rear",
			},
		});
		const { rerender } = render(<Harness />);
		press("]");
		expect(useTimetableStore.getState().selectedServiceRef).toBe("1A01");

		useModeStore.setState({ mode: "railway" });
		useTimetableStore.setState({ pendingCellPick: null });
		rerender(<Harness />);
		press("]");
		press("N");
		expect(useTimetableStore.getState().selectedServiceRef).toBe("1A01");
		expect(useTimetableStore.getState().selectedActionIndex).toBe(1);
	});

	it("does not steal a key the user is typing", () => {
		seed();
		render(<Harness />);
		const input = document.createElement("input");
		document.body.appendChild(input);
		input.focus();
		input.dispatchEvent(
			new KeyboardEvent("keydown", {
				key: "]",
				bubbles: true,
				cancelable: true,
			}),
		);
		expect(useTimetableStore.getState().selectedServiceRef).toBe("1A01");
	});
});
