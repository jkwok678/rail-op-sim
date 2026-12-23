import { describe, expect, it } from "vitest";
import { cell, line, nameCells, t } from "../../../../sim/__tests__/fixtures";
import { timetable } from "../../__tests__/fixtures";
import type { Action, Service } from "../../types";
import { checkDirections } from "../directions";

/** why: Alpha, Beta and Gamma in a row, with an exit at the left and buffers at the right. */
const railway = () =>
	line("X-PP-PP-PP]", { 2: "Alpha", 5: "Beta", 8: "Gamma" });

const time = t("08:00");
const create = (rear: number, front: number): Action => ({
	kind: "startNew",
	time,
	rear: cell(rear),
	front: cell(front),
});
const enter = create(0, 1);
const turn: Action = { kind: "changeDirection", time };
const stay: Action = { kind: "finishRemainHere" };
const leave: Action = { kind: "finishExit", time, exits: [cell(0)] };
const call = (location: string): Action => ({
	kind: "stop",
	location,
	arrive: time,
	depart: time,
});
const pass = (location: string): Action => ({ kind: "pass", time, location });
const next = (nextRef: string): Action => ({
	kind: "finishNewService",
	time,
	nextRef,
});
const from = (fromRef: string): Action => ({
	kind: "startNewService",
	time,
	fromRef,
});
const split = (newRef: string): Action => ({ kind: "rearSplit", time, newRef });
const splitFrom = (fromRef: string): Action => ({
	kind: "startFromSplit",
	time,
	fromRef,
});
const run = (ref: string, ...actions: Action[]): Service => ({ ref, actions });

const findings = (services: Service[], map = railway()): string[] =>
	checkDirections(timetable(services), map).map(
		({ check, ref, actionIndex, location }) =>
			`${check} ${ref}[${actionIndex}] ${location}`,
	);

describe("starts facing buffers", () => {
	const intoBuffers = create(8, 9);

	it("reports the start, unless the train changes direction next", () => {
		expect(findings([run("1A01", intoBuffers, stay)])).toEqual([
			"startsFacingBuffers 1A01[0] Gamma",
		]);
		expect(
			findings([run("1A01", intoBuffers, turn, call("Beta"), stay)]),
		).not.toContain("startsFacingBuffers 1A01[0] Gamma");
		expect(findings([run("1A01", create(9, 8), stay)])).toEqual([]);
	});

	it("leaves out a train the signaller drives", () => {
		const start: Action = {
			kind: "startNew",
			time,
			rear: cell(8),
			front: cell(9),
			signallerControl: true,
		};
		expect(findings([run("1A01", start)])).toEqual([]);
	});
});

describe("a change of direction may be missing", () => {
	it("reports the return, unless the train changes direction on the way", () => {
		const there = [enter, call("Alpha"), call("Beta")];
		expect(findings([run("1A01", ...there, pass("Alpha"), leave)])).toEqual([
			"changeMayBeMissing 1A01[3] Alpha",
		]);
		expect(
			findings([run("1A01", ...there, turn, pass("Alpha"), leave)]),
		).toEqual([]);
	});

	it("allows two entries in a row at one place", () => {
		expect(
			findings([run("1A01", enter, call("Alpha"), call("Alpha"), stay)]),
		).toEqual([]);
	});

	it("counts the place where the last change of direction was made", () => {
		expect(
			findings([
				run(
					"1A01",
					enter,
					call("Alpha"),
					call("Beta"),
					turn,
					call("Alpha"),
					call("Beta"),
					stay,
				),
			]),
		).toEqual(["changeMayBeMissing 1A01[5] Beta"]);
	});

	it("counts a named exit the train comes and goes by", () => {
		const map = railway();
		nameCells(map, [0], "Westbound");
		expect(findings([run("1A01", enter, call("Alpha"), leave)], map)).toEqual([
			"changeMayBeMissing 1A01[2] Westbound",
		]);
		expect(
			findings([run("1A01", enter, call("Alpha"), turn, leave)], map),
		).toEqual([]);
	});

	it("follows the train into its next service", () => {
		const out = run("1A01", enter, call("Alpha"), call("Beta"), next("1A02"));
		expect(
			findings([run("1A02", from("1A01"), call("Alpha"), leave), out]),
		).toEqual(["changeMayBeMissing 1A02[1] Alpha"]);
		expect(
			findings([run("1A02", from("1A01"), turn, call("Alpha"), leave), out]),
		).toEqual([]);
	});

	it("follows both trains after a split, and reports what they share once", () => {
		const whole = (...after: Action[]) =>
			run("1A01", enter, call("Alpha"), call("Beta"), split("2A01"), ...after);
		const portion = (...actions: Action[]) =>
			run("2A01", splitFrom("1A01"), ...actions);
		expect(
			findings([
				whole(call("Alpha"), stay),
				portion(turn, call("Alpha"), stay),
			]),
		).toEqual(["changeMayBeMissing 1A01[4] Alpha"]);
		expect(
			findings([
				whole(turn, call("Alpha"), stay),
				portion(call("Alpha"), stay),
			]),
		).toEqual(["changeMayBeMissing 2A01[1] Alpha"]);
		expect(
			findings([
				run(
					"1A01",
					enter,
					call("Alpha"),
					call("Beta"),
					call("Alpha"),
					split("2A01"),
					stay,
				),
				portion(stay),
			]),
		).toEqual(["changeMayBeMissing 1A01[3] Alpha"]);
	});

	it("follows a train into a shuttle, and on to the service that ends it", () => {
		expect(
			findings([
				run("1A01", enter, call("Alpha"), {
					kind: "finishToShuttle",
					time,
					nextRef: "2S01",
				}),
				run(
					"2S01",
					{ kind: "startShuttle", time, fromRef: "1A01", otherRef: "2S01" },
					call("Beta"),
					{
						kind: "finishShuttleNewService",
						time,
						nextRef: "1A02",
						otherRef: "2S01",
					},
				),
				run(
					"1A02",
					{ kind: "startFromShuttle", time, fromRef: "2S01" },
					call("Alpha"),
					leave,
				),
			]),
		).toEqual(["changeMayBeMissing 1A02[1] Alpha"]);
	});

	it("stops when services lead back to each other", () => {
		expect(
			findings([
				run("1A01", enter, call("Alpha"), next("1A02")),
				run("1A02", from("1A01"), call("Beta"), next("1A01")),
			]),
		).toEqual([]);
	});
});

describe("a change of direction may not be needed", () => {
	it("reports it when no place is on both sides", () => {
		expect(
			findings([
				run(
					"1A01",
					enter,
					call("Alpha"),
					call("Beta"),
					turn,
					call("Gamma"),
					stay,
				),
			]),
		).toEqual(["changeMayBeUnneeded 1A01[3] Beta"]);
	});

	it("does not count the place where it happens", () => {
		expect(
			findings([run("1A01", enter, call("Beta"), turn, call("Beta"), leave)]),
		).toEqual(["changeMayBeUnneeded 1A01[2] Beta"]);
	});

	it("counts an exit named like the station the train stands at", () => {
		const map = railway();
		nameCells(map, [0], "Alpha");
		expect(
			findings([run("1A01", enter, call("Alpha"), turn, leave)], map),
		).toEqual([]);
	});

	it("looks no further than the changes on either side", () => {
		expect(
			findings([
				run(
					"1A01",
					enter,
					call("Alpha"),
					call("Beta"),
					turn,
					call("Gamma"),
					turn,
					call("Alpha"),
					stay,
				),
			]),
		).toEqual([
			"changeMayBeUnneeded 1A01[3] Beta",
			"changeMayBeUnneeded 1A01[5] Gamma",
		]);
	});
});
