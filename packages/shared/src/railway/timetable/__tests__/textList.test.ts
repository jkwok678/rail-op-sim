import { describe, expect, it } from "vitest";
import { timetableTextList } from "../textList";
import { parseSimTime as t } from "../time";
import type { Action, Service } from "../types";
import type { CellLookup } from "../workingLines";
import { timetable } from "./fixtures";

const NAMES = new Map([
	[0, "Northgate"],
	[9, "Southgate"],
	[10, "Southgate"],
]);
const lookup: CellLookup = ({ gx }) => ({
	name: NAMES.get(gx) ?? null,
	isExit: gx === 0 || gx >= 8,
});
const from = (gx: number) => ({
	rear: { gx, gy: -2 },
	front: { gx: gx + 1, gy: -2 },
});
const exitBy = (...gxs: number[]): Action => ({
	kind: "finishExit",
	time: t("07:00"),
	exits: gxs.map((gx) => ({ gx, gy: -2 })),
});
const linesOf = (...services: Service[]) =>
	timetableTextList(timetable(services), lookup).split("\n").slice(2, -1);

const at = (location: string, arrive?: string, depart?: string): Action => ({
	kind: "stop",
	location,
	...(arrive === undefined ? {} : { arrive: t(arrive) }),
	...(depart === undefined ? {} : { depart: t(depart) }),
});

describe("timetableTextList", () => {
	it("writes a small timetable as RailOS does, repeats and all", () => {
		const text = timetableTextList(
			{
				...timetable([
					{
						ref: "1A01",
						repeat: { intervalMinutes: 30, headcodeIncrement: 1, count: 1 },
						actions: [
							{ kind: "startNew", time: t("06:00"), ...from(0) },
							{ kind: "pass", time: t("06:05"), location: "Junction" },
							at("Alpha", "06:10", "06:10"),
							at("Beta", "06:20", "06:25"),
							at("Gamma", "06:30"),
							{ kind: "finishNewService", time: t("06:35"), nextRef: "2B01" },
						],
					},
					{
						ref: "2B01",
						repeat: { intervalMinutes: 30, headcodeIncrement: 1, count: 1 },
						actions: [
							{ kind: "startNewService", time: t("06:35"), fromRef: "1A01" },
							at("Gamma", undefined, "06:40"),
							exitBy(8),
						],
					},
				]),
				title: "Sundays",
			},
			lookup,
		);
		expect(text).toBe(`Timetable: Sundays;  Start time: 05:00

06:00 1A01 Enters at Northgate
06:05 1A01 Passes Junction
06:10 1A01 Arrives & departs Alpha
06:20 1A01 Arrives at Beta
06:25 1A01 Departs from Beta
06:30 1A01 Arrives at Gamma
06:30 1A02 Enters at Northgate
06:35 1A01 At Gamma forms new service 2B01
06:35 1A02 Passes Junction
06:35 2B01 New service at Gamma from 1A01
06:40 1A02 Arrives & departs Alpha
06:40 2B01 Departs from Gamma
06:50 1A02 Arrives at Beta
06:55 1A02 Departs from Beta
07:00 1A02 Arrives at Gamma
07:00 2B01 Exits railway at (8, -2)
07:05 1A02 At Gamma forms new service 2B02
07:05 2B02 New service at Gamma from 1A02
07:10 2B02 Departs from Gamma
07:30 2B02 Exits railway at (8, -2)
`);
	});

	it("leaves the title out when there is none", () => {
		expect(timetableTextList(timetable([]), lookup)).toBe(
			"Start time: 05:00\n\n",
		);
	});

	it("words what a train does at a stop, with a stay at the time before it", () => {
		expect(
			linesOf({
				ref: "1A01",
				actions: [
					{ kind: "startNew", time: t("06:00"), ...from(3) },
					at("Alpha", "06:01"),
					{
						kind: "frontSplit",
						time: t("06:02"),
						newRef: "1A02",
						massPercent: 30,
						powerPercent: 0,
					},
					{ kind: "rearSplit", time: t("06:03"), newRef: "1A03" },
					{ kind: "joinedBy", time: t("06:04"), otherRef: "1A04" },
					{ kind: "changeDirection", time: t("06:05") },
					{
						kind: "changeDescription",
						time: t("06:06"),
						description: "Stock",
					},
					{ kind: "changeMaxSpeed", time: t("06:07"), maxSpeedKmh: 80 },
					{ kind: "finishRemainHere" },
				],
			}),
		).toEqual([
			"06:00 1A01 Created at (3, -2)",
			"06:01 1A01 Arrives at Alpha",
			"06:02 1A01 Splits from front [mass%-power% = 30-0] at Alpha to form 1A02",
			"06:03 1A01 Splits from rear [mass%-power% = 50-50] at Alpha to form 1A03",
			"06:04 1A01 Joined at Alpha by 1A04",
			"06:05 1A01 Changes direction at Alpha",
			"06:06 1A01 Changes description at Alpha",
			"06:07 1A01 Change maximum speed to 80 at Alpha",
			"06:07 1A01 Terminates at Alpha",
		]);
	});

	it("words a portion that joins another train", () => {
		expect(
			linesOf({
				ref: "1A02",
				actions: [
					{ kind: "startFromSplit", time: t("06:02"), fromRef: "1A01" },
					at("Alpha", undefined, "06:03"),
					at("Beta", "06:09"),
					{ kind: "finishJoin", time: t("06:10"), otherRef: "1A05" },
				],
			}),
		).toEqual([
			"06:02 1A02 New service at Alpha split from 1A01",
			"06:03 1A02 Departs from Alpha",
			"06:09 1A02 Arrives at Beta",
			"06:10 1A02 At Beta joins 1A05",
		]);
	});

	it.each([
		["one with no name", [8], "at (8, -2)"],
		[
			"one with a name",
			[9],
			"at Southgate, allowable exit element(s): (9, -2)",
		],
		[
			"several with one name",
			[9, 10],
			"at Southgate, allowable exit element(s): (9, -2) (10, -2)",
		],
	])("names the way out: %s", (_, gxs, words) => {
		expect(linesOf({ ref: "1A01", actions: [exitBy(...gxs)] })).toEqual([
			`07:00 1A01 Exits railway ${words}`,
		]);
	});

	it("only lists ways out with different names", () => {
		expect(linesOf({ ref: "1A01", actions: [exitBy(8, 9)] })).toEqual([
			"07:00 1A01 Exits railway, allowable exit element(s): (8, -2) (9, -2)",
		]);
	});

	const repeat = { intervalMinutes: 60, headcodeIncrement: 1, count: 1 };
	const outAndBack = (start: Action, finish: Action): Service => ({
		ref: "2S10",
		repeat,
		actions: [
			start,
			at("Alpha", undefined, "06:05"),
			at("Alpha", "06:50"),
			finish,
		],
	});
	const shuttleLines = (start: Action, finish: Action) =>
		linesOf(outAndBack(start, finish), {
			ref: "2S50",
			repeat,
			actions: [],
		}).filter((line) => !/Arrives|Departs/.test(line));

	it("words a shuttle whose train appears and stays", () => {
		expect(
			shuttleLines(
				{
					kind: "startNewShuttle",
					time: t("06:00"),
					...from(3),
					otherRef: "2S50",
				},
				{
					kind: "finishShuttleRemainHere",
					time: t("06:55"),
					otherRef: "2S50",
				},
			),
		).toEqual([
			"06:00 2S10 Created at Alpha",
			"06:55 2S10 At Alpha forms new service 2S51",
			"07:00 2S11 Repeat shuttle service at Alpha from 2S50",
			"07:55 2S11 Terminates shuttle service at Alpha",
		]);
	});

	it("words a shuttle fed by one train and handed to another", () => {
		expect(
			shuttleLines(
				{
					kind: "startShuttle",
					time: t("06:00"),
					fromRef: "5F00",
					otherRef: "2S50",
				},
				{
					kind: "finishShuttleNewService",
					time: t("06:55"),
					otherRef: "2S50",
					nextRef: "5T00",
				},
			),
		).toEqual([
			"06:00 2S10 New service at Alpha from 5F00",
			"06:55 2S10 At Alpha forms new service 2S51",
			"07:00 2S11 Repeat shuttle service at Alpha from 2S50",
			"07:55 2S11 At Alpha forms new service 5T00",
		]);
	});

	it("words the trains that feed a shuttle and follow it", () => {
		expect(
			linesOf(
				{
					ref: "5F00",
					actions: [
						at("Alpha", "05:50"),
						{ kind: "finishToShuttle", time: t("06:00"), nextRef: "2S10" },
					],
				},
				{
					ref: "5T00",
					actions: [
						{ kind: "startFromShuttle", time: t("07:55"), fromRef: "2S10" },
						at("Alpha", undefined, "08:00"),
					],
				},
				{ ref: "2S10", repeat, actions: [] },
			).filter((line) => line.includes("service")),
		).toEqual([
			"06:00 5F00 At Alpha forms new service 2S10",
			"07:55 5T00 New service at Alpha from 2S11",
		]);
	});

	it("ends a train that stays after its last departure, not before it", () => {
		expect(
			linesOf({
				ref: "1A01",
				actions: [
					{ kind: "startNew", time: t("06:00"), ...from(0) },
					at("Alpha", "06:10", "06:15"),
					{ kind: "finishRemainHere" },
				],
			}).slice(-2),
		).toEqual([
			"06:15 1A01 Departs from Alpha",
			"06:15 1A01 Terminates at Alpha",
		]);
	});
});
