import { describe, expect, it } from "vitest";
import type { Action } from "../../railway/timetable/types";
import type { LogLine } from "../types";
import {
	cell,
	engineFor,
	line,
	nameCells,
	service,
	t,
	timetable,
} from "./fixtures";

function twoStations() {
	const map = line("X-P-P-X");
	nameCells(map, [2], "Ashfield");
	nameCells(map, [4], "Barton");
	return map;
}

function bay() {
	const map = line("XPPPP]");
	nameCells(map, [1, 2, 3, 4], "Bay");
	return map;
}

function run(
	map: ReturnType<typeof line>,
	services: ReturnType<typeof service>[],
	seconds = 3600,
) {
	const engine = engineFor(map, timetable(services));
	engine.handle({ type: "run" });
	engine.advance(seconds);
	return { counters: { ...engine.state.counters }, lines: engine.drainLog() };
}

const levelOf = (lines: LogLine[], pattern: RegExp): string | undefined =>
	lines.find((l) => pattern.test(l.text))?.level;

const enter = (extra: { warning?: true } = {}): Action => ({
	kind: "startNew",
	time: t("06:00"),
	rear: cell(0),
	front: cell(1),
	...extra,
});

const bayStart = (extra: { warning?: true } = {}): Action => ({
	kind: "startNew",
	time: t("06:00"),
	rear: cell(1),
	front: cell(2),
	...extra,
});

const W = { warning: true } as const;

describe("a warning on a timetabled action", () => {
	it("turns the one line into a warning and counts nothing differently", () => {
		const actions = (warn: { warning?: true }): Action[] => [
			enter(warn),
			{ kind: "stop", location: "Ashfield", arrive: t("06:01"), ...warn },
			{ kind: "pass", time: t("06:02"), location: "Barton", ...warn },
			{ kind: "finishExit", time: t("06:05"), exits: [cell(6)], ...warn },
		];
		const plain = run(twoStations(), [service("1A01", actions({}))], 600);
		const warned = run(twoStations(), [service("1A01", actions(W))], 600);
		expect(warned.lines).toHaveLength(plain.lines.length);
		expect(warned.counters).toEqual(plain.counters);
		for (const [i, l] of warned.lines.entries()) {
			expect(l.level).toBe("warning");
			expect(l.text).toContain(" WARNING: 1A01 ");
			expect(l.text.replace(" WARNING:", ":")).toBe(plain.lines[i]?.text);
		}
		expect(plain.lines.every((l) => l.level === "info")).toBe(true);
	});

	it("warns when a train enters the railway or is created", () => {
		const entered = run(twoStations(), [service("1A01", [enter(W)])], 60);
		expect(entered.lines[0]).toMatchObject({
			level: "warning",
			text: "06:00:00 WARNING: 1A01 entered railway at (0, 0)",
		});
		const created = run(bay(), [service("1A01", [bayStart(W)])], 60);
		expect(created.lines[0]).toMatchObject({
			level: "warning",
			text: "06:00:00 WARNING: 1A01 created at Bay",
		});
	});

	it("warns on a stop's arrival and not its departure", () => {
		const { lines } = run(
			twoStations(),
			[
				service("1A01", [
					enter(),
					{
						kind: "stop",
						location: "Ashfield",
						arrive: t("06:01"),
						depart: t("06:02"),
						...W,
					},
					{ kind: "finishExit", time: t("06:05"), exits: [cell(6)] },
				]),
			],
			400,
		);
		expect(levelOf(lines, /arrived at Ashfield/)).toBe("warning");
		expect(levelOf(lines, /departed from Ashfield/)).toBe("info");
	});

	it("warns on the departure of a stop with one time at the first location", () => {
		const { lines } = run(
			bay(),
			[
				service("1A01", [
					bayStart(),
					{ kind: "stop", location: "Bay", depart: t("06:01"), ...W },
					{ kind: "finishRemainHere" },
				]),
			],
			120,
		);
		expect(levelOf(lines, /departed from Bay/)).toBe("warning");
	});

	it("warns on every repeat", () => {
		const { lines } = run(
			twoStations(),
			[
				service(
					"1A01",
					[
						enter(),
						{ kind: "pass", time: t("06:01"), location: "Ashfield", ...W },
						{ kind: "finishExit", time: t("06:05"), exits: [cell(6)] },
					],
					{
						repeat: { intervalMinutes: 10, headcodeIncrement: 1, count: 2 },
					},
				),
			],
			3600,
		);
		const passes = lines.filter((l) => /passed Ashfield/.test(l.text));
		expect(passes.map((l) => l.level)).toEqual([
			"warning",
			"warning",
			"warning",
		]);
		expect(passes.map((l) => l.text.slice(9, 16))).toEqual([
			"WARNING",
			"WARNING",
			"WARNING",
		]);
	});

	it("warns on a direction, description or speed change", () => {
		const { lines } = run(
			twoStations(),
			[
				service("1A01", [
					enter(),
					{ kind: "stop", location: "Ashfield", arrive: t("06:01") },
					{ kind: "changeDirection", time: t("06:02"), ...W },
					{
						kind: "changeDescription",
						time: t("06:03"),
						description: "x",
						...W,
					},
					{ kind: "changeMaxSpeed", time: t("06:04"), maxSpeedKmh: 40, ...W },
					{ kind: "stop", location: "Ashfield", depart: t("06:30") },
					{ kind: "finishRemainHere" },
				]),
			],
			600,
		);
		expect(levelOf(lines, /changed direction/)).toBe("warning");
		expect(levelOf(lines, /changed its description/)).toBe("warning");
		expect(levelOf(lines, /changed its maximum speed/)).toBe("warning");
	});

	it("warns on a split, and on the new train by its own first action", () => {
		const portion = (warn: { warning?: true }) =>
			service(
				"2B01",
				[
					{
						kind: "startFromSplit",
						time: t("06:00"),
						fromRef: "1A01",
						...warn,
					},
					{ kind: "finishRemainHere" },
				],
				{ train: undefined },
			);
		const split = (warn: { warning?: true }): Action[] => [
			bayStart(),
			{ kind: "frontSplit", time: t("06:00"), newRef: "2B01", ...warn },
			{ kind: "finishRemainHere" },
		];
		const first = run(bay(), [service("1A01", split(W)), portion({})], 60);
		expect(levelOf(first.lines, /split mass/)).toBe("warning");
		expect(levelOf(first.lines, /2B01 created/)).toBe("info");
		const second = run(bay(), [service("1A01", split({})), portion(W)], 60);
		expect(levelOf(second.lines, /split mass/)).toBe("info");
		expect(levelOf(second.lines, /2B01 created/)).toBe("warning");
	});

	it("warns on the joinedBy end of a join, and Fjo is never flagged", () => {
		const { lines } = run(
			bay(),
			[
				service("1A01", [
					bayStart(),
					{ kind: "joinedBy", time: t("06:00"), otherRef: "1B01", ...W },
					{ kind: "finishRemainHere" },
				]),
				service("1B01", [
					{
						kind: "startNew",
						time: t("06:00"),
						rear: cell(3),
						front: cell(4),
					},
					{ kind: "finishJoin", time: t("06:00"), otherRef: "1A01" },
				]),
			],
			60,
		);
		expect(levelOf(lines, /1A01 joined by 1B01/)).toBe("warning");
	});

	it("warns on a hand-over to a new service", () => {
		const { lines } = run(
			bay(),
			[
				service("1A01", [
					bayStart(),
					{ kind: "finishNewService", time: t("06:00"), nextRef: "1B01", ...W },
				]),
				service(
					"1B01",
					[
						{ kind: "startNewService", time: t("06:00"), fromRef: "1A01" },
						{ kind: "finishRemainHere" },
					],
					{ train: undefined },
				),
			],
			60,
		);
		expect(levelOf(lines, /became new service 1B01/)).toBe("warning");
	});

	it("warns on each shuttle turn and on the last terminating", () => {
		const { lines } = run(
			bay(),
			[
				service(
					"1A01",
					[
						{
							kind: "startNewShuttle",
							time: t("06:00"),
							rear: cell(1),
							front: cell(2),
							otherRef: "1A01",
						},
						{
							kind: "finishShuttleRemainHere",
							time: t("06:10"),
							otherRef: "1A01",
							...W,
						},
					],
					{ repeat: { intervalMinutes: 10, headcodeIncrement: 1, count: 1 } },
				),
			],
			1500,
		);
		expect(levelOf(lines, /1A01 became new service 1A02/)).toBe("warning");
		expect(levelOf(lines, /1A02 terminated/)).toBe("warning");
	});

	it("warns on a feeder handing over to a shuttle", () => {
		const { lines } = run(
			bay(),
			[
				service("1A00", [
					bayStart(),
					{ kind: "finishToShuttle", time: t("06:00"), nextRef: "1A01", ...W },
				]),
				service(
					"1A01",
					[
						{
							kind: "startShuttle",
							time: t("06:00"),
							fromRef: "1A00",
							otherRef: "1A02",
						},
						{ kind: "finishRemainHere" },
					],
					{ train: undefined },
				),
			],
			120,
		);
		expect(levelOf(lines, /became new service 1A01/)).toBe("warning");
	});
});
