import {
	createEmptyTimetable,
	SERIALIZED_MAP_VERSION,
	type Timetable,
} from "@rail-op-sim/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { simView } from "#/lib/__tests__/test-helpers";
import { clearTimetable, newRailway } from "#/lib/documentActions";
import { applyLoadedMap } from "#/lib/mapActions";
import { applyLoadedTimetable } from "#/lib/timetableActions";
import {
	type LoadedRailway,
	type LoadedTimetable,
	operateWith,
	readRailwayFile,
	readTimetableFile,
	resumeSession,
	startNewRailway,
	startTimetable,
} from "#/lib/welcomeActions";
import { type TrackStatus, useEditorStore } from "#/store/editor-store";
import { useImportNoticeStore } from "#/store/import-notice-store";
import { useModeStore } from "#/store/mode-store";
import { useOperateStore } from "#/store/operate-store";
import { resumeNextSession } from "#/store/sim-bridge";
import { useTimetableStore } from "#/store/timetable-store";

vi.mock("#/lib/documentActions", () => ({
	newRailway: vi.fn(),
	clearTimetable: vi.fn(),
}));
vi.mock("#/lib/mapActions", () => ({ applyLoadedMap: vi.fn() }));
vi.mock("#/lib/timetableActions", () => ({
	applyLoadedTimetable: vi.fn(() => null),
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

	it("clears any prior import warnings when resuming", () => {
		useImportNoticeStore.getState().show(["old.rly"], ["old warning"]);
		resumeSession({ mode: "railway", operate: null, savedAt: 1 });
		expect(useImportNoticeStore.getState().warnings).toEqual([]);
	});
});

describe("starting work", () => {
	it("a new railway clears the map and lands in railway mode", () => {
		useImportNoticeStore.getState().show(["old.rly"], ["old warning"]);
		useModeStore.setState({ mode: "timetable" });
		expect(startNewRailway()).toEqual({ ok: true });
		expect(newRailway).toHaveBeenCalled();
		expect(mode()).toBe("railway");
		expect(useImportNoticeStore.getState().warnings).toEqual([]);
	});

	it("leaves a running session only if the user confirms", () => {
		useModeStore.setState({
			mode: "operate",
			confirmLeaveOperate: () => false,
		});
		useOperateStore.setState({ view: simView({ run: "running" }) });
		expect(startNewRailway()).toEqual({ ok: false, message: null });
		expect(newRailway).not.toHaveBeenCalled();
		expect(mode()).toBe("operate");
	});

	it("a timetable starts empty on a complete railway", () => {
		expect(startTimetable()).toEqual({ ok: true });
		expect(clearTimetable).toHaveBeenCalled();
		expect(mode()).toBe("timetable");
	});

	it("a timetable is refused on an incomplete railway", () => {
		useEditorStore.setState({ trackStatus: status(false) });
		expect(startTimetable()).toMatchObject({ ok: false });
		expect(clearTimetable).not.toHaveBeenCalled();
	});
});

describe("operateWith", () => {
	it("loads both documents and enters operate", () => {
		expect(operateWith(railway, timetable)).toEqual({ ok: true });
		expect(applyLoadedMap).toHaveBeenCalledWith({
			data: railway.map,
			format: "json",
		});
		expect(applyLoadedTimetable).toHaveBeenCalledWith({
			data: timetable.timetable,
			format: "json",
		});
		expect(mode()).toBe("operate");
	});

	it("shows what a RailOS import left out once the documents are applied", () => {
		operateWith(
			{ ...railway, name: "line.rly", warnings: ["RailOS (1, 0): skipped."] },
			timetable,
		);
		expect(useImportNoticeStore.getState()).toMatchObject({
			fileNames: ["line.rly"],
			warnings: ["RailOS (1, 0): skipped."],
		});
		operateWith(railway, timetable);
		expect(useImportNoticeStore.getState().warnings).toEqual([]);
	});

	it("keeps the documents and says why when operate is refused", () => {
		vi.mocked(applyLoadedTimetable).mockReturnValueOnce("It has errors");
		useEditorStore.setState({ trackStatus: status(false) });
		expect(operateWith(railway, timetable)).toEqual({
			ok: false,
			message: "It has errors",
		});
		expect(applyLoadedMap).toHaveBeenCalled();
		expect(mode()).toBe("railway");
	});
});

describe("reading uploaded files", () => {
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
