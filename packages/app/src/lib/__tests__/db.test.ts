import "fake-indexeddb/auto";
import {
	createEmptyTimetable,
	createEngine,
	type EngineSnapshot,
	parseSimTime,
	Map as RailMap,
	SERIALIZED_MAP_VERSION,
} from "@rail-op-sim/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	AUTOSAVE_ID,
	deleteSave,
	listSaves,
	readSave,
	renameSave,
	type SaveContents,
	writeSave,
} from "#/lib/db";
import type { SavedDocuments } from "#/lib/savedState";
import { pictureMap, pngImage } from "./pictures.fixture";
import {
	alterRow,
	deleteDatabase,
	openOldBuild,
	openVersion2,
	storedRow,
} from "./saveStore";
import { defined } from "./test-helpers";

const documents = (startTime = "05:00"): SavedDocuments => ({
	map: {
		version: SERIALIZED_MAP_VERSION,
		imageSize: 1,
		tracks: [],
		namedLocations: [],
		concourses: [],
		parapets: [],
		texts: [],
	},
	timetable: createEmptyTimetable(parseSimTime(startTime)),
	saveFormat: "yaml",
});

const snapshot = (): EngineSnapshot =>
	createEngine({
		map: new RailMap(),
		timetable: createEmptyTimetable(),
	}).snapshot();

const write = (id: string, contents: Partial<SaveContents> = {}) =>
	writeSave(id, id, () => ({
		mode: "railway",
		operate: null,
		documents: documents(),
		...contents,
	}));

const at = (time: number) => vi.setSystemTime(time);

beforeEach(async () => {
	await deleteDatabase();
	// Only the date: Dexie and fake-indexeddb run on real timers.
	vi.useFakeTimers({ toFake: ["Date"] });
	at(1000);
	vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe("saves", () => {
	it("round-trips the documents, the mode and the session", async () => {
		const operate = snapshot();
		const documentsAt = await write("a", { mode: "operate", operate });
		expect(await readSave("a")).toEqual({
			savedAt: 1000,
			documentsAt,
			state: { id: "a", ...documents(), mode: "operate", operate },
		});
	});

	it("resolves null for an unknown id", async () => {
		expect(await readSave("nope")).toBeNull();
	});

	it("lists newest first, without the documents or session", async () => {
		for (const [id, time] of [
			["a", 1],
			["c", 3],
			["b", 2],
		] as const) {
			at(time);
			await write(id);
		}
		const saves = await listSaves();
		expect(saves.map((s) => s.id)).toEqual(["c", "b", "a"]);
		expect(saves[0]).not.toHaveProperty("map");
	});

	it("deletes every part of a save and leaves the others", async () => {
		await write("a", { mode: "operate", operate: snapshot() });
		await write("b");
		await deleteSave("a");
		expect(await readSave("a")).toBeNull();
		expect(await storedRow("documents", "a")).toBeUndefined();
		expect(await storedRow("operate", "a")).toBeUndefined();
		expect(await readSave("b")).not.toBeNull();
	});

	it("renames a save and nothing else", async () => {
		await write("a", { mode: "operate", operate: snapshot() });
		const [before, contents] = [(await listSaves())[0], await readSave("a")];
		at(5000);
		await renameSave("a", "Mine");
		expect(await listSaves()).toEqual([{ ...before, name: "Mine" }]);
		expect(await readSave("a")).toEqual(contents);
	});

	it("cannot rename a save that is gone", async () => {
		await expect(renameSave("nope", "Mine")).rejects.toThrow("no longer there");
	});

	it("keeps createdAt when overwriting", async () => {
		await write("a");
		at(5000);
		await write("a");
		expect((await listSaves())[0]).toMatchObject({
			createdAt: 1000,
			updatedAt: 5000,
		});
	});

	it("leaves the stored documents and their stamp alone when given none", async () => {
		const documentsAt = await write("a");
		await alterRow("documents", "a", { untouched: true });
		at(5000);
		const operate = snapshot();
		expect(
			await write("a", { mode: "operate", operate, documents: null }),
		).toBe(documentsAt);
		expect(await storedRow("documents", "a")).toMatchObject({
			untouched: true,
		});
		expect(await readSave("a")).toMatchObject({ savedAt: 5000 });
	});

	it("drops the stored session when there is none any more", async () => {
		await write("a", { mode: "operate", operate: snapshot() });
		await write("a", { documents: null });
		expect(await storedRow("operate", "a")).toBeUndefined();
	});

	it("tells the caller which documents are stored", async () => {
		const seen: (number | null)[] = [];
		const capture = (storedAt: number | null): SaveContents => {
			seen.push(storedAt);
			return { mode: "railway", operate: null, documents: documents() };
		};
		const first = await writeSave("a", "a", capture);
		await writeSave("a", "a", capture);
		expect(seen).toEqual([null, first]);
	});

	it("gives documents replaced within a millisecond a different stamp", async () => {
		expect(await write("a")).not.toBe(await write("a"));
	});

	it("keeps the documents but drops a session that was run on others", async () => {
		await write("a", { mode: "operate", operate: snapshot() });
		await alterRow("operate", "a", { documentsAt: 1 });
		expect(await readSave("a")).toMatchObject({
			state: { ...documents(), mode: "operate", operate: null },
		});
	});

	it("stores nothing when the capture throws", async () => {
		const failed = writeSave("a", "a", () => {
			throw new Error("no railway");
		});
		await expect(failed).rejects.toThrow("no railway");
		expect(await readSave("a")).toBeNull();
	});
});

describe("pictures in saves", () => {
	const [station, bridge] = [
		pngImage("station.png"),
		pngImage("bridge.png", 1),
	];
	const withPictures = (...images: (typeof station)[]) => ({
		documents: { ...documents(), map: pictureMap(...images) },
	});
	const mapOf = async (id: string) => defined(await readSave(id), id).state;

	it("round-trips them, kept apart from the documents", async () => {
		await write("a", withPictures(station, bridge));
		expect(await mapOf("a")).toMatchObject({
			map: pictureMap(station, bridge),
		});
		expect(await storedRow("documents", "a")).toMatchObject({
			map: { pictures: { images: [] } },
		});
	});

	it("gives each named save its own", async () => {
		for (const id of ["a", "b", "c"]) await write(id, withPictures(station));
		await deleteSave("a");
		await write("b", withPictures(bridge));
		expect(await storedRow("pictures", "a")).toBeUndefined();
		expect(await mapOf("b")).toMatchObject({ map: pictureMap(bridge) });
		expect(await mapOf("c")).toMatchObject({ map: pictureMap(station) });
	});

	it("overwrites a save by one without pictures", async () => {
		await write("a", withPictures(station));
		await write("a");
		expect(await storedRow("pictures", "a")).toBeUndefined();
		expect(await mapOf("a")).toMatchObject(documents());
	});

	it("opens the railway without them when their record is gone", async () => {
		await write("a", withPictures(station));
		await alterRow("pictures", "a", { images: undefined });
		expect(await mapOf("a")).toEqual({
			id: "a",
			...documents(),
			mode: "railway",
			operate: null,
		});
	});

	it("writes them again after a save that failed", async () => {
		await write(AUTOSAVE_ID, withPictures(station));
		const failing = vi
			.spyOn(IDBObjectStore.prototype, "put")
			.mockImplementation(() => {
				throw new Error("quota");
			});
		await expect(write(AUTOSAVE_ID, withPictures(bridge))).rejects.toThrow();
		failing.mockRestore();
		expect(await mapOf(AUTOSAVE_ID)).toMatchObject({
			map: pictureMap(station),
		});
		await write(AUTOSAVE_ID, withPictures(bridge));
		expect(await mapOf(AUTOSAVE_ID)).toMatchObject({ map: pictureMap(bridge) });
	});
});

describe("saves from before version 3", () => {
	it("keep everything, and take pictures from then on", async () => {
		const operate = snapshot();
		const old = openVersion2();
		for (const id of [AUTOSAVE_ID, "named"]) {
			await old.table("saves").put({
				id,
				name: id,
				createdAt: 100,
				updatedAt: 500,
				mode: "operate",
				documentsAt: 500,
			});
			await old.table("documents").put({ id, ...documents("07:00") });
			await old
				.table("operate")
				.put({ id, documentsAt: 500, snapshot: operate });
		}
		old.close();

		for (const id of [AUTOSAVE_ID, "named"]) {
			expect(await readSave(id)).toEqual({
				savedAt: 500,
				documentsAt: 500,
				state: { id, ...documents("07:00"), mode: "operate", operate },
			});
		}
		expect(await listSaves()).toHaveLength(2);

		const map = pictureMap(pngImage("station.png"));
		await write(AUTOSAVE_ID, { documents: { ...documents(), map } });
		expect(await readSave(AUTOSAVE_ID)).toMatchObject({ state: { map } });
		expect(await readSave("named")).toMatchObject({
			state: documents("07:00"),
		});
	});
});

describe("saves from before version 2", () => {
	const oldRecord = (state: Record<string, unknown>, updatedAt = 500) => ({
		id: AUTOSAVE_ID,
		name: "Autosave",
		description: "",
		createdAt: 100,
		updatedAt,
		state: { ...documents(), ...state },
	});
	const read = async () => defined(await readSave(AUTOSAVE_ID), "save");
	const oldBuildSaves = async (record: unknown) => {
		const old = openOldBuild();
		await old.table("sessions").put(record);
		old.close();
	};

	it("brings over a session with its documents, dates and mode", async () => {
		const operate = snapshot();
		await oldBuildSaves(oldRecord({ version: 2, mode: "operate", operate }));
		expect(await read()).toMatchObject({
			savedAt: 500,
			state: { ...documents(), mode: "operate", operate },
		});
		expect((await listSaves())[0]).toMatchObject({
			name: "Autosave",
			createdAt: 100,
			updatedAt: 500,
		});
		expect(await storedRow("sessions", AUTOSAVE_ID)).toBeUndefined();
		// The second read comes from the new tables alone.
		expect(await read()).toMatchObject({ state: { operate } });
	});

	it("brings over a version 1 record in railway mode with no session", async () => {
		await oldBuildSaves(oldRecord({ version: 1 }));
		expect(await read()).toMatchObject({
			state: { ...documents(), mode: "railway", operate: null },
		});
	});

	it("keeps the documents when only the old session is unusable", async () => {
		await oldBuildSaves(
			oldRecord({ version: 2, mode: "operate", operate: { state: 1 } }),
		);
		expect(await read()).toMatchObject({
			state: { ...documents(), mode: "operate", operate: null },
		});
	});

	it("takes a newer save made by a tab still running the old build", async () => {
		const old = openOldBuild();
		await old.table("sessions").put(oldRecord({ version: 1 }));
		const documentsAt = (await read()).documentsAt;

		await old
			.table("sessions")
			.put(oldRecord({ version: 1, ...documents("07:00") }, 2000));
		const save = await read();
		old.close();
		expect(save).toMatchObject({ savedAt: 2000, state: documents("07:00") });
		expect(save.documentsAt).not.toBe(documentsAt);
	});

	it("ignores an old record older than what is saved", async () => {
		await write(AUTOSAVE_ID);
		await oldBuildSaves(oldRecord({ version: 1, ...documents("07:00") }));
		expect(await read()).toMatchObject({ savedAt: 1000, state: documents() });
		expect(await storedRow("sessions", AUTOSAVE_ID)).toBeUndefined();
	});

	it("drops an unusable old record without losing what is saved", async () => {
		await write(AUTOSAVE_ID);
		for (const state of [{ version: 99 }, { version: 1, map: null }]) {
			await oldBuildSaves(oldRecord(state, 9000));
			expect(await read()).toMatchObject({ savedAt: 1000 });
			expect(await storedRow("sessions", AUTOSAVE_ID)).toBeUndefined();
		}
	});
});
