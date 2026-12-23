import { describe, expect, it } from "vitest";
import { type ShiftResult, shiftService } from "../shiftService";
import { parseSimTime } from "../time";
import type { Action, Service } from "../types";

const at = parseSimTime;
const cell = { gx: 0, gy: 0 };
const otherRef = "2B01";
const nextRef = "3C01";
const fromRef = "9Z99";

const everyKind = (time: number) =>
	({
		startNew: { kind: "startNew", time, rear: cell, front: cell },
		startFromSplit: { kind: "startFromSplit", time, fromRef },
		startNewService: { kind: "startNewService", time, fromRef },
		startNewShuttle: {
			kind: "startNewShuttle",
			time,
			rear: cell,
			front: cell,
			otherRef,
		},
		startShuttle: { kind: "startShuttle", time, fromRef, otherRef },
		startFromShuttle: { kind: "startFromShuttle", time, fromRef },
		stop: {
			kind: "stop",
			location: "Ashfield",
			arrive: time,
			depart: time + 90,
			minDwellSeconds: 30,
		},
		pass: { kind: "pass", time, location: "Barton" },
		changeDirection: { kind: "changeDirection", time },
		frontSplit: { kind: "frontSplit", time, newRef: nextRef },
		rearSplit: { kind: "rearSplit", time, newRef: nextRef },
		joinedBy: { kind: "joinedBy", time, otherRef },
		changeDescription: { kind: "changeDescription", time, description: "x" },
		changeMaxSpeed: { kind: "changeMaxSpeed", time, maxSpeedKmh: 60 },
		finishNewService: { kind: "finishNewService", time, nextRef },
		finishJoin: { kind: "finishJoin", time, otherRef },
		finishToShuttle: { kind: "finishToShuttle", time, nextRef },
		finishRemainHere: { kind: "finishRemainHere" },
		finishExit: { kind: "finishExit", time, exits: [cell] },
		finishShuttleRemainHere: {
			kind: "finishShuttleRemainHere",
			time,
			otherRef,
		},
		finishShuttleNewService: {
			kind: "finishShuttleNewService",
			time,
			nextRef,
			otherRef,
		},
	}) satisfies Record<Action["kind"], Action>;

const service = (...actions: Action[]): Service => ({
	ref: "1A01",
	actions,
	repeat: { intervalMinutes: 30, headcodeIncrement: 1, count: 2 },
});

const pass = (time: string): Action => ({
	kind: "pass",
	time: at(time),
	location: "Barton",
});

function shifted(result: ShiftResult): Service {
	if (!result.ok) throw new Error(`refused at ${result.time}`);
	return result.service;
}

describe("shiftService", () => {
	it("moves the times of every kind of action and nothing else", () => {
		const before = service(...Object.values(everyKind(at("06:00:30"))));
		const after = service(...Object.values(everyKind(at("06:07:30"))));
		expect(shifted(shiftService(before, 7 * 60))).toEqual(after);
	});

	it("gives back the original when moved later, then earlier", () => {
		const before = service(...Object.values(everyKind(at("06:00:30"))));
		const later = shifted(shiftService(before, 600));
		expect(shifted(shiftService(later, -600))).toEqual(before);
	});

	it("leaves a stop's missing time missing", () => {
		const lone = (time: string): Service =>
			service({ kind: "stop", location: "Ashfield", depart: at(time) });
		expect(shifted(shiftService(lone("06:00"), 60))).toStrictEqual(
			lone("06:01"),
		);
	});

	it("moves a time to 00:00 but not below it", () => {
		const early = service(pass("00:10"), pass("00:05"));
		expect(shifted(shiftService(early, -300)).actions).toEqual([
			pass("00:05"),
			pass("00:00"),
		]);
		expect(shiftService(early, -360)).toEqual({ ok: false, time: at("00:05") });
	});

	it("moves a time to the end of 95:59 but not past it", () => {
		const late = service(pass("95:00"), pass("95:58:59"));
		expect(shifted(shiftService(late, 60)).actions).toEqual([
			pass("95:01"),
			pass("95:59:59"),
		]);
		expect(shiftService(late, 120)).toEqual({
			ok: false,
			time: at("95:58:59"),
		});
	});

	it("checks both of a stop's times", () => {
		const stop = service({
			kind: "stop",
			location: "Ashfield",
			arrive: at("95:50"),
			depart: at("95:55"),
		});
		expect(shiftService(stop, 300)).toEqual({ ok: false, time: at("95:55") });
	});
});
