import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
	convertRailosRailway,
	convertRailosTimetable,
	describeCell,
	timetableSpreadsheet,
	timetableTextList,
} from "@rail-op-sim/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { downloadBlob } from "#/lib/documentFile";
import {
	exportTimetableAnalysis,
	exportTimetableSpreadsheet,
	exportTimetableTextList,
} from "#/lib/timetableExport";
import { useTimetableStore } from "#/store/timetable-store";

vi.mock("#/lib/documentFile", () => ({ downloadBlob: vi.fn() }));

const read = (name: string) =>
	readFileSync(
		fileURLToPath(new URL(`../../../../../test-data/${name}`, import.meta.url)),
		"latin1",
	);

describe("the Lea Valley exports", () => {
	const { timetable } = convertRailosTimetable(
		read("Lea Valley Lines 2022.ttb"),
		{ title: "Lea Valley" },
	);
	const { map } = convertRailosRailway(read("Lea Valley.rly"));
	const lines = timetableTextList(timetable, (cell) => describeCell(map, cell))
		.split("\n")
		.slice(2, -1);

	it("has a line for every event of every run, in time order", () => {
		let expected = 0;
		for (const { actions, repeat } of timetable.services) {
			const linesPerRun = actions.reduce((sum, action) => {
				const staysAWhile =
					action.kind === "stop" &&
					action.arrive !== undefined &&
					action.depart !== undefined &&
					action.arrive !== action.depart;
				return sum + (staysAWhile ? 2 : 1);
			}, 0);
			expected += linesPerRun * (1 + (repeat?.count ?? 0));
		}
		expect(lines).toHaveLength(expected);
		const times = lines.map((line) => line.slice(0, 5));
		expect(times).toEqual([...times].sort());
	});

	it("knows every place, and names the ways in", () => {
		expect(lines.filter((line) => line.includes("unknown place"))).toEqual([]);
		expect(lines.some((line) => / Enters at [A-Z]/.test(line))).toBe(true);
	});

	it("gives the spreadsheet a time for every line of the text list", () => {
		const csv = timetableSpreadsheet(timetable, (cell) =>
			describeCell(map, cell),
		);
		const times = csv
			.split("\r\n")
			.slice(1)
			.flatMap((row) => row.match(/,([^,]+ at )?\d\d:\d\d(?=,|$)/g) ?? []);
		expect(times).toHaveLength(lines.length);
	});
});

describe("the export files", () => {
	const before = useTimetableStore.getState().timetable;

	beforeEach(() => {
		vi.useFakeTimers({ now: new Date(2026, 11, 5, 9, 4, 7) });
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.clearAllMocks();
		useTimetableStore.setState({ timetable: before });
	});

	it.each([
		["Mon/Fri", "Timetable 05-12-2026 09.04.07; Mon-Fri.txt"],
		["", "Timetable 05-12-2026 09.04.07.txt"],
	])(
		"downloads the list, named as RailOS names it: %j",
		async (title, name) => {
			useTimetableStore.setState({
				timetable: { version: 1, title, startTime: 6 * 3600, services: [] },
			});
			exportTimetableTextList();
			const [blob, fileName] = vi.mocked(downloadBlob).mock.lastCall ?? [];
			expect(fileName).toBe(name);
			expect(blob?.type).toBe("text/plain");
			expect(await blob?.text()).toContain("Start time: 06:00\n");
		},
	);

	it("downloads the analysis of the timetable it was made from", async () => {
		const nothing = { withinMinutes: 0, rows: [] };
		exportTimetableAnalysis(
			{ arrivals: nothing, departures: nothing, occupancy: [], directions: [] },
			{ version: 1, title: "Sunday", startTime: 0, services: [] },
		);
		const [blob, fileName] = vi.mocked(downloadBlob).mock.lastCall ?? [];
		expect(fileName).toBe("Conflict Analysis 05-12-2026 09.04.07; Sunday.csv");
		expect(blob?.type).toBe("text/csv");
		expect(await blob?.text()).toContain("Nothing to report for arrivals");
	});

	it("downloads the spreadsheet, with the mark Excel needs", async () => {
		useTimetableStore.setState({
			timetable: {
				version: 1,
				title: "Café",
				startTime: 6 * 3600,
				services: [],
			},
		});
		exportTimetableSpreadsheet();
		const [blob, fileName] = vi.mocked(downloadBlob).mock.lastCall ?? [];
		expect(fileName).toBe("Timetable 05-12-2026 09.04.07; Café.csv");
		expect(blob?.type).toBe("text/csv");
		const bytes = new Uint8Array((await blob?.arrayBuffer()) ?? []);
		expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
	});
});
