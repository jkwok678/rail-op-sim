import { describe, expect, it } from "vitest";
import { cell, line, nameCells, t } from "../../../../sim/__tests__/fixtures";
import { timetable, twoServiceTimetable } from "../../__tests__/fixtures";
import { formatSimTime } from "../../time";
import type { Action, Service } from "../../types";
import { analyseTimetable } from "../analyse";

const railway = () => line("X-P-P-X", { 2: "Alpha", 4: "Beta" });

const SAME_MINUTE = { arrivals: 0, departures: 0 };

const START = { kind: "startNew", rear: cell(0), front: cell(1) } as const;

const enters = (time: string): Action => ({ ...START, time: t(time) });
const arrives = (time: string, location = "Alpha"): Action => ({
	kind: "stop",
	location,
	arrive: t(time),
});
const calls = (from: string, to: string, location = "Alpha"): Action => ({
	kind: "stop",
	location,
	arrive: t(from),
	depart: t(to),
});
const exits = (time: string): Action => ({
	kind: "finishExit",
	time: t(time),
	exits: [cell(6)],
});
const MOVING = {
	startSpeedKmh: 50,
	maxSpeedKmh: 100,
	massTonnes: 100,
	brakeForceTonnes: 50,
	powerKw: 500,
};
const train = (ref: string, ...actions: Action[]): Service => ({
	ref,
	train: MOVING,
	actions,
});

/** why: a train that stands at Alpha all morning, so any other there makes a row. */
const WATCHER = train(
	"9Z99",
	enters("08:00"),
	calls("08:00", "12:00"),
	exits("12:00"),
);

function rows(services: Service[], map = railway()): string[] {
	return analyseTimetable(timetable(services), map, SAME_MINUTE).occupancy.map(
		({ location, from, to, trains, overfull }) =>
			`${overfull ? "* " : ""}${location} ${formatSimTime(from)}-${formatSimTime(to)}: ${trains
				.map(({ ref, run, remainsHere }) =>
					[ref, run || "", remainsHere ? "stays" : ""]
						.filter(Boolean)
						.join(" "),
				)
				.join(", ")}`,
	);
}

describe("trains at a location together", () => {
	it("has one row for a stretch with the same trains, and stars it when they outnumber the platforms", () => {
		const services = [
			train("1A01", enters("10:00"), calls("10:05", "10:20"), exits("10:30")),
			train("1A02", enters("10:00"), calls("10:10", "10:15"), exits("10:31")),
		];
		expect(rows(services)).toEqual(["* Alpha 10:10-10:15: 1A01, 1A02"]);
		const twoPlatforms = line("X-P-P-X");
		nameCells(twoPlatforms, [2, 4], "Alpha");
		expect(rows(services, twoPlatforms)).toEqual([
			"Alpha 10:10-10:15: 1A01, 1A02",
		]);
	});

	it("counts a train that leaves in the minute another arrives, to the minute", () => {
		const second = (time: string) =>
			train("1A02", enters("10:00"), calls(time, "10:09"));
		const first = train("1A01", enters("10:00"), calls("10:00", "10:05:40"));
		expect(rows([first, second("10:05:10")])).toEqual([
			"* Alpha 10:05-10:05: 1A01, 1A02",
		]);
		expect(rows([first, second("10:06")])).toEqual([]);
	});

	it("counts a pass as a moment", () => {
		const passing = train(
			"1A01",
			enters("09:00"),
			{ kind: "pass", location: "Alpha", time: t("09:10") },
			exits("09:20"),
		);
		expect(rows([WATCHER, passing])).toEqual([
			"* Alpha 09:10-09:10: 1A01, 9Z99",
		]);
	});

	it("counts a train from its start when it is created there, but only for a moment when it enters there", () => {
		const start: Action = {
			...START,
			time: t("09:00"),
			rear: cell(2),
			front: cell(3),
		};
		const created: Service = {
			...train(
				"1A01",
				start,
				{ kind: "stop", location: "Alpha", depart: t("09:10") },
				exits("09:20"),
			),
			train: { ...MOVING, startSpeedKmh: 0 },
		};
		expect(rows([WATCHER, created])).toEqual([
			"* Alpha 09:00-09:10: 1A01, 9Z99",
		]);
		const entering = train("1A01", start, calls("09:10", "09:12", "Beta"));
		expect(rows([WATCHER, entering])).toEqual([
			"* Alpha 09:00-09:00: 1A01, 9Z99",
		]);
	});

	it("reads a lone time where the train already stands as its departure", () => {
		const reverses = train(
			"1A01",
			enters("09:00"),
			arrives("09:05"),
			{ kind: "changeDirection", time: t("09:07") },
			arrives("09:10"),
			exits("09:20"),
		);
		expect(rows([WATCHER, reverses])).toEqual([
			"* Alpha 09:05-09:10: 1A01, 9Z99",
		]);
	});

	it("keeps a train that stays until the last time in the timetable, and reports those that stay once", () => {
		const stays = (ref: string, time: string) =>
			train(ref, enters("09:00"), arrives(time), { kind: "finishRemainHere" });
		const services = [
			stays("1A01", "09:10"),
			stays("1A02", "09:20"),
			train("1A03", enters("09:00"), calls("09:30", "09:32"), exits("09:40")),
			train("1A04", enters("09:00"), calls("09:35", "09:35"), exits("09:50")),
		];
		expect(rows(services)).toEqual([
			"* Alpha 09:20-09:29: 1A01 stays, 1A02 stays",
			"* Alpha 09:30-09:32: 1A01 stays, 1A02 stays, 1A03",
			"* Alpha 09:35-09:35: 1A01 stays, 1A02 stays, 1A04",
		]);
		expect(rows([stays("1A01", "09:10"), services[3] ?? WATCHER])).toEqual([
			"* Alpha 09:35-09:35: 1A01 stays, 1A04",
		]);
		expect(
			rows([stays("1A01", "09:10"), stays("1A02", "09:20"), WATCHER]).at(-1),
		).toBe("* Alpha 09:20-12:00: 1A01 stays, 1A02 stays, 9Z99");
	});

	it("counts a departure as the last time in the timetable", () => {
		const stays = train("1A01", enters("09:00"), calls("09:10", "09:12"), {
			kind: "finishRemainHere",
		});
		const waits = train("1A02", enters("09:00"), calls("09:05", "10:00"), {
			kind: "finishRemainHere",
		});
		expect(rows([stays, waits])).toEqual([
			"* Alpha 09:10-10:00: 1A01 stays, 1A02 stays",
		]);
	});

	it("says a train remains from when it does, not from a pass the minute before", () => {
		const returns = train(
			"1A01",
			enters("09:00"),
			{ kind: "pass", location: "Alpha", time: t("09:10") },
			arrives("09:11"),
			{ kind: "finishRemainHere" },
		);
		expect(rows([WATCHER, returns])).toEqual([
			"* Alpha 09:10-09:10: 1A01, 9Z99",
			"* Alpha 09:11-12:00: 1A01 stays, 9Z99",
		]);
	});

	it("skips a service under signaller control", () => {
		const shunter = train(
			"1A01",
			{ ...START, time: t("09:00"), signallerControl: true },
			arrives("09:05"),
			{ kind: "finishRemainHere" },
		);
		expect(rows([WATCHER, shunter])).toEqual([]);
	});

	it("has no platforms to compare with where the railway has no track", () => {
		const services = ["1A01", "1A02"].map((ref) =>
			train(ref, enters("10:00"), calls("10:05", "10:06", "Gone")),
		);
		expect(
			analyseTimetable(timetable(services), railway(), SAME_MINUTE),
		).toMatchObject({
			occupancy: [{ location: "Gone", platforms: null, overfull: false }],
		});
	});
});

describe("one train under several services", () => {
	const takesOver = (ref: string, time: string, fromRef: string): Service => ({
		ref,
		actions: [
			{ kind: "startNewService", time: t(time), fromRef },
			{ kind: "stop", location: "Alpha", depart: t("10:15") },
			exits("10:20"),
		],
	});

	it("counts once through a handover and the wait after it", () => {
		const becomes = (time: string) =>
			train(
				"1A01",
				enters("09:50"),
				arrives("10:00"),
				{ kind: "changeDirection", time: t(time) },
				{ kind: "finishNewService", time: t(time), nextRef: "2B01" },
			);
		expect(
			rows([becomes("10:00"), takesOver("2B01", "10:00", "1A01")]),
		).toEqual([]);
		expect(
			rows([becomes("10:05"), takesOver("2B01", "10:05", "1A01")]),
		).toEqual([]);
		expect(
			rows([WATCHER, becomes("10:05"), takesOver("2B01", "10:05", "1A01")]),
		).toEqual([
			"* Alpha 10:00-10:04: 1A01, 9Z99",
			"* Alpha 10:05-10:15: 2B01, 9Z99",
		]);
	});

	it("counts once when the first service books its own departure", () => {
		expect(rows(twoServiceTimetable().services)).toEqual([]);
	});

	it("is two trains from a split, and one from a join", () => {
		const services: Service[] = [
			train(
				"1A01",
				enters("09:50"),
				arrives("10:00"),
				{ kind: "rearSplit", time: t("10:05"), newRef: "2B01" },
				{ kind: "joinedBy", time: t("10:12"), otherRef: "2B01" },
				{ kind: "stop", location: "Alpha", depart: t("10:15") },
				exits("10:20"),
			),
			{
				ref: "2B01",
				actions: [
					{ kind: "startFromSplit", time: t("10:05"), fromRef: "1A01" },
					{ kind: "finishJoin", time: t("10:12"), otherRef: "1A01" },
				],
			},
		];
		expect(rows(services)).toEqual(["* Alpha 10:05-10:11: 1A01, 2B01"]);
	});

	it("follows a shuttle from its feeder, through its repeats, to its last service", () => {
		const repeat = { intervalMinutes: 20, headcodeIncrement: 0, count: 1 };
		const services: Service[] = [
			WATCHER,
			train("5F00", enters("08:50"), arrives("08:55"), {
				kind: "finishToShuttle",
				time: t("09:00"),
				nextRef: "2A10",
			}),
			{
				ref: "2A10",
				repeat,
				actions: [
					{
						kind: "startShuttle",
						time: t("09:00"),
						fromRef: "5F00",
						otherRef: "2B50",
					},
					{ kind: "stop", location: "Alpha", depart: t("09:02") },
					arrives("09:08", "Beta"),
					{ kind: "finishNewService", time: t("09:10"), nextRef: "2B50" },
				],
			},
			{
				ref: "2B50",
				repeat,
				actions: [
					{ kind: "startNewService", time: t("09:10"), fromRef: "2A10" },
					{ kind: "stop", location: "Beta", depart: t("09:12") },
					arrives("09:18"),
					{
						kind: "finishShuttleNewService",
						time: t("09:20"),
						nextRef: "5T00",
						otherRef: "2A10",
					},
				],
			},
			{
				ref: "5T00",
				actions: [
					{ kind: "startFromShuttle", time: t("09:40"), fromRef: "2B50" },
					{ kind: "stop", location: "Alpha", depart: t("09:45") },
					exits("09:50"),
				],
			},
		];
		expect(rows(services)).toEqual([
			"* Alpha 08:55-08:59: 5F00, 9Z99",
			"* Alpha 09:00-09:02: 2A10, 9Z99",
			"* Alpha 09:18-09:19: 2B50, 9Z99",
			"* Alpha 09:20-09:22: 2A10 1, 9Z99",
			"* Alpha 09:38-09:39: 2B50 1, 9Z99",
			"* Alpha 09:40-09:45: 5T00, 9Z99",
		]);
	});

	it("keeps a shuttle that ends by staying only after its last run", () => {
		const repeat = { intervalMinutes: 20, headcodeIncrement: 0, count: 1 };
		const services: Service[] = [
			WATCHER,
			{
				ref: "2A10",
				train: { ...MOVING, startSpeedKmh: 0 },
				repeat,
				actions: [
					{
						...START,
						kind: "startNewShuttle",
						time: t("09:00"),
						otherRef: "2B50",
					},
					{ kind: "stop", location: "Alpha", depart: t("09:02") },
					arrives("09:08", "Beta"),
					{ kind: "finishNewService", time: t("09:08"), nextRef: "2B50" },
				],
			},
			{
				ref: "2B50",
				repeat,
				actions: [
					{ kind: "startNewService", time: t("09:08"), fromRef: "2A10" },
					{ kind: "stop", location: "Beta", depart: t("09:12") },
					arrives("09:18"),
					{
						kind: "finishShuttleRemainHere",
						time: t("09:20"),
						otherRef: "2A10",
					},
				],
			},
		];
		expect(rows(services)).toEqual([
			"* Alpha 09:00-09:02: 2A10, 9Z99",
			"* Alpha 09:18-09:19: 2B50, 9Z99",
			"* Alpha 09:20-09:22: 2A10 1, 9Z99",
			"* Alpha 09:38-12:00: 2B50 1 stays, 9Z99",
		]);
	});
});
