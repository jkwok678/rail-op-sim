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
import { alterRow, deleteDatabase, openOldBuild, storedRow } from "./saveStore";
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
