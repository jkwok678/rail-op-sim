import { describe, expect, it } from "vitest";
import { readStopTimes } from "../stopTimes";
import type { Action } from "../types";

const enter: Action = {
	kind: "startNew",
	time: 0,
	rear: { gx: 1, gy: 0 },
	front: { gx: 2, gy: 0 },
};
const reverse: Action = { kind: "changeDirection", time: 120 };
const stay: Action = { kind: "finishRemainHere" };
const arriving = (location: string, arrive: number): Action => ({
	kind: "stop",
	location,
	arrive,
});
const leaving = (location: string, depart: number): Action => ({
	kind: "stop",
	location,
	depart,
});
const read = (...actions: Action[]) => readStopTimes({ ref: "1A01", actions });

describe("readStopTimes", () => {
	it("reads a second lone time at one place as leaving it, whatever its label", () => {
		expect(
			read(
				enter,
				leaving("Alpha", 60),
				reverse,
				arriving("Alpha", 180),
				arriving("Beta", 240),
				stay,
			),
		).toEqual([
			null,
			{ arrive: 60, depart: null },
			null,
			{ arrive: null, depart: 180 },
			{ arrive: 240, depart: null },
			null,
		]);
	});

	it("reads the first lone time of a train already standing there as leaving", () => {
		const takeOver: Action = {
			kind: "startNewService",
			time: 0,
			fromRef: "1A00",
		};
		expect(read(takeOver, arriving("Alpha", 60), stay)[1]).toEqual({
			arrive: null,
			depart: 60,
		});
	});

	it("reads lone times at different places as arrivals once under way", () => {
		const pass: Action = { kind: "pass", location: "Junction", time: 30 };
		expect(
			read(enter, pass, arriving("Alpha", 60), arriving("Beta", 120), stay),
		).toEqual([
			null,
			null,
			{ arrive: 60, depart: null },
			{ arrive: 120, depart: null },
			null,
		]);
	});

	it("reads the first lone time of a train created at a stop as leaving", () => {
		expect(
			read(enter, arriving("Alpha", 60), arriving("Beta", 120), stay)[1],
		).toEqual({ arrive: null, depart: 60 });
	});

	it("keeps both times of a stop, and forgets the place once the train leaves", () => {
		expect(
			read(
				enter,
				{ kind: "stop", location: "Alpha", arrive: 60, depart: 90 },
				arriving("Alpha", 180),
				{ kind: "pass", location: "Beta", time: 200 },
				arriving("Alpha", 240),
				stay,
			),
		).toEqual([
			null,
			{ arrive: 60, depart: 90 },
			{ arrive: 180, depart: null },
			null,
			{ arrive: 240, depart: null },
			null,
		]);
	});
});
