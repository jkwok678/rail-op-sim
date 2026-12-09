// @vitest-environment jsdom
import "fake-indexeddb/auto";
import {
	createEmptyTimetable,
	createEngine,
	parseSimTime,
	Map as RailMap,
	SERIALIZED_MAP_VERSION,
	type SerializedMap,
} from "@rail-op-sim/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountPlacementController } from "#/editor/__tests__/mountController";
import { PlacementController } from "#/editor/PlacementController";
import {
	AUTOSAVE_SESSION_ID,
	deleteSession,
	loadSession,
	SESSION_STATE_VERSION,
	type SessionState,
	saveSession,
} from "#/lib/db";
import {
	applySession,
	autosaveNow,
	captureSession,
	restoreAutosave,
} from "#/lib/sessionActions";
import { useEditorStore } from "#/store/editor-store";
import { useModeStore } from "#/store/mode-store";
import { useOperateStore } from "#/store/operate-store";
import { useTimetableStore } from "#/store/timetable-store";
import { defined } from "./test-helpers";

const map: SerializedMap = {
	version: SERIALIZED_MAP_VERSION,
	imageSize: 16,
	tracks: [],
	namedLocations: [],
	concourses: [],
	parapets: [],
	texts: [],
};

let loadFromData: ReturnType<typeof mountPlacementController>["loadFromData"];

const state = (overrides: Record<string, unknown> = {}) => ({
	version: 1,
	map,
	timetable: createEmptyTimetable(parseSimTime("04:30")),
	saveFormat: "yaml",
	...overrides,
});

async function saveCorruptAutosave(stored: unknown): Promise<void> {
	const valid: SessionState = {
		version: SESSION_STATE_VERSION,
		map,
		timetable: createEmptyTimetable(parseSimTime("04:30")),
		saveFormat: "yaml",
		mode: "railway",
		operate: null,
	};
	await saveSession({
		id: AUTOSAVE_SESSION_ID,
		name: "Autosave",
		description: "",
		createdAt: 1,
		updatedAt: 1,
		state: valid,
	});
	await new Promise<void>((resolve, reject) => {
		const open = indexedDB.open("rail-op-sim");
		open.onerror = () =>
			reject(open.error ?? new Error("indexedDB open failed"));
		open.onsuccess = () => {
			const db = open.result;
			const tx = db.transaction("sessions", "readwrite");
			tx.objectStore("sessions").put({
				id: AUTOSAVE_SESSION_ID,
				name: "Autosave",
				description: "",
				createdAt: 1,
				updatedAt: 1,
				state: stored,
			});
			tx.oncomplete = () => {
				db.close();
				resolve();
			};
			tx.onerror = () => reject(tx.error ?? new Error("indexedDB put failed"));
		};
	});
}

describe("sessionActions", () => {
	beforeEach(() => {
		loadFromData = mountPlacementController().loadFromData;
		vi.spyOn(console, "warn").mockImplementation(() => {});
	});

	afterEach(async () => {
		vi.restoreAllMocks();
		loadFromData.mockReset();
		PlacementController.instance = null;
		await deleteSession(AUTOSAVE_SESSION_ID);
		useTimetableStore.setState({ timetable: createEmptyTimetable() });
		useEditorStore.setState({ saveFormat: "json" });
		useModeStore.setState({ mode: "railway" });
		useOperateStore.getState().reset();
	});

	it("captures nothing without a controller", () => {
		PlacementController.instance = null;
		expect(captureSession()).toBeNull();
	});

	it("round-trips a session through the autosave slot", async () => {
		useTimetableStore.setState({
			timetable: createEmptyTimetable(parseSimTime("05:00")),
		});
		useEditorStore.setState({ saveFormat: "yaml" });
		const saved = defined(
			PlacementController.instance,
			"controller",
		).serialize();
		await autosaveNow();

		useTimetableStore.setState({ timetable: createEmptyTimetable() });
		useEditorStore.setState({ saveFormat: "json" });

		expect(await restoreAutosave()).toMatchObject({
			mode: "railway",
			operate: null,
		});
		expect(loadFromData).toHaveBeenCalledWith(saved);
		expect(useTimetableStore.getState().timetable.startTime).toBe(
			parseSimTime("05:00"),
		);
		expect(useEditorStore.getState().saveFormat).toBe("yaml");
	});

	it("applies nothing when the timetable is invalid", () => {
		expect(applySession(state({ timetable: { version: 99 } }))).toBeNull();
		expect(loadFromData).not.toHaveBeenCalled();
		expect(useEditorStore.getState().saveFormat).toBe("json");
	});

	it("applies nothing when the map is invalid", () => {
		const before = useTimetableStore.getState().timetable;
		expect(applySession(state({ map: { version: 99 } }))).toBeNull();
		expect(loadFromData).not.toHaveBeenCalled();
		expect(useTimetableStore.getState().timetable).toBe(before);
	});

	it("rejects an unknown session version", () => {
		expect(applySession(state({ version: 99 }))).toBeNull();
		expect(applySession(null)).toBeNull();
	});

	it("deletes a corrupt autosave record on restore", async () => {
		await saveCorruptAutosave(state({ map: null }));
		expect(await restoreAutosave()).toBeNull();
		expect(await loadSession(AUTOSAVE_SESSION_ID)).toBeNull();
	});

	it("reports whether the autosave was written", async () => {
		expect(await autosaveNow()).toBe(true);
		PlacementController.instance = null;
		expect(await autosaveNow()).toBe(false);
	});

	it("keeps the autosave but skips it when the session already changed", async () => {
		await autosaveNow();
		expect(await restoreAutosave(() => false)).toBeNull();
		expect(loadFromData).not.toHaveBeenCalled();
		expect(await loadSession(AUTOSAVE_SESSION_ID)).not.toBeNull();
	});

	it("restores nothing when there is no autosave", async () => {
		expect(await restoreAutosave()).toBeNull();
		expect(loadFromData).not.toHaveBeenCalled();
	});

	describe("resume", () => {
		const snapshot = () =>
			createEngine({
				map: new RailMap(),
				timetable: createEmptyTimetable(),
			}).snapshot();

		it("saves the mode and the operate session with the documents", () => {
			const snap = snapshot();
			useModeStore.setState({ mode: "operate" });
			useOperateStore.setState({ status: "ready", snapshot: snap });
			expect(captureSession()).toMatchObject({
				mode: "operate",
				operate: snap,
			});
		});

		it("saves no session outside operate mode or after it failed", () => {
			useOperateStore.setState({ status: "ready", snapshot: snapshot() });
			expect(captureSession()?.operate).toBeNull();
			useModeStore.setState({ mode: "operate" });
			useOperateStore.setState({ status: "error" });
			expect(captureSession()?.operate).toBeNull();
		});

		it("hands back the saved mode and session without entering them", () => {
			const snap = snapshot();
			const restored = applySession(
				state({ version: 2, mode: "operate", operate: snap }),
				42,
			);
			expect(restored).toEqual({ mode: "operate", operate: snap, savedAt: 42 });
			expect(useModeStore.getState().mode).toBe("railway");
		});

		it("keeps the documents when only the session is unusable", () => {
			const restored = applySession(
				state({ version: 2, mode: "operate", operate: { state: 1 } }),
			);
			expect(restored).toMatchObject({ mode: "operate", operate: null });
			expect(loadFromData).toHaveBeenCalled();
		});

		it("reads a version 1 autosave as railway mode with no session", () => {
			expect(applySession(state())).toMatchObject({
				mode: "railway",
				operate: null,
			});
		});
	});
});
