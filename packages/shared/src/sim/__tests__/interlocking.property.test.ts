import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { cell, engineFor, line, service, t, timetable } from "./fixtures";
import { runScenario, scenarioArb } from "./sim-scenarios";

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
/** why: a run takes up to ~50 ms and a failing case then shrinks for a while, both past vitest's default timeout. */
const TIMEOUT_MS = 60_000 + RUNS * 100;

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

describe("random play", () => {
	it("reaches crossings lowered by hand", () => {
		const scenarios = fc.sample(scenarioArb(false), { numRuns: 200, seed: 1 });
		const reached = scenarios.filter((s) => runScenario(s, false).handLowered);
		expect(reached.length).toBeGreaterThan(5);
	}, 30_000);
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
});
