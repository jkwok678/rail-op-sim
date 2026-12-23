import {
	createEmptyTimetable,
	SERIALIZED_MAP_VERSION,
	type Timetable,
} from "@rail-op-sim/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearTimetable, newRailway } from "#/lib/documentActions";
import { frameRailway, showHome } from "#/lib/frameRailway";
import { replaceWork } from "#/lib/replaceWork";
import {
	type LoadedRailway,
	type LoadedTimetable,
	operateWith,
	readRailwayFile,
	readTimetableFile,
	resumeSession,
	startNewRailway,
	startTimetable,
	startTimetableOn,
} from "#/lib/welcomeActions";
import { type TrackStatus, useEditorStore } from "#/store/editor-store";
import { useImportNoticeStore } from "#/store/import-notice-store";
import { useModeStore } from "#/store/mode-store";
import { useOperateStore } from "#/store/operate-store";
import { resumeNextSession } from "#/store/sim-bridge";
import { useTimetableStore } from "#/store/timetable-store";

vi.mock("#/lib/documentActions", () => ({
	newRailway: vi.fn(async () => ({ replaced: true, problem: null })),
	clearTimetable: vi.fn(async () => ({ replaced: true, problem: null })),
}));
vi.mock("#/lib/frameRailway", () => ({
	frameRailway: vi.fn(),
	showHome: vi.fn(),
}));
vi.mock("#/lib/replaceWork", () => ({
	replaceWork: vi.fn(async () => ({ replaced: true, problem: null })),
}));
vi.mock("#/store/sim-bridge", () => ({ resumeNextSession: vi.fn() }));

const status = (complete: boolean): TrackStatus => ({
	total: 4,
	connected: true,
	complete,
	dangling: 0,
	unpairedLinked: 0,
	unnamed: 0,
	undirected: complete ? 0 : 1,
	brokenRoutes: 0,
	firstIssue: null,
});

const timetableWithService: Timetable = {
	version: 1,
	startTime: 0,
	services: [
		{
			ref: "1A01",
			train: {
				startSpeedKmh: 0,
				maxSpeedKmh: 120,
				massTonnes: 200,
				brakeForceTonnes: 100,
				powerKw: 2000,
			},
			actions: [],
		},
	],
};

const railway: LoadedRailway = {
	name: "test.railway",
	map: {
		version: SERIALIZED_MAP_VERSION,
		imageSize: 16,
		tracks: [],
		namedLocations: [],
		concourses: [],
		parapets: [],
		texts: [],
	},
	format: "json",
	warnings: [],
};
const timetable: LoadedTimetable = {
	name: "test.timetable",
	timetable: createEmptyTimetable(),
	format: "json",
	warnings: [],
};

const mode = () => useModeStore.getState().mode;

beforeEach(() => {
	vi.clearAllMocks();
	useModeStore.setState({
		mode: "railway",
		blockedNotice: null,
		confirmLeaveOperate: () => true,
	});
	useEditorStore.setState({ trackStatus: status(true) });
	useTimetableStore.setState({
		timetable: timetableWithService,
		issues: [],
	});
	useOperateStore.getState().reset();
});

describe("resumeSession", () => {
	it("hands the snapshot over before entering operate", () => {
		const operate = null;
		resumeSession({ mode: "operate", operate, savedAt: 1 });
		expect(resumeNextSession).toHaveBeenCalledWith(operate);
		expect(mode()).toBe("operate");
	});

	it("withdraws the snapshot when operate is refused", () => {
		useEditorStore.setState({ trackStatus: status(false) });
		resumeSession({ mode: "operate", operate: null, savedAt: 1 });
		expect(resumeNextSession).toHaveBeenLastCalledWith(null);
		expect(mode()).toBe("railway");
	});

	it("opens on the whole railway, not at its home", () => {
		resumeSession({ mode: "railway", operate: null, savedAt: 1 });
		expect(frameRailway).toHaveBeenCalledOnce();
		expect(showHome).not.toHaveBeenCalled();
	});

	it("clears any prior import warnings when resuming", () => {
		useImportNoticeStore.getState().show(["old.rly"], ["old warning"]);
		resumeSession({ mode: "railway", operate: null, savedAt: 1 });
		expect(useImportNoticeStore.getState().warnings).toEqual([]);
	});
});

describe("starting work", () => {
	it("a new railway clears the map and lands in railway mode", async () => {
		useModeStore.setState({ mode: "timetable" });
		expect(await startNewRailway()).toEqual({ ok: true });
		expect(newRailway).toHaveBeenCalled();
		expect(mode()).toBe("railway");
	});

	it("stays where it was when the user keeps their work", async () => {
		vi.mocked(newRailway).mockResolvedValueOnce({ replaced: false });
		vi.mocked(clearTimetable).mockResolvedValueOnce({ replaced: false });
		useModeStore.setState({ mode: "operate" });
		const cancelled = { ok: false, message: null };
		expect(await startNewRailway()).toEqual(cancelled);
		expect(await startTimetable()).toEqual(cancelled);
		expect(mode()).toBe("operate");
	});

	it("a timetable starts empty on a complete railway", async () => {
		expect(await startTimetable()).toEqual({ ok: true });
		expect(clearTimetable).toHaveBeenCalled();
		expect(mode()).toBe("timetable");
	});

	it("a timetable is refused on an incomplete railway", async () => {
		useEditorStore.setState({ trackStatus: status(false) });
		expect(await startTimetable()).toMatchObject({ ok: false });
		expect(clearTimetable).not.toHaveBeenCalled();
	});
});

describe("startTimetableOn", () => {
	it("opens the railway with an empty timetable", async () => {
		expect(await startTimetableOn(railway)).toEqual({ ok: true });
		expect(replaceWork).toHaveBeenCalledWith(
			expect.objectContaining({
				railway: { data: railway.map, format: "json" },
				timetable: { data: createEmptyTimetable(), format: "json" },
			}),
			"welcome",
		);
		expect(showHome).toHaveBeenCalledOnce();
		expect(mode()).toBe("timetable");
	});

	it("says why when the opened railway is incomplete", async () => {
		useEditorStore.setState({ trackStatus: status(false) });
		expect(await startTimetableOn(railway)).toEqual({
			ok: false,
			message: expect.stringMatching(/Finish the railway first/),
		});
		expect(mode()).toBe("railway");
	});
});

describe("operateWith", () => {
	it("loads both documents and enters operate", async () => {
		expect(await operateWith(railway, timetable)).toEqual({ ok: true });
		expect(showHome).toHaveBeenCalledOnce();
		expect(replaceWork).toHaveBeenCalledWith(
			expect.objectContaining({
				railway: { data: railway.map, format: "json" },
				timetable: { data: timetable.timetable, format: "json" },
			}),
			"welcome",
		);
		expect(mode()).toBe("operate");
	});

	it("shows what a RailOS import left out once the documents are applied", async () => {
		await operateWith(
			{ ...railway, name: "line.rly", warnings: ["RailOS (1, 0): skipped."] },
			timetable,
		);
		expect(useImportNoticeStore.getState()).toMatchObject({
			fileNames: ["line.rly"],
			warnings: ["RailOS (1, 0): skipped."],
		});
		await operateWith(railway, timetable);
		expect(useImportNoticeStore.getState().warnings).toEqual([]);
	});

	it("keeps the documents and says why when operate is refused", async () => {
		vi.mocked(replaceWork).mockResolvedValueOnce({
			replaced: true,
			problem: "It has errors",
		});
		useEditorStore.setState({ trackStatus: status(false) });
		expect(await operateWith(railway, timetable)).toEqual({
			ok: false,
			message: "It has errors",
		});
		expect(mode()).toBe("railway");
	});
});

describe("reading uploaded files", () => {
	it("reads a RailOS railway with its images, whichever was picked first", async () => {
		const rly = [
			...["v2.0", "0", "0", "1", "**Active elements**1"],
			...["0", "1", "0", "0", "100", "100", "100", "100", "", "", ""],
			...["0", "**Inactive elements**", "0", "0"],
			...["1", "logo.bmp", "0", "0"],
		].join("\n");
		const read = await readRailwayFile(
			new File(["BM and the rest"], "logo.bmp"),
			new File([rly], "line.rly"),
		);
		expect(read).toMatchObject({ name: "line.rly", warnings: [] });
		expect(read.map.pictures?.places).toHaveLength(1);
	});

	it("reads a saved railway and timetable in their own encoding", async () => {
		const map = new File([JSON.stringify(railway.map)], "line.json");
		expect(await readRailwayFile(map)).toEqual({
			...railway,
			name: "line.json",
		});
		const tt = new File(
			["version: 1\nstartTime: 0\nservices: []\n"],
			"line.yaml",
		);
		expect(await readTimetableFile(tt)).toMatchObject({
			format: "yaml",
			timetable: { services: [] },
		});
	});

	it("names the file that is not a railway", async () => {
		const bad = new File(["{}"], "bad.json");
		await expect(readRailwayFile(bad)).rejects.toThrow(/^bad\.json: /);
	});
});
