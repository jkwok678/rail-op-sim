import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { cell, engineFor, line, service, t, timetable } from "./fixtures";
import { runScenario, scenarioArb } from "./sim-scenarios";

const RUNS = 100;
/** why: a failing case shrinks for many seconds, past vitest's default timeout. */
const TIMEOUT_MS = 120_000;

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

describe("known interlocking gaps", () => {
	/**
	 * why: found by the safe property. A service enters at an exit onto the end
	 * of a route set toward that exit, because entry only checks for trains.
	 * The route's signals drop in front of the train already cleared along it.
	 * When entry is fixed this starts passing; drop `fails` and the generator's
	 * `noRouteInto` exclusion in `sim-scenarios.ts`.
	 */
	it.fails("a train entering onto a route set toward its exit causes no SPAD", () => {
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
	});
});
