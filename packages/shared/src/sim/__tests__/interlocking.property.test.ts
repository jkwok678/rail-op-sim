import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Cell } from "../../railway/timetable/types";
import { propertyTimeout } from "../../testing";
import { cell, engineFor, line, service, t, timetable } from "./fixtures";
import { type Op, runScenario, SimOp, scenarioArb } from "./sim-scenarios";

/**
 * why: `FUZZ_RUNS=5000 pnpm test` searches longer without editing this file.
 * Shared builds without Node's types, so the environment is read by narrowing.
 */
function fuzzRuns(fallback: number): number {
	const proc: unknown = Reflect.get(globalThis, "process");
	if (typeof proc !== "object" || proc === null) return fallback;
	const env: unknown = Reflect.get(proc, "env");
	if (typeof env !== "object" || env === null) return fallback;
	const raw: unknown = Reflect.get(env, "FUZZ_RUNS");
	const runs = typeof raw === "string" ? Number.parseInt(raw, 10) : Number.NaN;
	return Number.isInteger(runs) && runs > 0 ? runs : fallback;
}

const RUNS = fuzzRuns(100);
const TIMEOUT_MS = propertyTimeout(RUNS);

describe("interlocking and safety invariants", () => {
	it(
		"hold under signalling commands, with no SPAD or crash",
		() => {
			fc.assert(
				fc.property(scenarioArb(true), (scenario) => {
					runScenario(scenario, true);
				}),
				{ numRuns: RUNS },
			);
		},
		TIMEOUT_MS,
	);

	it(
		"hold under every command, where only crashed trains may share track",
		() => {
			fc.assert(
				fc.property(scenarioArb(false), (scenario) => {
					runScenario(scenario, false);
				}),
				{ numRuns: RUNS },
			);
		},
		TIMEOUT_MS,
	);
});

describe("with failures on", () => {
	const failing = (safe: boolean) =>
		fc.tuple(scenarioArb(safe, true), fc.nat({ max: 0xffff }));
	const runs = Math.ceil(RUNS / 2);

	it.each([true, false])(
		"every invariant still holds, safe play %s",
		(safe) => {
			fc.assert(
				fc.property(failing(safe), ([scenario, seed]) => {
					runScenario(scenario, safe, seed);
				}),
				{ numRuns: runs },
			);
		},
		TIMEOUT_MS,
	);

	/** why: random play seldom gets trains past several signals, so here they follow each other along automatic ones. */
	it(
		"signals that fail in front of following trains cause no SPAD",
		() => {
			const setAuto = (from: number, to: number) =>
				new SimOp({
					op: "setRoute",
					from: cell(from),
					to: cell(to),
					kind: "auto",
					via: [],
				});
			const wait = (steps: number) => new SimOp({ op: "advance", steps });
			let failedUnderTrain = 0;
			const play = fc.record({
				seed: fc.nat({ max: 0xffff }),
				gaps: fc.array(fc.integer({ min: 15, max: 60 }), {
					minLength: 2,
					maxLength: 2,
				}),
			});
			fc.assert(
				fc.property(play, ({ seed, gaps: [first = 0, second = 0] }) => {
					const played = runScenario(
						{
							fixture: "signals in a row",
							services: [0, first, first + second].map((after, i) =>
								service(`1A0${i + 1}`, [
									{
										kind: "startNew",
										time: t("06:00") + after,
										rear: cell(0),
										front: cell(1),
									},
									{ kind: "finishExit", time: t("06:10"), exits: [cell(13)] },
								]),
							),
							placed: [],
							running: true,
							// why: a route that fails to set is tried again, so trains do get going.
							ops: [1, 2, 3].flatMap(() => [
								setAuto(5, 13),
								wait(6),
								setAuto(3, 5),
								wait(6),
								setAuto(1, 3),
								wait(600),
							]),
						},
						true,
						seed,
					);
					failedUnderTrain += played.signalsFailedUnderTrain;
					expect(played.disrupted).toBe(false);
					expect(played.engine.state.counters.spads).toBe(0);
				}),
				{ numRuns: runs },
			);
			expect(failedUnderTrain).toBeGreaterThan(runs / 5);
		},
		TIMEOUT_MS,
	);

	it(
		"play reaches failures and goes on after them",
		() => {
			const played = fc
				.sample(failing(false), { numRuns: 30, seed: 1 })
				.map(([scenario, seed]) => runScenario(scenario, false, seed));
			const reached = played.filter((p) => p.failures > 0);
			expect(reached.length).toBeGreaterThan(5);
			expect(
				reached.filter((p) => p.stepsAfterFailure > 100).length,
			).toBeGreaterThan(5);
			expect(
				played.filter((p) => p.signalsFailedByRoute > 0).length,
			).toBeGreaterThan(2);
		},
		TIMEOUT_MS,
	);
});

describe("random play", () => {
	it(
		"reaches crossings lowered by hand",
		() => {
			const scenarios = fc.sample(scenarioArb(false), {
				numRuns: 200,
				seed: 1,
			});
			const reached = scenarios.filter(
				(s) => runScenario(s, false).handLowered,
			);
			expect(reached.length).toBeGreaterThan(5);
		},
		TIMEOUT_MS,
	);

	/** why: a run stops proving anything once it is excused, so most must never be. */
	it(
		"mostly keeps signalled trains out of trouble",
		() => {
			const scenarios = fc.sample(scenarioArb(true), { numRuns: 200, seed: 1 });
			const excused = scenarios.filter((s) => runScenario(s, true).disrupted);
			expect(excused.length).toBeLessThan(40);
		},
		TIMEOUT_MS,
	);
});

describe("cases the properties found", () => {
	/** why: entry used to check only for trains, so this service landed on the route and dropped signal 4 in front of 1A01. */
	it("a train due to enter is held while a route is set toward its exit", () => {
		const run = (ref: string, time: string, rear: number, front: number) =>
			service(ref, [
				{
					kind: "startNew",
					time: t(time),
					rear: cell(rear),
					front: cell(front),
				},
				{ kind: "finishExit", time: t(time) + 600, exits: [cell(10)] },
			]);
		const engine = engineFor(
			line("X->-<L>-<-X"),
			timetable([run("1A01", "06:00", 10, 9), run("1A02", "06:01", 0, 1)]),
		);
		engine.handle({ type: "run" });
		engine.handle({
			type: "setRoute",
			from: cell(8),
			to: cell(0),
			kind: "unrestricted",
			via: [],
		});
		engine.advance(70);
		expect(engine.state.counters.spads).toBe(0);
		expect(engine.state.trains.map((train) => train.headcode)).toEqual([
			"1A01",
		]);
	});

	/**
	 * why: 1A01 runs against the signals into the route set for 1A02, which
	 * cancels it as RailOS does, and 1A02 is too close to stop at the signal that
	 * drops in front of it. That SPAD is the railway's rule, not a fault.
	 */
	it("a train cut off by another entering its route from the wrong end may pass the red signal", () => {
		const run = (ref: string, time: string, rear: Cell, front: Cell) =>
			service(ref, [
				{ kind: "startNew", time: t(time), rear, front },
				{ kind: "finishExit", time: t(time) + 600, exits: [cell(4, 3)] },
			]);
		const ops: Op[] = [
			{ op: "advance", steps: 985 },
			{
				op: "setRoute",
				from: cell(2, 3),
				to: cell(4, 3),
				kind: "auto",
				via: [],
			},
			{ op: "advance", steps: 1947 },
			{ op: "setRoute", from: cell(0), to: cell(2, 3), kind: "auto", via: [] },
			{ op: "cancelRoute", at: cell(2, 3), lock: false },
			{ op: "advance", steps: 284 },
		];
		const { engine } = runScenario(
			{
				fixture: "linked line",
				services: [
					run("1A01", "06:02", cell(4, 3), cell(3, 3)),
					run("1A02", "06:05", cell(0), cell(1)),
				],
				placed: [],
				running: true,
				ops: ops.map((op) => new SimOp(op)),
			},
			true,
		);
		expect(engine.state.counters.spads).toBe(1);
	});

	it("a train that no signal let on meets a signalled one head on, both reaching the points in one step", () => {
		const { engine, disrupted } = runScenario(
			{
				fixture: "signalled loop",
				services: [],
				placed: [
					{ rear: cell(6), front: cell(5) },
					{ rear: cell(0), front: cell(1) },
				],
				running: true,
				ops: [
					new SimOp({
						op: "setRoute",
						from: cell(1),
						to: cell(4, 1),
						kind: "auto",
						via: [],
					}),
					new SimOp({ op: "advance", steps: 211 }),
				],
			},
			true,
		);
		expect(engine.state.trains.map((train) => train.status)).toEqual([
			"crashed",
			"crashed",
		]);
		expect(disrupted).toBe(true);
	});

	/** why: the derailment used to be dealt with after the crash and hide it, so the wreck counted as one train on track another held. */
	it("a train derails in the same step as another runs into it", () => {
		const { engine } = runScenario(
			{
				fixture: "signalled loop",
				services: [],
				placed: [
					{ rear: cell(5), front: cell(4) },
					{ rear: cell(4, 1), front: cell(3, 1) },
				],
				running: true,
				ops: [
					new SimOp({
						op: "lockAhead",
						pick: 0,
						to: cell(0),
						kind: "auto",
					}),
				],
			},
			false,
		);
		expect(engine.state.trains.map((train) => train.status)).toEqual([
			"crashed",
			"crashed",
		]);
	});
});
