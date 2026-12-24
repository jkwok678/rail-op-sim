import { describe, expect, it } from "vitest";
import { defined } from "../../railway/__tests__/test-helpers";
import type { Map_ } from "../../railway/map/map";
import type { Cell } from "../../railway/timetable/types";
import { SIM_DT } from "../clock";
import { DISRUPTION_LEVELS, type RepairBand } from "../disruptions";
import { createEngine, type Engine } from "../engine";
import { repairBand } from "../failures";
import { nodeAt } from "../graph";
import { parseEngineSnapshot } from "../snapshot";
import {
	addTrain,
	cell,
	crossoverPoints,
	passingLoop,
	signalledLoop,
	t,
	timetable,
} from "./fixtures";
import { checkEveryCall } from "./invariants";

const START = t("06:00");
const NEVER = 1e15;

/** why: one in one always fails, and one in `NEVER` does not, so no test rests on a lucky seed. */
function failing(map: Map_, oneIn = 1, seed = 0): Engine {
	const engine = checkEveryCall(
		createEngine({
			map,
			timetable: timetable([]),
			seed,
			chances: {
				points: { minor: oneIn, moderate: oneIn, major: oneIn },
				signal: { minor: NEVER, moderate: NEVER, major: NEVER },
			},
		}),
	);
	engine.handle({ type: "setFailureMode", mode: "major" });
	return engine;
}

const nodeOn = (engine: Engine, at: Cell) =>
	defined(nodeAt(engine.graph, at) ?? undefined, "node");
const lie = (engine: Engine, at: Cell) => engine.state.lies[nodeOn(engine, at)];
const failedCells = (engine: Engine) =>
	engine.state.failures.map(
		(f) => defined(engine.graph.nodes[f.node], "failed node").cell,
	);
const toggle = (engine: Engine, at: Cell) =>
	engine.handle({ type: "togglePoints", at });
const route = (engine: Engine, from: Cell, to: Cell, via: Cell[] = []) =>
	engine.handle({ type: "setRoute", from, to, kind: "preferred", via });
const closeAll = (engine: Engine) => {
	for (const { id } of [...engine.state.messages])
		engine.handle({ type: "acknowledge", id });
};
const breakAt = (engine: Engine, at: Cell, minutes = 60) =>
	engine.state.failures.push({
		node: nodeOn(engine, at),
		failedAt: engine.state.time,
		repairAt: engine.state.time + minutes * 60,
	});

describe("points that fail as a route is set", () => {
	const loopRoute = (engine: Engine) =>
		route(engine, cell(0), cell(7), [cell(3, 1)]);

	it("stay as they lie, stop the route and say so", () => {
		const engine = failing(passingLoop());
		const before = [...engine.state.lies];
		expect(loopRoute(engine)).toEqual({
			ok: false,
			message: "Points at (2, 0) failed during route setting.",
			announced: true,
		});
		expect(failedCells(engine)).toEqual([cell(2)]);
		expect(engine.state.lies).toEqual(before);
		expect(engine.state).toMatchObject({ routes: [], pending: null });
		expect(engine.drainLog().at(-1)).toMatchObject({
			level: "warning",
			text: "06:00:00 WARNING: Points failed at (2, 0)",
			screen: "06:00:00: Points failed at (2, 0)",
		});
		expect(engine.state.messages.map((m) => m.text)).toEqual([
			"Points at (2, 0) failed during route setting.",
		]);
	});

	it("roll in order along the route until one fails", () => {
		const second = Array.from({ length: 50 }, (_, seed) => {
			const engine = failing(passingLoop(), 2, seed);
			loopRoute(engine);
			return failedCells(engine);
		});
		expect(second).toContainEqual([cell(2)]);
		expect(second).toContainEqual([cell(5)]);
		expect(second).toContainEqual([]);
		expect(second.every((cells) => cells.length < 2)).toBe(true);
	});

	it("do not roll when they already lie the right way", () => {
		const engine = failing(passingLoop());
		const before = [...engine.state.random];
		expect(route(engine, cell(0), cell(7))).toEqual({ ok: true });
		expect(engine.state.random).toEqual(before);
	});
});

describe("a route over failed points", () => {
	it("may use them as they lie, or goes another way", () => {
		const engine = failing(passingLoop(), NEVER);
		toggle(engine, cell(2));
		breakAt(engine, cell(2));
		expect(route(engine, cell(0), cell(7))).toEqual({ ok: true });
		expect(engine.state.routes[0]?.segs.map((s) => s.node)).toContain(
			nodeOn(engine, cell(3, 1)),
		);
	});

	it("is refused when it needs them the other way", () => {
		const engine = failing(passingLoop(), NEVER);
		breakAt(engine, cell(2));
		const refusal = {
			ok: false,
			message: "Points on that route have failed.",
		};
		expect(route(engine, cell(0), cell(7), [cell(3, 1)])).toEqual(refusal);
	});

	it("gives another reason when that is what stops it", () => {
		const engine = failing(passingLoop(), NEVER);
		breakAt(engine, cell(2));
		addTrain(engine, cell(3), cell(4));
		expect(route(engine, cell(0), cell(7))).toMatchObject({
			ok: false,
			message: expect.stringContaining("have failed"),
		});
		engine.state.failures.length = 0;
		breakAt(engine, cell(5));
		addTrain(engine, cell(3, 1), cell(4, 1));
		expect(route(engine, cell(0), cell(7))).toMatchObject({
			ok: false,
			message: expect.not.stringContaining("failed"),
		});
	});
});

describe("points that fail by hand", () => {
	it("refuse to change until they are repaired", () => {
		const engine = failing(passingLoop());
		const before = [...engine.state.lies];
		expect(toggle(engine, cell(2))).toEqual({
			ok: false,
			message: "Points at (2, 0) failed during an attempt to change manually.",
			announced: true,
		});
		closeAll(engine);
		expect(toggle(engine, cell(2))).toEqual({
			ok: false,
			message: "Points failed, unable to change.",
		});
		expect(engine.state.lies).toEqual(before);
	});

	const ENDS = [cell(2), cell(3, 1)] as const;

	it("neither end of a crossover moves if either fails, and both may", () => {
		const seen = new Set<string>();
		for (let seed = 0; seed < 50; seed++) {
			const engine = failing(crossoverPoints(), 2, seed);
			const before = [...engine.state.lies];
			toggle(engine, ENDS[0]);
			const failed = failedCells(engine);
			seen.add(JSON.stringify(failed));
			expect(engine.state.messages).toHaveLength(failed.length);
			if (failed.length > 0) expect(engine.state.lies).toEqual(before);
			else
				for (const at of ENDS)
					expect(lie(engine, at)).not.toBe(before[nodeOn(engine, at)]);
		}
		expect([...seen].sort()).toEqual(
			[[], [ENDS[0]], [ENDS[1]], [...ENDS]]
				.map((cells) => JSON.stringify(cells))
				.sort(),
		);
	});

	it("only the end clicked moves when the other had already failed", () => {
		const engine = failing(crossoverPoints(), NEVER);
		breakAt(engine, ENDS[1]);
		const before = ENDS.map((at) => lie(engine, at));
		expect(toggle(engine, ENDS[0])).toEqual({ ok: true });
		expect(ENDS.map((at) => lie(engine, at))).toEqual([
			1 - defined(before[0], "lie"),
			before[1],
		]);
	});

	it("a click refused for another reason rolls for nothing", () => {
		const engine = failing(passingLoop());
		addTrain(engine, cell(1), cell(2));
		const before = [...engine.state.random];
		expect(toggle(engine, cell(2)).ok).toBe(false);
		engine.handle({ type: "run" });
		engine.handle({ type: "pause" });
		expect(toggle(engine, cell(5)).ok).toBe(false);
		expect(engine.state.random).toEqual(before);
		expect(engine.state.failures).toEqual([]);
	});
});

describe("a repair", () => {
	it("comes after 10 to 179 whole minutes", () => {
		for (let seed = 0; seed < 50; seed++) {
			const engine = failing(passingLoop(), 1, seed);
			toggle(engine, cell(2));
			const { failedAt, repairAt } = defined(engine.state.failures[0], "one");
			const minutes = (repairAt - failedAt) / 60;
			expect(failedAt).toBe(START);
			expect(Number.isInteger(minutes)).toBe(true);
			expect(minutes).toBeGreaterThanOrEqual(10);
			expect(minutes).toBeLessThanOrEqual(179);
		}
	});

	it("is told one at a time, each stopping the clock, and the points work again", () => {
		const engine = failing(passingLoop(), NEVER);
		breakAt(engine, cell(2), 1);
		breakAt(engine, cell(5), 1);
		engine.handle({ type: "run" });
		engine.advance(300);
		const stopped = engine.state.time;
		expect(Math.abs(stopped - START - 60)).toBeLessThan(SIM_DT * 1.5);
		expect(engine.state.messages.map((m) => m.text)).toEqual([
			"Points at (2, 0) restored to full working order.",
		]);
		expect(engine.drainLog().at(-1)).toMatchObject({
			level: "info",
			text: "06:01:00: Points at (2, 0) restored to full working order",
			screen: "06:01:00: Points at (2, 0) restored to full working order",
		});
		expect(toggle(engine, cell(2)).ok).toBe(false);
		closeAll(engine);
		expect(toggle(engine, cell(2))).toEqual({ ok: true });
		engine.advance(300);
		expect(engine.state.time).toBeCloseTo(stopped + SIM_DT);
		expect(engine.state.failures).toEqual([]);
	});
});

describe("how long a repair will take", () => {
	it.each<[string, number, number, RepairBand]>([
		["at once", 0, 10, "unknown"],
		["at 5 minutes", 5, 5, "unknown"],
		["at 5 minutes, with hours left", 5, 170, "unknown"],
		["just after 5 minutes", 5.1, 4.9, "underTenMinutes"],
		["with 10 left", 6, 10, "underTenMinutes"],
		["with over 10 left", 6, 10.1, "underHalfHour"],
		["with 30 left", 6, 30, "underHalfHour"],
		["with over 30 left", 6, 30.1, "underHour"],
		["with 60 left", 6, 60, "underHour"],
		["with over 60 left", 6, 60.1, "underTwoHours"],
		["with 120 left", 6, 120, "underTwoHours"],
		["with over 120 left", 6, 120.1, "overTwoHours"],
	])("%s", (_when, since, left, band) => {
		const failure = { node: 0, failedAt: 0, repairAt: (since + left) * 60 };
		expect(repairBand(failure, since * 60)).toBe(band);
	});
});

describe("a train over failed points", () => {
	/** why: failed as it lies and set by hand, so the only thing under test is the speed. */
	const cross = (at: Cell, over: Cell, diverging: boolean) => {
		const engine = failing(signalledLoop(), NEVER);
		if (diverging) {
			toggle(engine, cell(2));
			toggle(engine, cell(6));
		}
		breakAt(engine, over);
		expect(route(engine, cell(1), cell(8))).toEqual({ ok: true });
		const train = addTrain(engine, cell(0), at);
		const node = nodeOn(engine, over);
		engine.handle({ type: "run" });
		let fastest = 0;
		let onPoints = 0;
		while (engine.state.trains.length > 0 && engine.state.time < START + 900) {
			const wasOn = train.segs.some((s) => s.node === node);
			engine.advance(SIM_DT);
			fastest = Math.max(fastest, train.speed);
			// why: the step that reaches the points is still braking for them.
			if (!wasOn) continue;
			onPoints = Math.max(onPoints, train.speed);
		}
		expect(engine.state.trains).toEqual([]);
		return { fastest: fastest * 3.6, onPoints: onPoints * 3.6 };
	};

	it.each([false, true])(
		"keeps to 10 km/h on either leg, diverging %s",
		(diverging) => {
			const { fastest, onPoints } = cross(cell(1), cell(6), diverging);
			expect(onPoints).toBeLessThanOrEqual(10 + 1e-6);
			expect(onPoints).toBeGreaterThan(9);
			expect(fastest).toBeGreaterThan(20);
		},
	);
});

describe("the failure setting", () => {
	it("is logged in RailOS's words, once for each change", () => {
		const engine = createEngine({
			map: passingLoop(),
			timetable: timetable([]),
		});
		for (const level of [...DISRUPTION_LEVELS, "major", "none"] as const) {
			expect(engine.handle({ type: "setFailureMode", mode: level })).toEqual({
				ok: true,
			});
		}
		expect(engine.drainLog().map((l) => l.text)).toEqual([
			"06:00:00: Minor random failures selected",
			"06:00:00: Moderate random failures selected",
			"06:00:00: Major random failures selected",
			"06:00:00: No random failures selected",
		]);
	});

	it("draws nothing while off, however often points move", () => {
		const engine = failing(passingLoop());
		engine.handle({ type: "setFailureMode", mode: "none" });
		const before = [...engine.state.random];
		for (let i = 0; i < 20; i++)
			expect(toggle(engine, cell(2))).toEqual({ ok: true });
		expect(route(engine, cell(0), cell(7), [cell(3, 1)])).toEqual({ ok: true });
		expect(engine.state.random).toEqual(before);
	});
});

describe("a saved session", () => {
	it("keeps its failures, and is refused when one is on track that cannot fail", () => {
		const engine = failing(passingLoop());
		toggle(engine, cell(2));
		const saved = parseEngineSnapshot(
			JSON.parse(JSON.stringify(engine.snapshot())),
		);
		const open = () =>
			createEngine({
				map: passingLoop(),
				timetable: timetable([]),
				snapshot: saved,
			});
		expect(open().state).toMatchObject({
			failureMode: "major",
			failures: engine.state.failures,
		});
		const failure = defined(saved.state.failures[0], "failure");
		for (const node of [nodeOn(engine, cell(0)), 999]) {
			failure.node = node;
			expect(open).toThrow("different railway");
		}
	});
});
