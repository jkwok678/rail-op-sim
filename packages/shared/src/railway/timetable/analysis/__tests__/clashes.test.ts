import { describe, expect, it } from "vitest";
import { cell, line, nameCells, t } from "../../../../sim/__tests__/fixtures";
import { timetable } from "../../__tests__/fixtures";
import { formatSimTime } from "../../time";
import type { Action, Service } from "../../types";
import { analyseTimetable } from "../analyse";
import { timetableAnalysisFile } from "../analysisFile";
import type { ClashCheck, ClashRanges } from "../clashes";

const WEST = cell(0);
const ALPHA = cell(2);
const BETA = cell(4);
const GAMMA = cell(6);
const EAST = cell(8);

/** why: one way in at each end, and only the east one has a name. */
const railway = () => {
	const map = line("X-P-P-P-X", { 2: "Alpha", 4: "Beta", 6: "Gamma" });
	nameCells(map, [8], "East");
	return map;
};

const enters = (time: string, rear = WEST): Action => ({
	kind: "startNew",
	time: t(time),
	rear,
	front: rear,
});
const arrives = (location: string, time: string): Action => ({
	kind: "stop",
	location,
	arrive: t(time),
});
const departs = (location: string, time: string): Action => ({
	kind: "stop",
	location,
	depart: t(time),
});
const passes = (location: string, time: string): Action => ({
	kind: "pass",
	location,
	time: t(time),
});
const exits = (time: string, exit = EAST): Action => ({
	kind: "finishExit",
	time: t(time),
	exits: [exit],
});
const turns = (time: string): Action => ({
	kind: "changeDirection",
	time: t(time),
});
const stays: Action = { kind: "finishRemainHere" };

const train = (ref: string, ...actions: Action[]): Service => ({
	ref,
	train: {
		startSpeedKmh: 50,
		maxSpeedKmh: 100,
		massTonnes: 100,
		brakeForceTonnes: 50,
		powerKw: 500,
	},
	actions,
});

const comesIn = (ref: string, start: string, time: string, rear = WEST) =>
	train(ref, enters(start, rear), arrives("Beta", time), stays);

const texts = ({ rows }: ClashCheck): string[] =>
	rows.map(
		({ location, trains, full }) =>
			`${full ? "* " : ""}${location}: ${trains
				.map(
					({ ref, run, time, letter }) =>
						`${ref}${run ? ` ${run}` : ""} ${formatSimTime(time)} ${letter}`,
				)
				.join(", ")}`,
	);

function check(
	services: Service[],
	within: Partial<ClashRanges> = {},
	map = railway(),
) {
	const { arrivals, departures } = analyseTimetable(timetable(services), map, {
		arrivals: 0,
		departures: 0,
		...within,
	});
	return { arrivals: texts(arrivals), departures: texts(departures) };
}

describe("which trains are close together", () => {
	it("measures from the first of a group, and starts the next from its last", () => {
		const services = [
			comesIn("1A01", "09:00", "10:00"),
			comesIn("1A02", "09:10", "10:03"),
			comesIn("1A03", "09:20", "10:06"),
			comesIn("1A04", "09:30", "10:10"),
		];
		expect(check(services, { arrivals: 3 }).arrivals).toEqual([
			"* Beta: 1A01 10:00 A, 1A02 10:03 A",
			"* Beta: 1A02 10:03 A, 1A03 10:06 A",
		]);
		expect(check(services, { arrivals: 2 }).arrivals).toEqual([]);
	});

	it("compares whole minutes, and has its own range for departures", () => {
		const services = [
			train("1A01", enters("09:00"), passes("Beta", "10:00:50"), stays),
			train("1A02", enters("09:10"), passes("Beta", "10:01:10"), stays),
		];
		expect(check(services)).toEqual({ arrivals: [], departures: [] });
		expect(check(services, { departures: 1 })).toEqual({
			arrivals: [],
			departures: ["* Beta: 1A01 10:00 A, 1A02 10:01 B"],
		});
	});

	it("counts entering as a departure and leaving as an arrival, at a place with or without a name", () => {
		const services = ["1A01", "1A02"].map((ref) =>
			train(ref, enters("09:00"), exits("09:30")),
		);
		expect(check(services)).toEqual({
			arrivals: ["* East: 1A01 09:30 A, 1A02 09:30 A"],
			departures: ["* (0, 0): 1A01 09:00 A, 1A02 09:00 A"],
		});
	});

	it("does not count a train that takes over from another, or is there from the start", () => {
		const services = [
			train("1A01", enters("09:00"), arrives("Beta", "09:30"), {
				kind: "finishNewService",
				time: t("10:00"),
				nextRef: "2B01",
			}),
			{
				ref: "2B01",
				actions: [
					{ kind: "startNewService", time: t("10:00"), fromRef: "1A01" },
					departs("Beta", "10:05"),
					exits("10:20"),
				],
			} satisfies Service,
			train("3C01", enters("10:00"), departs("Beta", "10:10"), exits("10:30")),
			comesIn("4D01", "09:40", "10:00"),
		];
		expect(check(services)).toEqual({ arrivals: [], departures: [] });
	});

	it("does not set a train against itself, but does set two of its runs", () => {
		const once = train(
			"1A01",
			enters("09:00"),
			passes("East", "09:29"),
			exits("09:30"),
		);
		expect(check([once], { arrivals: 5 }).arrivals).toEqual([]);
		const repeat = { intervalMinutes: 5, headcodeIncrement: 0, count: 1 };
		expect(check([{ ...once, repeat }], { arrivals: 5 }).arrivals).toEqual([
			"* East: 1A01 09:29 A, 1A01 1 09:34 A",
		]);
	});
});

describe("letters and stars", () => {
	const twoPlatforms = () => {
		const map = line("X-P-P-X");
		nameCells(map, [2, 4], "Beta");
		return map;
	};

	it("gives each direction its own letter, and stars a letter that fills the platforms", () => {
		const eastbound = comesIn("1A01", "09:00", "10:00");
		const westbound = comesIn("2B01", "09:00", "10:00", GAMMA);
		const both = [eastbound, westbound];
		expect(check(both, {}, twoPlatforms()).arrivals).toEqual([
			"Beta: 1A01 10:00 A, 2B01 10:00 B",
		]);
		expect(
			check([...both, comesIn("3C01", "09:05", "10:00")], {}, twoPlatforms())
				.arrivals,
		).toEqual(["* Beta: 1A01 10:00 A, 2B01 10:00 B, 3C01 10:00 A"]);
	});

	it("looks no further than a change of direction", () => {
		const shunter = train(
			"1A01",
			enters("08:00"),
			arrives("Gamma", "08:30"),
			turns("08:40"),
			departs("Gamma", "08:50"),
			arrives("Beta", "10:00"),
			turns("10:03"),
			departs("Beta", "10:05"),
			exits("10:20"),
		);
		const through = train(
			"2B01",
			enters("09:00"),
			arrives("Beta", "10:00"),
			departs("Beta", "10:05"),
			passes("Gamma", "10:10"),
			exits("10:15"),
		);
		expect(check([shunter, through])).toEqual({
			arrivals: ["* Beta: 1A01 10:00 A, 2B01 10:00 B"],
			departures: ["* Beta: 1A01 10:05 A, 2B01 10:05 A"],
		});
	});

	it("does not pass a letter on, and gives a shared train the later letter, as RailOS does", () => {
		const services = [
			train("1A01", enters("08:00", ALPHA), exits("10:00", GAMMA)),
			train("1A02", enters("08:01", BETA), exits("10:00", GAMMA)),
			train(
				"1A03",
				enters("08:02", ALPHA),
				passes("Beta", "09:00"),
				exits("10:00", GAMMA),
			),
		];
		expect(check(services).arrivals).toEqual([
			"* Gamma: 1A01 10:00 A, 1A02 10:00 B, 1A03 10:00 B",
		]);
	});

	it("goes on to AA after Z", () => {
		const services = Array.from({ length: 27 }, (_, i) =>
			comesIn(`${100 + i}`, "09:00", "10:00", cell(20 + i)),
		);
		const [row = ""] = check(services).arrivals;
		expect(row).toContain("125 10:00 Z, 126 10:00 AA");
	});
});

describe("the analysis file", () => {
	it("has a block for each check, in RailOS's order and columns", () => {
		const repeat = { intervalMinutes: 1, headcodeIncrement: 0, count: 1 };
		const services = [
			{ ...comesIn("1A01", "09:00", "10:00"), repeat },
			comesIn("2B01", "09:20", "10:01"),
		];
		const written = { ...timetable(services), title: "Sunday" };
		const analysis = analyseTimetable(written, railway(), {
			arrivals: 1,
			departures: 0,
		});
		const lines = timetableAnalysisFile(analysis, written).split("\r\n");
		expect(lines.slice(0, 11)).toEqual([
			"\uFEFFTimetable analysis for timetable: 'Sunday'",
			"",
			"",
			"Arrival & pass analysis: an asterisk means that the number of same approach code arrivals and passes is equal to or greater than the number of platforms.",
			"If the total number of arrivals and passes at the same time exceeds the number of platforms the 'Trains present at location analysis' will show an asterisk.",
			"",
			"Location,Number of,Number of,Services arriving within 1 minute with their arrival times and approach codes",
			",Platforms,Trains",
			"",
			"* Beta,1,3,1A01 (First service),10:00,A,1A01 (Repeat 1),10:01,A,2B01,10:01,A",
			"",
		]);
		expect(lines).toContain("Nothing to report for departures");
		expect(lines).toContain(
			"* Beta,1,3,10:01 (3 remain here),1A01 (First service),1A01 (Repeat 1),2B01",
		);
	});

	it("says so where a check finds nothing", () => {
		const analysis = analyseTimetable(timetable([]), railway(), {
			arrivals: 0,
			departures: 0,
		});
		const lines = timetableAnalysisFile(analysis, timetable([])).split("\r\n");
		expect(lines.filter((l) => l.startsWith("Nothing"))).toEqual([
			"Nothing to report for arrivals",
			"Nothing to report for departures",
			"Nothing to report for trains at locations",
			"Nothing to report for train facing directions",
			"Nothing to report for missing changes of direction",
			"Nothing to report for questionable changes of direction",
		]);
	});

	it("lists each direction finding with its service, time and place", () => {
		const astray = train(
			"1A01",
			enters("09:00"),
			passes("Alpha", "09:10"),
			passes("Beta", "09:20"),
			passes("Alpha", "09:30"),
			exits("09:40"),
		);
		const written = timetable([astray]);
		const analysis = analyseTimetable(written, railway(), {
			arrivals: 0,
			departures: 0,
		});
		const lines = timetableAnalysisFile(analysis, written).split("\r\n");
		const from = lines.findIndex((l) => l.startsWith("Possibly missing"));
		expect(lines.slice(from + 2, from + 6)).toEqual([
			"",
			"Service,Time,Location",
			"",
			"1A01,09:30,Alpha",
		]);
	});
});
