// @vitest-environment jsdom
import "fake-indexeddb/auto";
import {
	createEngine,
	deserializeMap,
	type EngineSnapshot,
	type HomeView,
	Map as RailMap,
	serializeMap,
	type Timetable,
} from "@rail-op-sim/shared";
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SavesDialog } from "#/components/sim/SavesDialog";
import { StatusBar } from "#/components/sim/StatusBar";
import { WelcomeDialog } from "#/components/sim/WelcomeDialog";
import { mountPlacementController } from "#/editor/__tests__/mountController";
import { placement } from "#/editor/placement";
import { resetStores } from "#/editor/tools/__tests__/toolHarness";
import { useOperateSession } from "#/hooks/useOperateSession";
import { emptyTimetable, lineMap } from "#/host/__tests__/fixture";
import { startEngineHost } from "#/host/engine-host";
import { AUTOSAVE_ID, listSaves, readSave } from "#/lib/db";
import { openSave as openSaveRecord } from "#/lib/savesActions";
import { createAutosave } from "#/lib/sessionActions";
import { FIT_PADDING } from "#/lib/viewportActions";
import { useModeStore } from "#/store/mode-store";
import { useOperateStore } from "#/store/operate-store";
import { useReplacePromptStore } from "#/store/replace-prompt-store";
import { useSavesStore } from "#/store/saves-store";
import * as bridge from "#/store/sim-bridge";
import { useTimetableStore } from "#/store/timetable-store";
import { useWelcomeStore } from "#/store/welcome-store";
import { installBrowserStubs } from "#/test/browser-stubs";
import type { EngineToHost, SimTransport } from "#/transport/types";
import { pictureMap, pngImage } from "./pictures.fixture";
import { alterRow, deleteDatabase, storedRow } from "./saveStore";
import { defined } from "./test-helpers";

installBrowserStubs();

const timetable: Timetable = {
	...emptyTimetable,
	services: [
		{
			ref: "1A01",
			description: "",
			train: {
				startSpeedKmh: 0,
				maxSpeedKmh: 120,
				massTonnes: 200,
				brakeForceTonnes: 100,
				powerKw: 2000,
			},
			actions: [
				{
					kind: "startNew",
					time: 7 * 3600,
					rear: { gx: 1, gy: 0 },
					front: { gx: 2, gy: 0 },
				},
				{ kind: "finishRemainHere" },
			],
		},
	],
};
/** Two different elements in one cell: every field is valid, but it cannot be built. */
const overlapping = {
	...lineMap(),
	tracks: lineMap().tracks.map((track) => ({ ...track, x: 0 })),
};
let controller: ReturnType<typeof mountPlacementController>["controller"];
let confirmLeaveOperate: ReturnType<typeof vi.fn<() => boolean>>;

const tracks = () => controller.map.getTotalTrack();
const mode = () => useModeStore.getState().mode;
const sessionTime = () =>
	useOperateStore.getState().snapshot?.state.time ?? null;
const named = async () =>
	(await listSaves()).filter((save) => save.id !== AUTOSAVE_ID);
const saveNamed = async (name: string) =>
	defined(
		(await named()).find((save) => save.name === name),
		name,
	);
const stored = async (name: string) =>
	defined(await readSave((await saveNamed(name)).id), name);

/** Loads the line and its timetable, as if they had just been built. */
function build() {
	controller.loadFromData(lineMap());
	useTimetableStore.setState({ timetable, issues: [] });
}

function sessionAt(seconds: number): EngineSnapshot {
	const map = new RailMap();
	deserializeMap(lineMap(), map);
	const engine = createEngine({ map, timetable });
	engine.handle({ type: "run" });
	engine.advance(seconds);
	return engine.snapshot();
}

const operate = (snapshot: EngineSnapshot) =>
	act(async () => {
		bridge.resumeNextSession(snapshot);
		useModeStore.setState({ mode: "operate" });
	});

/** The real engine host behind the page's own worker connection, on a clock the test moves. */
class EngineWorker extends EventTarget {
	static now = 0;
	static frame: () => void = () => {};
	private receive: (message: unknown) => void = () => {};

	constructor() {
		super();
		const engineEnd: SimTransport<unknown, EngineToHost> = {
			send: (message) =>
				this.dispatchEvent(
					new MessageEvent("message", { data: structuredClone(message) }),
				),
			onMessage: (handler) => {
				this.receive = handler;
				return () => {};
			},
			onError: () => () => {},
			close: () => {},
		};
		startEngineHost(
			engineEnd,
			{
				now: () => EngineWorker.now,
				schedule: (frame) => {
					EngineWorker.frame = frame;
					return () => {
						EngineWorker.frame = () => {};
					};
				},
			},
			() => 0,
		);
	}

	postMessage(message: unknown) {
		this.receive(structuredClone(message));
	}
	terminate() {}
}

function runFor(ms: number) {
	for (const end = EngineWorker.now + ms; EngineWorker.now < end; ) {
		EngineWorker.now += 250;
		EngineWorker.frame();
	}
}

function Session() {
	useOperateSession();
	return null;
}

async function settle(done: () => void) {
	await act(async () => {
		await vi.waitFor(done);
	});
}
const idle = () =>
	settle(() => expect(useSavesStore.getState().busy).toBe(false));

const click = async (name: string | RegExp) => {
	await act(async () => {
		fireEvent.click(screen.getByRole("button", { name }));
	});
};
const type = (label: string | RegExp, value: string) =>
	fireEvent.change(screen.getByLabelText(label), { target: { value } });

async function openDialog() {
	await click("Saves");
	await settle(() => expect(useSavesStore.getState().saves).not.toBeNull());
}

async function saveAs(name: string) {
	type("Save current work as", name);
	await click("Save");
	await idle();
}

async function openSave(name: string) {
	await click(`Open ${name}`);
	await settle(() =>
		expect(
			!useSavesStore.getState().busy || useReplacePromptStore.getState().open,
		).toBe(true),
	);
}

const alertText = () => screen.getByRole("alert").textContent;

beforeEach(async () => {
	await deleteDatabase();
	resetStores();
	controller = mountPlacementController().controller;
	confirmLeaveOperate = vi.fn(() => true);
	useModeStore.setState({ confirmLeaveOperate });
	useWelcomeStore.setState({ open: false, booted: true });
	vi.spyOn(console, "warn").mockImplementation(() => {});
	vi.stubGlobal("Worker", EngineWorker);
});

afterEach(() => {
	cleanup();
	bridge.closeSimSession();
	vi.unstubAllGlobals();
	installBrowserStubs();
	vi.restoreAllMocks();
	placement.current = null;
	useSavesStore.setState(useSavesStore.getInitialState(), true);
	useWelcomeStore.setState(useWelcomeStore.getInitialState(), true);
	useReplacePromptStore.setState(useReplacePromptStore.getInitialState(), true);
	resetStores();
});

describe("saving", () => {
	it.each(["railway", "timetable"] as const)(
		"keeps the documents and the mode in %s",
		async (at) => {
			build();
			useModeStore.setState({ mode: at });
			render(
				<>
					<StatusBar />
					<SavesDialog />
				</>,
			);
			await openDialog();
			expect(screen.getByText("You have no saves yet.")).toBeTruthy();
			await saveAs("  Mine ");
			expect((await stored("Mine")).state).toMatchObject({
				map: controller.serialize(),
				timetable,
				mode: at,
				operate: null,
			});
			expect(screen.getByText("Saved “Mine”.")).toBeTruthy();
			expect(screen.getByRole("listitem").textContent).toMatch(
				at === "railway" ? /Mine.*Railway · saved/ : /Mine.*Timetable · saved/,
			);
		},
	);

	it("keeps a running session as it is now, and leaves it running", async () => {
		build();
		render(
			<>
				<Session />
				<StatusBar />
				<SavesDialog />
			</>,
		);
		await operate(sessionAt(60));
		await act(async () => {
			await bridge.simCommand({ type: "run" });
			runFor(2000);
		});
		const lastSent = defined(sessionTime());
		await openDialog();
		await saveAs("Running");

		const { state } = await stored("Running");
		const now = defined(useOperateStore.getState().view).time;
		expect(now).toBeGreaterThan(lastSent + 1);
		expect(state).toMatchObject({
			mode: "operate",
			operate: { state: { time: now, run: "running" } },
		});
		expect(mode()).toBe("operate");
		act(() => runFor(1000));
		expect(defined(useOperateStore.getState().view)).toMatchObject({
			run: "running",
		});
		expect(defined(useOperateStore.getState().view).time).toBeGreaterThan(now);
	});

	it("keeps the session still on offer to resume on the welcome screen", async () => {
		build();
		const session = sessionAt(60);
		useWelcomeStore.setState({
			open: true,
			resume: { mode: "operate", operate: session, savedAt: 1 },
		});
		render(
			<>
				<WelcomeDialog />
				<SavesDialog />
			</>,
		);
		await click("Saves…");
		await saveAs("From Home");
		expect((await stored("From Home")).state).toMatchObject({
			mode: "operate",
			operate: session,
		});
		fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
		expect(useSavesStore.getState().open).toBe(false);
		expect(useWelcomeStore.getState()).toMatchObject({
			open: true,
			resume: { operate: session },
		});
	});

	it("asks before replacing a save of the same name", async () => {
		build();
		render(
			<>
				<StatusBar />
				<SavesDialog />
			</>,
		);
		await openDialog();
		await saveAs("Mine");
		const first = await saveNamed("Mine");
		useModeStore.setState({ mode: "timetable" });
		await saveAs(" mine ");
		expect(screen.getByRole("group").textContent).toContain(
			"There is already a save called “mine”.",
		);
		expect(await named()).toEqual([first]);

		// Escape answers the question and leaves the dialog open.
		fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
		expect(screen.queryByRole("group")).toBeNull();
		await click("Save");
		await idle();
		type("Save current work as", "mine2");
		expect(screen.queryByRole("group")).toBeNull();

		await saveAs("mine");
		await click("Replace");
		await idle();
		expect(await named()).toMatchObject([
			{ id: first.id, name: "mine", mode: "timetable" },
		]);
	});

	it("refuses a blank name", async () => {
		render(
			<>
				<StatusBar />
				<SavesDialog />
			</>,
		);
		await openDialog();
		await saveAs("   ");
		expect(alertText()).toBe("Enter a name for the save.");
		expect(await named()).toEqual([]);
	});

	it("says when the write fails, and keeps the save it was replacing", async () => {
		build();
		render(
			<>
				<StatusBar />
				<SavesDialog />
			</>,
		);
		await openDialog();
		await saveAs("Mine");
		const before = await stored("Mine");
		vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => {
			throw new DOMException("No space left.", "QuotaExceededError");
		});
		await saveAs("Mine");
		await click("Replace");
		await idle();
		expect(alertText()).toMatch(/^Nothing was saved\. .*No space left/);
		vi.mocked(IDBObjectStore.prototype.put).mockRestore();
		expect(await stored("Mine")).toEqual(before);
	});
});

describe("opening", () => {
	/** Saves a session a minute in as "Run", then clears the editor. */
	async function saveRun(home: HomeView | null = null) {
		build();
		controller.map.setHome(home);
		render(
			<>
				<Session />
				<StatusBar />
				<WelcomeDialog />
				<SavesDialog />
			</>,
		);
		await operate(sessionAt(60));
		await openDialog();
		await saveAs("Run");
	}
	const clearEditor = () =>
		act(async () => {
			useModeStore.getState().setMode("railway", { discardSession: true });
			controller.loadFromData(serializeMap(new RailMap()));
			useTimetableStore.setState({ timetable: emptyTimetable });
		});

	it("brings back the pictures", async () => {
		const map = pictureMap(pngImage("a.png"), pngImage("b.png", 1));
		controller.loadFromData(map);
		render(
			<>
				<StatusBar />
				<SavesDialog />
			</>,
		);
		await openDialog();
		await saveAs("Pictures");
		await clearEditor();
		await openSave("Pictures");
		await idle();
		expect(controller.serialize()).toEqual(map);
	});

	it("brings back the documents, mode and session, and never changes the save", async () => {
		await saveRun();
		const before = [await saveNamed("Run"), await stored("Run")];
		await clearEditor();
		const frame = vi.spyOn(controller.viewport, "frame");
		await openSave("Run");
		await idle();
		await settle(() => expect(frame).toHaveBeenCalled());
		expect(frame).toHaveBeenCalledOnce();
		expect(tracks()).toBe(6);
		expect(useTimetableStore.getState().timetable).toEqual(timetable);
		expect(mode()).toBe("operate");
		expect(defined(useOperateStore.getState().view)).toMatchObject({
			run: "paused",
			time: sessionAt(60).state.time,
		});
		expect(useSavesStore.getState().open).toBe(false);

		// Work carries on, and only the autosave follows it.
		const autosave = createAutosave();
		await autosave.save();
		await act(async () => {
			await bridge.simCommand({ type: "run" });
			runFor(10_000);
		});
		await autosave.save();
		expect(defined(await readSave(AUTOSAVE_ID)).state).toMatchObject({
			mode: "operate",
			operate: { state: { time: sessionTime() } },
		});
		expect(sessionTime()).toBeGreaterThan(6 * 3600 + 65);
		expect([await saveNamed("Run"), await stored("Run")]).toEqual(before);
	});

	it("opens at the railway's home", async () => {
		await saveRun({ left: 1, bottom: 1, right: 5, top: 3 });
		await clearEditor();
		const frame = vi.spyOn(controller.viewport, "frame");
		await openSave("Run");
		await settle(() => expect(frame).toHaveBeenCalledOnce());
		expect(frame).toHaveBeenCalledWith(
			{ left: 32, top: -96, right: 160, bottom: -32 },
			FIT_PADDING,
		);
	});

	it("asks once over a running session, and cancelling changes nothing", async () => {
		await saveRun();
		await act(async () => {
			await bridge.simCommand({ type: "run" });
			runFor(5000);
		});
		await openSave("Run");
		const prompt = screen.getByRole("alertdialog", { name: "Open “Run”?" });
		expect(within(prompt).getByText(/at 06:01:05/)).toBeTruthy();
		const before = useOperateStore.getState().view;
		await click("Cancel");
		await idle();
		expect(mode()).toBe("operate");
		expect(useOperateStore.getState().view).toBe(before);
		expect(useSavesStore.getState().open).toBe(true);

		await openSave("Run");
		await click("Replace and open");
		await idle();
		expect(mode()).toBe("operate");
		expect(defined(useOperateStore.getState().view)).toMatchObject({
			run: "paused",
			time: sessionAt(60).state.time,
		});
		expect(confirmLeaveOperate).not.toHaveBeenCalled();
	});

	it("ends the running session before the save's begins, on React's own schedule", async () => {
		await saveRun();
		await act(async () => {
			await bridge.simCommand({ type: "run" });
			runFor(5000);
		});
		const run = await saveNamed("Run");
		const events: string[] = [];
		const { closeSimSession, openSimSession } = bridge;
		vi.spyOn(bridge, "closeSimSession").mockImplementation(() => {
			events.push("close");
			closeSimSession();
		});
		vi.spyOn(bridge, "openSimSession").mockImplementation((...args) => {
			events.push("open");
			return openSimSession(...args);
		});
		// why: `act` flushes effects by itself, and would hide a switch that React sees as no change.
		vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", false);
		const opened = openSaveRecord(run);
		await vi.waitFor(() =>
			expect(useReplacePromptStore.getState().open).toBe(true),
		);
		useReplacePromptStore.getState().answer(true);
		await opened;
		await vi.waitFor(() =>
			expect(useOperateStore.getState().view).toMatchObject({
				run: "paused",
				time: sessionAt(60).state.time,
			}),
		);
		expect(events).toEqual(["close", "open"]);
	});

	it("closes the welcome screen it was opened from, and forgets the offered session", async () => {
		await saveRun();
		await clearEditor();
		act(() => {
			useSavesStore.getState().close();
			useWelcomeStore.setState({
				open: true,
				resume: { mode: "railway", operate: null, savedAt: 1 },
			});
		});
		await click("Saves…");
		await settle(() => expect(useSavesStore.getState().saves).not.toBeNull());
		await openSave("Run");
		await idle();
		expect(mode()).toBe("operate");
		expect(useWelcomeStore.getState()).toMatchObject({
			open: false,
			resume: null,
		});
	});

	it.each([
		[
			"an unknown map version",
			{ map: { version: 99 } },
			/Unsupported map version: 99/,
		],
		[
			"a missing part",
			{ saveFormat: null },
			/Part of it is missing or damaged/,
		],
		[
			"pieces that do not fit together",
			{ map: overlapping },
			/cannot be opened\. ./,
		],
	])("says so and changes nothing for %s", async (_, damage, message) => {
		await saveRun();
		await alterRow("documents", (await saveNamed("Run")).id, damage);
		const session = useOperateStore.getState().view;
		await openSave("Run");
		await idle();
		expect(alertText()).toMatch(message);
		expect(useReplacePromptStore.getState().open).toBe(false);
		expect([tracks(), mode()]).toEqual([6, "operate"]);
		expect(useOperateStore.getState().view).toBe(session);
	});

	it("warns before opening a save whose session is outdated", async () => {
		await saveRun();
		await clearEditor();
		const { id } = await saveNamed("Run");
		await alterRow("operate", id, { snapshot: { state: 1 } });
		await openSave("Run");
		await idle();
		expect(alertText()).toMatch(/The session in “Run” cannot be resumed/);
		expect([tracks(), mode()]).toEqual([0, "railway"]);

		await openSave("Run");
		await idle();
		expect([tracks(), mode()]).toEqual([6, "operate"]);
		expect(defined(useOperateStore.getState().view).run).toBe("prestart");
	});

	it("does nothing when the dialog is closed while the save is read", async () => {
		await saveRun();
		await act(async () => {
			fireEvent.click(screen.getByRole("button", { name: "Open Run" }));
			useSavesStore.getState().close();
		});
		await idle();
		expect(useReplacePromptStore.getState().open).toBe(false);
		expect(mode()).toBe("operate");
	});

	it("says when another tab has deleted the save", async () => {
		await saveRun();
		const { deleteSave } = await import("#/lib/db");
		await deleteSave((await saveNamed("Run")).id);
		await openSave("Run");
		await idle();
		expect(alertText()).toBe("That save is no longer there.");
	});
});

describe("the list", () => {
	it("shows the newest first, without the autosave", async () => {
		build();
		await createAutosave().save();
		render(
			<>
				<StatusBar />
				<SavesDialog />
			</>,
		);
		await openDialog();
		expect(screen.queryByRole("listitem")).toBeNull();
		await saveAs("First");
		await saveAs("Second");
		expect(
			screen
				.getAllByRole("listitem")
				.map((row) => row.querySelector("p")?.textContent),
		).toEqual(["Second", "First"]);
	});

	it("renames, but not to nothing or to a name in use", async () => {
		build();
		render(
			<>
				<StatusBar />
				<SavesDialog />
			</>,
		);
		await openDialog();
		await saveAs("First");
		await saveAs("Second");
		const before = await saveNamed("Second");
		await click("Rename Second");
		expect(document.activeElement).toBe(
			screen.getByLabelText("New name for Second"),
		);
		for (const [name, problem] of [
			[" FIRST ", "There is already a save called “First”."],
			[" ", "Enter a name for the save."],
		] as const) {
			type("New name for Second", name);
			await click("Rename");
			await idle();
			expect(alertText()).toBe(problem);
		}
		expect(await saveNamed("Second")).toEqual(before);

		type("New name for Second", "second");
		await click("Rename");
		await idle();
		expect(await saveNamed("second")).toEqual({ ...before, name: "second" });
		expect(screen.getByRole("button", { name: "Open second" })).toBeTruthy();

		await click("Rename second");
		await click("Cancel");
		expect(screen.queryByLabelText("New name for second")).toBeNull();
	});

	it("deletes only after a second click", async () => {
		build();
		render(
			<>
				<StatusBar />
				<SavesDialog />
			</>,
		);
		await openDialog();
		await saveAs("Mine");
		const { id } = await saveNamed("Mine");
		await click("Delete Mine");
		await click("Cancel");
		expect(await named()).toHaveLength(1);
		await click("Delete Mine");
		await click("Delete");
		await idle();
		expect(await named()).toEqual([]);
		expect(await storedRow("documents", id)).toBeUndefined();
		expect(screen.getByText("You have no saves yet.")).toBeTruthy();
	});

	it("says it is reading, then why it could not", async () => {
		render(
			<>
				<StatusBar />
				<SavesDialog />
			</>,
		);
		vi.stubGlobal("indexedDB", undefined);
		fireEvent.click(screen.getByRole("button", { name: "Saves" }));
		expect(screen.getByText("Reading your saves…")).toBeTruthy();
		await settle(() =>
			expect(alertText()).toBe(
				"Your saves could not be read. This browser cannot store saves.",
			),
		);
		expect(screen.queryByText("You have no saves yet.")).toBeNull();
		await saveAs("Mine");
		expect(alertText()).toBe("This browser cannot store saves.");
	});

	it("gives focus back to the button that opened it", async () => {
		render(
			<>
				<StatusBar />
				<SavesDialog />
			</>,
		);
		const button = screen.getByRole("button", { name: "Saves" });
		button.focus();
		await openDialog();
		expect(document.activeElement).toBe(
			screen.getByLabelText("Save current work as"),
		);
		fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
		await vi.waitFor(() => expect(document.activeElement).toBe(button));
	});
});
