import { describe, expect, it } from "vitest";
import type { Map_ } from "../../railway/map/map";
import { SIM_DT } from "../clock";
import type { Engine } from "../engine";
import type { RouteKind, Train } from "../types";
import { addTrain, cell, engineFor, line, signalledLoop } from "./fixtures";

/** Signals for rightward running at 2, 4 and 6, and an exit at 8, 300 m from the last. */
const threeSignals = () => line("X->->->-X", {}, { oneWay: true });

const aspectAt = (engine: Engine, gx: number) =>
	engine.view().signals.find((s) => s.gx === gx)?.aspect;

function set(engine: Engine, from: number, to: number, kind: RouteKind) {
	const result = engine.handle({
		type: "setRoute",
		from: cell(from),
		to: cell(to),
		kind,
		via: [],
	});
	expect(result).toEqual({ ok: true });
}

/** Runs a train out by the exit at `exit`, and gives its speed as it left. */
function leave(engine: Engine, train: Train): number {
	for (let i = 0; i < 6000; i++) {
		if (!engine.state.trains.includes(train)) return train.speed;
		engine.advance(SIM_DT);
	}
	throw new Error("the train never left");
}

/** Runs one train from the left, over a route from each signal, and out by the exit. */
function departed({
	map = threeSignals(),
	signals = [2, 4, 6],
	exit = 8,
	lastKind = "auto",
	maxSpeedKmh = 72,
}: {
	map?: Map_;
	signals?: number[];
	exit?: number;
	lastKind?: RouteKind;
	maxSpeedKmh?: number;
} = {}) {
	const engine = engineFor(map);
	const train = addTrain(engine, cell(0), cell(1), { maxSpeedKmh });
	for (const [i, from] of signals.entries()) {
		const to = signals[i + 1];
		set(engine, from, to ?? exit, to === undefined ? lastKind : "auto");
	}
	engine.handle({ type: "run" });
	const speed = leave(engine, train);
	const left = engine.state.time;
	const [departure] = engine.state.departures;
	/** Seconds from the train leaving to the first signal clearing. */
	const first = departure ? departure.clearsAt[0] - left : null;
	return { engine, speed, left, first };
}

/** Advances to `seconds` after the train left, give or take a step. */
function at(engine: Engine, left: number, seconds: number) {
	engine.advance(left + seconds - engine.state.time);
}

describe("signals behind a train that has left the railway", () => {
	it("clears yellow, double yellow, then green as it passes signals outside", () => {
		const { engine, speed, left } = departed();
		expect(speed).toBeCloseTo(20);
		// The last signal is 300 m back, so 900 m more makes the first 1200 m section.
		const showing = (seconds: number) => {
			at(engine, left, seconds);
			return [aspectAt(engine, 4), aspectAt(engine, 6)];
		};
		expect(showing(0)).toEqual([1, 0]);
		expect(showing(44)).toEqual([1, 0]);
		expect(showing(46)).toEqual([2, 1]);
		expect(showing(104)).toEqual([2, 1]);
		expect(showing(106)).toEqual([3, 2]);
		expect(showing(164)).toEqual([3, 2]);
		expect(showing(166)).toEqual([3, 3]);
	});

	it("takes a minute for each step behind a train at 20 km/h or less", () => {
		const { engine, speed, left } = departed({ maxSpeedKmh: 20 });
		expect(speed).toBeCloseTo(20 / 3.6);
		const seen = [59, 61, 119, 121, 179, 181].map((seconds) => {
			at(engine, left, seconds);
			return aspectAt(engine, 6);
		});
		expect(seen).toEqual([0, 1, 1, 2, 2, 3]);
	});

	it("runs the train at least 100 m on when the last signal is far back", () => {
		const { first } = departed({
			map: line("X->--------------X", {}, { oneWay: true }),
			signals: [2],
			exit: 17,
		});
		expect(first).toBeCloseTo(100 / 20);
	});

	it("measures from the last signal when one route passes several", () => {
		const { first } = departed({ signals: [2] });
		expect(first).toBeCloseTo((1200 - 300) / 20);
	});

	it("measures the last section only as far back as the nearest points", () => {
		const { first } = departed({ map: signalledLoop(), signals: [1, 3] });
		expect(first).toBeCloseTo((1200 - 300) / 20);
	});

	it("starts again when another train leaves by the same exit", () => {
		const { engine, left } = departed();
		at(engine, left, 200);
		expect(aspectAt(engine, 6)).toBe(3);
		leave(engine, addTrain(engine, cell(0), cell(1)));
		expect(engine.state.departures).toHaveLength(1);
		expect(aspectAt(engine, 6)).toBe(0);
	});

	it("clears at once behind a train that left by a preferred route", () => {
		const { engine } = departed({ lastKind: "preferred" });
		expect(engine.state.departures).toEqual([]);
		set(engine, 6, 8, "auto");
		engine.advance(1);
		expect(aspectAt(engine, 6)).toBe(3);
	});

	it.each(["auto", "preferred"] as const)(
		"clears at once when the route is cancelled and set again as %s",
		(kind) => {
			const { engine } = departed();
			expect(aspectAt(engine, 6)).toBe(0);
			engine.handle({ type: "cancelRoute", at: cell(6) });
			expect(engine.state.departures).toEqual([]);
			set(engine, 6, 8, kind);
			engine.advance(1);
			expect(aspectAt(engine, 6)).toBe(3);
		},
	);

	it("forgets the train when only part of its route is cancelled", () => {
		const { engine } = departed({ signals: [2] });
		expect(engine.state.departures).toHaveLength(1);
		expect(engine.handle({ type: "cancelRoute", at: cell(3) })).toEqual({
			ok: true,
		});
		expect(engine.state.departures).toEqual([]);
		expect(aspectAt(engine, 6)).toBe(3);
	});
});
