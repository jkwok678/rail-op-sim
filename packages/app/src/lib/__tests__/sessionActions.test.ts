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
import { placement } from "#/editor/placement";
import { AUTOSAVE_ID, deleteSave, readSave } from "#/lib/db";
import {
	type Autosave,
	applySession,
	capturePlace,
	createAutosave,
} from "#/lib/sessionActions";
import { useEditorStore } from "#/store/editor-store";
import { useModeStore } from "#/store/mode-store";
import { useOperateStore } from "#/store/operate-store";
import { useTimetableStore } from "#/store/timetable-store";
import { pictureMap, pngImage } from "./pictures.fixture";
import { alterRow, storedRow } from "./saveStore";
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
let autosave: Autosave;

const state = (overrides: Record<string, unknown> = {}) => ({
	map,
	timetable: createEmptyTimetable(parseSimTime("04:30")),
	saveFormat: "yaml",
	mode: "railway",
	operate: null,
	...overrides,
});

const snapshot = () =>
	createEngine({
		map: new RailMap(),
		timetable: createEmptyTimetable(),
	}).snapshot();

const enterOperate = (snap = snapshot()) => {
	useModeStore.setState({ mode: "operate" });
	useOperateStore.setState({ status: "ready", snapshot: snap });
	return snap;
};

const startAt = (time: string) =>
	useTimetableStore.setState({
		timetable: createEmptyTimetable(parseSimTime(time)),
	});

describe("sessionActions", () => {
	beforeEach(() => {
		loadFromData = mountPlacementController().loadFromData;
		autosave = createAutosave();
		vi.spyOn(console, "warn").mockImplementation(() => {});
	});

	afterEach(async () => {
		vi.restoreAllMocks();
		loadFromData.mockReset();
		placement.current = null;
		await deleteSave(AUTOSAVE_ID);
		useTimetableStore.setState({ timetable: createEmptyTimetable() });
		useEditorStore.setState({ saveFormat: "json" });
		useModeStore.setState({ mode: "railway" });
		useOperateStore.getState().reset();
	});

	it("round-trips a session through the autosave slot", async () => {
		useTimetableStore.setState({
			timetable: createEmptyTimetable(parseSimTime("05:00")),
		});
		useEditorStore.setState({ saveFormat: "yaml" });
		const saved = defined(placement.current, "controller").serialize();
		await autosave.save();

		useTimetableStore.setState({ timetable: createEmptyTimetable() });
		useEditorStore.setState({ saveFormat: "json" });

		expect(await autosave.restore()).toMatchObject({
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

	it("rejects a session in an unknown mode, or none at all", () => {
		expect(applySession(state({ mode: "replay" }))).toBeNull();
		expect(applySession(null)).toBeNull();
	});

	it("deletes a corrupt autosave record on restore", async () => {
		await autosave.save();
		await alterRow("documents", AUTOSAVE_ID, { map: null });
		expect(await autosave.restore()).toBeNull();
		expect(await readSave(AUTOSAVE_ID)).toBeNull();
	});

	it("reports whether the autosave was written", async () => {
		expect(await autosave.save()).toBe(true);
		placement.current = null;
		expect(await autosave.save()).toBe(false);
	});

	it("keeps the autosave but skips it when the session already changed", async () => {
		await autosave.save();
		expect(await autosave.restore(() => false)).toBeNull();
		expect(loadFromData).not.toHaveBeenCalled();
		expect(await readSave(AUTOSAVE_ID)).not.toBeNull();
	});

	it("restores nothing when there is no autosave", async () => {
		expect(await autosave.restore()).toBeNull();
		expect(loadFromData).not.toHaveBeenCalled();
	});

	it("leaves the autosave alone when it could not be read", async () => {
		await autosave.save();
		const failing = vi
			.spyOn(IDBObjectStore.prototype, "get")
			.mockImplementation(() => {
				throw new Error("storage is busy");
			});
		expect(await autosave.restore()).toBeNull();
		failing.mockRestore();
		expect(await readSave(AUTOSAVE_ID)).not.toBeNull();
	});

	describe("resume", () => {
		it("saves the mode and the operate session with the documents", async () => {
			const operate = enterOperate();
			await autosave.save();
			expect(await createAutosave().restore()).toMatchObject({
				mode: "operate",
				operate,
			});
		});

		it("captures no session outside operate mode or after it failed", () => {
			enterOperate();
			useModeStore.setState({ mode: "railway" });
			expect(capturePlace()).toEqual({ mode: "railway", operate: null });
			useModeStore.setState({ mode: "operate" });
			useOperateStore.setState({ status: "error" });
			expect(capturePlace()).toEqual({ mode: "operate", operate: null });
		});

		it("hands back the saved mode and session without entering them", () => {
			const operate = snapshot();
			const restored = applySession(state({ mode: "operate", operate }), 42);
			expect(restored).toEqual({ mode: "operate", operate, savedAt: 42 });
			expect(useModeStore.getState().mode).toBe("railway");
		});

		it("keeps the documents when only the session is unusable", () => {
			const restored = applySession(
				state({ mode: "operate", operate: { state: 1 } }),
			);
			expect(restored).toMatchObject({ mode: "operate", operate: null });
			expect(loadFromData).toHaveBeenCalled();
		});
	});

	describe("saving only what changed", () => {
		const serialized = () =>
			vi.spyOn(defined(placement.current, "controller"), "serialize");
		const storedStart = async () =>
			defined(await readSave(AUTOSAVE_ID), "save").state;

		it("writes a running session without touching the documents", async () => {
			await autosave.save();
			await alterRow("documents", AUTOSAVE_ID, { untouched: true });
			const serialize = serialized();
			enterOperate();
			await autosave.save();
			const latest = enterOperate({ ...snapshot(), log: [] });
			await autosave.save();
			expect(serialize).not.toHaveBeenCalled();
			expect(await storedRow("documents", AUTOSAVE_ID)).toMatchObject({
				untouched: true,
			});
			expect(await storedRow("operate", AUTOSAVE_ID)).toMatchObject({
				snapshot: latest,
			});
		});

		it("does not rewrite documents it has just restored", async () => {
			await autosave.save();
			const reloaded = createAutosave();
			await reloaded.restore();
			const serialize = serialized();
			enterOperate();
			await reloaded.save();
			expect(serialize).not.toHaveBeenCalled();
		});

		it.each([
			[
				"railway",
				() =>
					useEditorStore.getState().setHistoryState({
						canUndo: true,
						canRedo: false,
						undoLabel: "Add track",
						redoLabel: null,
					}),
			],
			["timetable", () => startAt("06:00")],
			["file format", () => useEditorStore.getState().setSaveFormat("yaml")],
		])("writes the documents again after a %s change", async (_, change) => {
			await autosave.save();
			const serialize = serialized();
			change();
			await autosave.save();
			expect(serialize).toHaveBeenCalledTimes(1);
			await autosave.save();
			expect(serialize).toHaveBeenCalledTimes(1);
		});

		describe("pictures", () => {
			const [station, bridge] = [
				pngImage("station.png"),
				pngImage("bridge.png", 1),
			];
			const railway = () => defined(placement.current, "controller").map;
			const edited = () =>
				useEditorStore.getState().setHistoryState({
					canUndo: true,
					canRedo: false,
					undoLabel: "Edit",
					redoLabel: null,
				});
			const markPictures = () =>
				alterRow("pictures", AUTOSAVE_ID, { untouched: true });
			const pictures = () => storedRow("pictures", AUTOSAVE_ID);

			beforeEach(async () => {
				defined(placement.current, "controller").loadFromData(
					pictureMap(station, bridge),
				);
				await autosave.save();
				await markPictures();
			});

			it("are not written again by an edit, even one that moves them", async () => {
				defined(railway().getPictures()[0]).moveTo(7, 7);
				railway().createAddNamedLocation(1, 1);
				edited();
				await autosave.save();
				expect(await pictures()).toMatchObject({ untouched: true });
				expect(await storedStart()).toMatchObject({
					map: {
						namedLocations: [{ x: 1, y: 1 }],
						pictures: {
							images: [station, bridge],
							places: [{ image: 0, x: 7, y: 7 }, { image: 1 }],
						},
					},
				});
			});

			it("are not written again by an edit after a reload", async () => {
				const reloaded = createAutosave();
				await reloaded.restore();
				edited();
				await reloaded.save();
				expect(await pictures()).toMatchObject({ untouched: true });
			});

			it("are written when one is added or its last use goes", async () => {
				railway().addPicture(pngImage("new.png", 2), 0, 0);
				edited();
				await autosave.save();
				expect(await pictures()).toMatchObject({ images: { length: 3 } });
				expect(await pictures()).not.toHaveProperty("untouched");

				// Leaves the image that was second in the first place.
				railway().deletePicture(defined(railway().getPictures()[0]));
				edited();
				await autosave.save();
				expect(await storedStart()).toMatchObject({
					map: railwayWithout(station),
				});
			});

			it("leave the autosave with the last of them", async () => {
				for (const picture of [...railway().getPictures()]) {
					railway().deletePicture(picture);
				}
				edited();
				await autosave.save();
				expect(await pictures()).toBeUndefined();
			});

			it("are written again after another tab has saved its own", async () => {
				const mine = defined(placement.current, "controller").serialize();
				defined(placement.current).loadFromData(pictureMap(bridge));
				edited();
				// The other tab knows nothing of what this one remembers.
				vi.resetModules();
				const other = await import("#/lib/db");
				await other.writeSave(AUTOSAVE_ID, "Autosave", () => ({
					mode: "railway",
					operate: null,
					documents: {
						map: pictureMap(bridge),
						timetable: createEmptyTimetable(),
						saveFormat: "json",
					},
				}));
				defined(placement.current).loadFromData(mine);
				await autosave.save();
				expect(await storedStart()).toMatchObject({ map: mine });
			});

			const railwayWithout = (gone: typeof station) => {
				const { pictures: kept } = defined(
					placement.current,
					"controller",
				).serialize();
				expect(kept?.images).not.toContainEqual(gone);
				return { pictures: kept };
			};
		});

		it("tries the documents again after a save that failed", async () => {
			await autosave.save();
			startAt("06:00");
			const failing = vi
				.spyOn(IDBObjectStore.prototype, "put")
				.mockImplementation(() => {
					throw new Error("quota");
				});
			await expect(autosave.save()).rejects.toThrow();
			failing.mockRestore();
			await autosave.save();
			expect(await storedStart()).toMatchObject({
				timetable: { startTime: parseSimTime("06:00") },
			});
		});

		it("deletes the session on leaving operate mode", async () => {
			enterOperate();
			await autosave.save();
			useModeStore.setState({ mode: "railway" });
			await autosave.save();
			expect(await storedRow("operate", AUTOSAVE_ID)).toBeUndefined();
			expect(await storedStart()).toMatchObject({ operate: null });
		});

		it("writes everything again after another tab has saved its own", async () => {
			startAt("05:00");
			const { timetable } = useTimetableStore.getState();
			const operate = enterOperate();
			await autosave.save();

			const otherTab = createAutosave();
			useModeStore.setState({ mode: "timetable" });
			startAt("09:00");
			await otherTab.save();
			expect(await storedStart()).toMatchObject({
				timetable: { startTime: parseSimTime("09:00") },
				operate: null,
			});

			// This tab's own documents have not changed since it last saved them.
			useTimetableStore.setState({ timetable });
			enterOperate(operate);
			await autosave.save();
			expect(await storedStart()).toMatchObject({
				timetable: { startTime: parseSimTime("05:00") },
				operate,
			});
		});

		it("settles overlapping saves on the latest work", async () => {
			startAt("05:00");
			const first = autosave.save();
			startAt("06:00");
			await Promise.all([first, autosave.save()]);
			expect(await storedStart()).toMatchObject({
				timetable: { startTime: parseSimTime("06:00") },
			});
		});
	});
});
