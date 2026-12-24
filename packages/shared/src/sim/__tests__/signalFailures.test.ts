import { describe, expect, it } from "vitest";
import { defined } from "../../railway/__tests__/test-helpers";
import type { Map_ } from "../../railway/map/map";
import type { Cell, Service } from "../../railway/timetable/types";
import { SIM_DT } from "../clock";
import { createEngine, type Engine } from "../engine";
import { nodeAt } from "../graph";
import { parseEngineSnapshot } from "../snapshot";
import type { RouteKind } from "../types";
import { applyViewChanges } from "../view";
import {
	addTrain,
	cell,
	line,
	nameCells,
	service,
	signalledLoop,
	t,
	timetable,
} from "./fixtures";
import { checkEveryCall } from "./invariants";

const NEVER = 1e15;
const always = (oneIn: number) => ({
	minor: oneIn,
	moderate: oneIn,
	major: oneIn,
});

interface Setup {
	signal?: number;
	points?: number;
	seed?: number;
	services?: Service[];
}

/** why: one in one always fails, and one in `NEVER` does not, so no test rests on a lucky seed. */
function engineWith(
	map: Map_,
	{ signal = NEVER, points = NEVER, seed = 0, services = [] }: Setup = {},
): Engine {
	const engine = checkEveryCall(
		createEngine({
			map,
			timetable: timetable(services),
			seed,
			chances: { signal: always(signal), points: always(points) },
		}),
	);
	engine.handle({ type: "setFailureMode", mode: "major" });
	return engine;
}

/** Signals for rightward running at 2, 4, 6 and 8, exit at 10. */
const fourSignals = () => line("X->->->->-X", {}, { oneWay: true });

const nodeOn = (engine: Engine, at: Cell) =>
	defined(nodeAt(engine.graph, at) ?? undefined, "node");
const failedAt = (engine: Engine) =>
	engine.state.failures.map(
		(f) => defined(engine.graph.nodes[f.node], "failed node").cell,
	);
const route = (
	engine: Engine,
	from: number,
	to: number,
	kind: RouteKind = "preferred",
) =>
	engine.handle({
		type: "setRoute",
		from: cell(from),
		to: cell(to),
		kind,
		via: [],
	});
const breakAt = (engine: Engine, at: Cell, minutes = 60) =>
	engine.state.failures.push({
		node: nodeOn(engine, at),
		failedAt: engine.state.time,
		repairAt: engine.state.time + minutes * 60,
	});
const aspects = (engine: Engine) => engine.view().signals.map((s) => s.aspect);
const closeAll = (engine: Engine) => {
	for (const { id } of [...engine.state.messages])
		engine.handle({ type: "acknowledge", id });
};
const run = (engine: Engine) => engine.handle({ type: "run" });

describe("signals that fail as a route is set", () => {
	it("stop the route and say so", () => {
		const engine = engineWith(fourSignals(), { signal: 1 });
		const message =
			"Signal at (2, 0) failed when changing aspect. Trains can only pass under signaller control.";
		expect(route(engine, 2, 4)).toEqual({
			ok: false,
			message,
			announced: true,
		});
		expect(engine.state).toMatchObject({ routes: [], pending: null });
		expect(engine.drainLog().at(-1)).toMatchObject({
			level: "warning",
			text: "06:00:00 WARNING: Signal failed at (2, 0)",
			screen: "06:00:00: Signal failed at (2, 0)",
		});
		expect(engine.state.messages.map((m) => m.text)).toEqual([message]);
	});

	it.each<[string, number, number, RouteKind, number[]]>([
		["a route to a signal rolls for all along it", 2, 8, "preferred", [6]],
		["one to an exit leaves out the last", 2, 10, "preferred", [6]],
		["one to plain track leaves out the last", 1, 7, "unrestricted", [4]],
		["the last alone does not roll", 8, 10, "preferred", []],
	])("%s, the furthest first", (_, from, to, kind, expected) => {
		const engine = engineWith(fourSignals(), { signal: 1 });
		expect(route(engine, from, to, kind).ok).toBe(expected.length === 0);
		expect(failedAt(engine)).toEqual(expected.map((gx) => cell(gx)));
	});

	it("roll one by one towards the start until one fails", () => {
		const seen = new Set(
			Array.from({ length: 80 }, (_, seed) => {
				const engine = engineWith(fourSignals(), { signal: 2, seed });
				route(engine, 2, 8);
				return JSON.stringify(failedAt(engine).map((at) => at.gx));
			}),
		);
		expect([...seen].sort()).toEqual(["[2]", "[4]", "[6]", "[]"]);
	});

	it("roll before the points, which then do not", () => {
		const both = engineWith(signalledLoop(), { signal: 1, points: 1 });
		const to = { type: "setRoute", from: cell(1), kind: "preferred" } as const;
		const viaLoop = { ...to, to: cell(4, 1), via: [] };
		both.handle(viaLoop);
		expect(failedAt(both)).toEqual([cell(1)]);
		const pointsOnly = engineWith(signalledLoop(), { points: 1 });
		pointsOnly.handle(viaLoop);
		expect(failedAt(pointsOnly)).toEqual([cell(2)]);
	});

	it("can be ground signals", () => {
		const engine = engineWith(line("X-s->-X"), { signal: 1 });
		route(engine, 2, 4);
		expect(failedAt(engine)).toEqual([cell(2)]);
	});

	it("do not roll for a refused route, for all automatic routes, or while off", () => {
		const engine = engineWith(fourSignals(), { signal: 1 });
		const before = [...engine.state.random];
		expect(route(engine, 4, 2).ok).toBe(false);
		expect(engine.handle({ type: "setAllAutoRoutes" }).ok).toBe(true);
		engine.handle({ type: "cancelRoute", at: cell(2) });
		engine.handle({ type: "setFailureMode", mode: "none" });
		expect(route(engine, 2, 4)).toEqual({ ok: true });
		expect(engine.state.random).toEqual(before);
	});
});

describe("a failed signal", () => {
	it("stays red in a route set through it, and shows as any red to the one behind", () => {
		const engine = engineWith(fourSignals(), { signal: 1 });
		breakAt(engine, cell(6));
		breakAt(engine, cell(2));
		breakAt(engine, cell(4));
		expect(route(engine, 2, 8)).toEqual({ ok: true });
		expect(route(engine, 8, 10)).toEqual({ ok: true });
		expect(aspects(engine)).toEqual([0, 0, 0, 3]);
		for (const failure of engine.state.failures.slice(1))
			failure.repairAt = engine.state.time;
		run(engine);
		for (let i = 0; i < 2; i++) {
			engine.advance(SIM_DT);
			closeAll(engine);
		}
		expect(aspects(engine)).toEqual([2, 1, 0, 3]);
	});

	it("reaches the page though it was red already, and again once repaired", () => {
		const engine = engineWith(fourSignals());
		let view = engine.view();
		breakAt(engine, cell(4), 1);
		const drain = () => {
			view = applyViewChanges(view, engine.drainChanges());
			expect(view).toEqual(engine.view());
			return view.signals.map((s) => s.failed);
		};
		expect(drain()).toEqual([false, true, false, false]);
		run(engine);
		engine.advance(120);
		expect(drain()).toEqual([false, false, false, false]);
		expect(engine.state.messages.map((m) => m.text)).toEqual([
			"Signal at (4, 0) restored to full working order.",
		]);
		expect(engine.drainLog().at(-1)).toMatchObject({
			level: "info",
			text: "06:01:00: Signal at (4, 0) restored to full working order",
		});
	});

	it("is kept in a saved session", () => {
		const engine = engineWith(fourSignals(), { signal: 1 });
		route(engine, 2, 4);
		const snapshot = parseEngineSnapshot(
			JSON.parse(JSON.stringify(engine.snapshot())),
		);
		const open = createEngine({
			map: fourSignals(),
			timetable: timetable([]),
			snapshot,
		});
		expect(open.view().signals.map((s) => s.failed)).toEqual([
			true,
			false,
			false,
			false,
		]);
	});
});

describe("a train at a signal", () => {
	const through = (engine: Engine) => {
		expect(engine.handle({ type: "setAllAutoRoutes" }).ok).toBe(true);
		const train = addTrain(engine, cell(0), cell(1));
		run(engine);
		return train;
	};

	it("may fail it in passing, and it stays red until its repair", () => {
		const engine = engineWith(fourSignals(), { signal: 1 });
		through(engine);
		engine.advance(600);
		expect(failedAt(engine)).toEqual([cell(2)]);
		expect(engine.state.messages.map((m) => m.text)).toEqual([
			"Signal at (2, 0) failed when changing aspect. Trains can only pass under signaller control.",
		]);
		engine.handle({ type: "setFailureMode", mode: "none" });
		closeAll(engine);
		engine.handle({ type: "setFailureMode", mode: "none" });
		engine.advance(400);
		expect(engine.state.trains).toEqual([]);
		expect(aspects(engine)).toEqual([0, 3, 3, 3]);
		defined(engine.state.failures[0], "failure").repairAt = engine.state.time;
		engine.advance(1);
		expect(aspects(engine)).toEqual([3, 3, 3, 3]);
	});

	it("brakes for one that has failed, without a SPAD, and shows as now on an automatic route", () => {
		const engine = engineWith(fourSignals());
		breakAt(engine, cell(6));
		const train = through(engine);
		engine.advance(300);
		expect(train).toMatchObject({
			status: "waiting",
			wait: "signal",
			speed: 0,
		});
		expect(train.segs.at(-1)?.node).toBe(nodeOn(engine, cell(5)));
		expect(engine.state.counters.spads).toBe(0);
		expect(engine.view().actionsDue).toEqual([
			{ headcode: "1A01", due: "now", where: { trainId: train.id } },
		]);
	});

	it("may be sent past a failed one by the signaller, at its usual speed", () => {
		const engine = engineWith(fourSignals());
		breakAt(engine, cell(4));
		const train = through(engine);
		engine.advance(200);
		for (const type of ["takeControl", "passRed"] as const) {
			expect(engine.handle({ type, trainId: train.id })).toMatchObject({
				ok: true,
			});
		}
		let onSignal = 0;
		while (engine.state.trains.length > 0 && engine.state.time < t("06:20")) {
			engine.advance(SIM_DT);
			if (train.segs.some((s) => s.node === nodeOn(engine, cell(4))))
				onSignal = Math.max(onSignal, train.speed * 3.6);
		}
		expect(onSignal).toBeGreaterThan(20);
		expect(engine.state.trains).toEqual([]);
		expect(engine.state.counters.spads).toBe(0);
	});

	it("under signaller control does not fail those it passes", () => {
		const engine = engineWith(fourSignals(), { signal: 1 });
		const train = through(engine);
		engine.handle({ type: "takeControl", trainId: train.id });
		engine.handle({ type: "moveForwards", trainId: train.id });
		engine.advance(600);
		expect(engine.state.trains).toEqual([]);
		expect(engine.state.failures).toEqual([]);
	});

	it("does not fail one it is called on past, even one failed already", () => {
		for (const broken of [false, true]) {
			const map = line("--->-PPPP]");
			nameCells(map, [5, 6, 7, 8], "Bay");
			const bay = (ref: string, rear: number) =>
				service(ref, [
					{
						kind: "startNew",
						time: t("06:00"),
						rear: cell(rear),
						front: cell(rear + 1),
					},
					{ kind: "stop", arrive: t("06:01"), location: "Bay" },
					{ kind: "finishRemainHere" },
				]);
			const engine = engineWith(map, {
				signal: 1,
				services: [bay("1A01", 7), bay("2B02", 0)],
			});
			if (broken) breakAt(engine, cell(3));
			run(engine);
			engine.advance(60);
			expect(engine.handle({ type: "callOn", at: cell(3) })).toEqual({
				ok: true,
			});
			engine.advance(180);
			expect(failedAt(engine)).toEqual(broken ? [cell(3)] : []);
			expect(engine.state.counters).toMatchObject({ spads: 0 });
			const called = engine.state.trains.find((x) => x.headcode === "2B02");
			expect(called?.segs.at(-1)?.node).toBeGreaterThan(
				nodeOn(engine, cell(4)),
			);
		}
	});
});
