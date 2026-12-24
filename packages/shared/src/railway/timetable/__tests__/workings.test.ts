import { describe, expect, it } from "vitest";
import { defined } from "../../__tests__/test-helpers";
import { parseSimTime as t } from "../time";
import type { Action, Service } from "../types";
import { workingsOf } from "../workings";
import { timetable, twoServiceTimetable } from "./fixtures";

const REAR = { gx: 0, gy: 0 };
const cells = { rear: REAR, front: { gx: 1, gy: 0 } };

const eventsOf = (services: Service[], ref: string, run = 0) =>
	defined(
		workingsOf(timetable(services)).find(
			(w) => w.service.ref === ref && w.run === run,
		),
	).events;

const placesOf = (services: Service[], ref: string) =>
	eventsOf(services, ref).map((event) => event.place);

describe("workingsOf", () => {
	it("moves every time and headcode on with the run, in list order", () => {
		const repeat = { intervalMinutes: 30, headcodeIncrement: 2, count: 2 };
		const workings = workingsOf(
			timetable([
				{
					ref: "X-1A01",
					repeat,
					actions: [
						{ kind: "startNew", time: t("06:00"), ...cells },
						{
							kind: "stop",
							location: "Alpha",
							arrive: t("06:10"),
							depart: t("06:12"),
						},
						{ kind: "stop", location: "Beta", arrive: t("06:20") },
						{ kind: "finishRemainHere" },
					],
				},
				{ ref: "2B01", actions: [] },
			]),
		);
		expect(workings.map((w) => [w.headcode, w.run])).toEqual([
			["1A01", 0],
			["1A03", 1],
			["1A05", 2],
			["2B01", 0],
		]);
		expect(defined(workings[2]).events).toMatchObject([
			{ actionIndex: 0, time: t("07:00"), stopTimes: null },
			{
				time: t("07:10"),
				stopTimes: { arrive: t("07:10"), depart: t("07:12") },
			},
			{
				time: t("07:20"),
				stopTimes: { arrive: t("07:20"), depart: null },
			},
			{ actionIndex: 3, time: null, stopTimes: null },
		]);
	});

	it("links a shuttle to the other service's run before and after, and its ends to the trains outside", () => {
		const repeat = { intervalMinutes: 20, headcodeIncrement: 1, count: 2 };
		const services: Service[] = [
			{
				ref: "5F00",
				actions: [{ kind: "finishToShuttle", time: 0, nextRef: "2A10" }],
			},
			{
				ref: "2A10",
				repeat,
				actions: [
					{ kind: "startShuttle", time: 0, fromRef: "5F00", otherRef: "2B50" },
					{ kind: "finishNewService", time: 0, nextRef: "2B50" },
				],
			},
			{
				ref: "2B50",
				repeat,
				actions: [
					{ kind: "startNewService", time: 0, fromRef: "2A10" },
					{
						kind: "finishShuttleNewService",
						time: 0,
						nextRef: "5T00",
						otherRef: "2A10",
					},
				],
			},
			{
				ref: "5T00",
				actions: [{ kind: "startFromShuttle", time: 0, fromRef: "2B50" }],
			},
		];
		const links = workingsOf(timetable(services)).map((w) =>
			w.events.map((e) => e.linked && [e.linked.headcode, e.linked.run]),
		);
		expect(links).toEqual([
			[["2A10", 0]],
			[
				["5F00", 0],
				["2B50", 0],
			],
			[
				["2B50", 0],
				["2B51", 1],
			],
			[
				["2B51", 1],
				["2B52", 2],
			],
			[
				["2A10", 0],
				["2A11", 1],
			],
			[
				["2A11", 1],
				["2A12", 2],
			],
			[
				["2A12", 2],
				["5T00", 0],
			],
			[["2B52", 2]],
		]);
	});

	it("has no link where a shuttle's train first appears or finally stays", () => {
		const service: Service = {
			ref: "2A10",
			repeat: { intervalMinutes: 20, headcodeIncrement: 0, count: 1 },
			actions: [
				{ kind: "startNewShuttle", time: 0, ...cells, otherRef: "2B50" },
				{ kind: "finishShuttleRemainHere", time: 60, otherRef: "2B50" },
			],
		};
		const runs = [0, 1].map((run) =>
			eventsOf([service], "2A10", run).map((e) => e.linked?.run ?? null),
		);
		expect(runs).toEqual([
			[null, 1],
			[0, null],
		]);
	});

	it("places an action at the last stop, and an exit at its cell only when there is one", () => {
		const train = (exits: { gx: number; gy: number }[]): Service => ({
			ref: "1A01",
			train: {
				startSpeedKmh: 50,
				maxSpeedKmh: 100,
				massTonnes: 1,
				brakeForceTonnes: 1,
				powerKw: 1,
			},
			actions: [
				{ kind: "startNew", time: 0, ...cells },
				{ kind: "stop", location: "Alpha", arrive: 60 },
				{ kind: "changeDirection", time: 120 },
				{ kind: "stop", location: "Alpha", depart: 180 },
				{ kind: "pass", location: "Junction", time: 240 },
				{ kind: "finishExit", time: 300, exits },
			],
		});
		const exit = { gx: 9, gy: 0 };
		const before = [REAR, "Alpha", "Alpha", "Alpha", "Junction"];
		expect(placesOf([train([exit])], "1A01")).toEqual([...before, exit]);
		expect(placesOf([train([exit, REAR])], "1A01")).toEqual([...before, null]);
	});

	it("starts a train standing at its first stop there", () => {
		expect(
			placesOf(
				[
					{
						ref: "1A01",
						actions: [
							{ kind: "startNew", time: 0, ...cells },
							{ kind: "stop", location: "Alpha", depart: 60 },
							{ kind: "stop", location: "Beta", arrive: 120 },
						],
					},
				],
				"1A01",
			),
		).toEqual(["Alpha", "Alpha", "Beta"]);
	});

	it("follows a train back when the service that takes it over does not say where it is", () => {
		const { services } = twoServiceTimetable();
		expect(placesOf(services, "2B01")).toEqual([
			"Barton",
			"Ashfield",
			{ gx: 5, gy: 0 },
		]);
	});

	it("reads the first stop of a train taken over elsewhere as an arrival", () => {
		const services: Service[] = [
			{
				ref: "1A01",
				actions: [
					{ kind: "startNew", time: 0, ...cells },
					{ kind: "stop", location: "Alpha", arrive: 60, depart: 60 },
					{ kind: "finishNewService", time: 120, nextRef: "2B01" },
				],
			},
			{
				ref: "2B01",
				actions: [
					{ kind: "startNewService", time: 120, fromRef: "1A01" },
					{ kind: "stop", location: "Beta", arrive: 180 },
					{ kind: "finishRemainHere" },
				],
			},
		];
		expect(placesOf(services, "2B01")).toEqual(["Alpha", "Beta", "Beta"]);
		expect(eventsOf(services, "2B01")[1]?.stopTimes).toEqual({
			arrive: 180,
			depart: null,
		});
	});

	it("takes the first stop a train leaves over the cell the service before began at", () => {
		const services: Service[] = [
			{
				ref: "1A01",
				actions: [
					{ kind: "startNew", time: 0, ...cells },
					{ kind: "finishNewService", time: 120, nextRef: "2B01" },
				],
			},
			{
				ref: "2B01",
				actions: [
					{ kind: "startNewService", time: 120, fromRef: "1A01" },
					{ kind: "stop", location: "Alpha", depart: 180 },
					{ kind: "stop", location: "Beta", arrive: 240 },
				],
			},
		];
		expect(placesOf(services, "2B01")).toEqual(["Alpha", "Alpha", "Beta"]);
	});

	it("finds a divided portion where its train divided, not where that ended", () => {
		const parent: Action[] = [
			{ kind: "startNew", time: 0, ...cells },
			{ kind: "stop", location: "Alpha", arrive: 60, depart: 60 },
			{ kind: "rearSplit", time: 120, newRef: "2B02" },
			{ kind: "stop", location: "Beta", arrive: 180 },
			{ kind: "finishRemainHere" },
		];
		const services: Service[] = [
			{
				ref: "2B02",
				actions: [
					{ kind: "startFromSplit", time: 120, fromRef: "1A01" },
					{ kind: "finishRemainHere" },
				],
			},
			{ ref: "1A01", actions: parent },
		];
		expect(placesOf(services, "2B02")).toEqual(["Alpha", "Alpha"]);
	});

	it("gives no place to services that only take over from each other", () => {
		const loop = (ref: string, other: string): Service => ({
			ref,
			actions: [
				{ kind: "startNewService", time: 0, fromRef: other },
				{ kind: "finishNewService", time: 0, nextRef: other },
			],
		});
		const services = [loop("1A01", "1A02"), loop("1A02", "1A01")];
		expect(placesOf(services, "1A01")).toEqual([null, null]);
		expect(placesOf([loop("1A01", "gone")], "1A01")).toEqual([null, null]);
	});
});
