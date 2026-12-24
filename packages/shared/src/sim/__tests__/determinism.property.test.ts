import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { numRuns } from "../../testing";
import { createEngine, type Engine } from "../engine";
import { parseEngineSnapshot } from "../snapshot";
import {
	advanceSeconds,
	CHANCES,
	commandLogArb,
	frameAdvanceSeconds,
	newEngine,
	play,
	SCENARIOS,
} from "./arbitraries";

const runs = numRuns(60);
/** why: a soak run with a raised `FC_NUM_RUNS` outlasts vitest's default timeout. */
const timeout = Math.max(10_000, runs * 60);

/** why: everything a host can read back from an engine, so "the same" means the same to the signaller and to a save. */
function observe(engine: Engine) {
	return {
		snapshot: engine.snapshot(),
		view: engine.view(),
		timetables: engine.drainTimetables(),
	};
}

/** why: the same path a saved session takes, through text and the schema that guards loading it. */
function saveAndLoad(engine: Engine) {
	return parseEngineSnapshot(JSON.parse(JSON.stringify(engine.snapshot())));
}

describe.each(SCENARIOS)("$name", (scenario) => {
	it(
		"replays a command log to the same session",
		() => {
			fc.assert(
				fc.property(commandLogArb(scenario, frameAdvanceSeconds), (log) => {
					const a = newEngine(scenario);
					const b = newEngine(scenario);
					expect(play(b, log)).toEqual(play(a, log));
					expect(b.drainLog()).toEqual(a.drainLog());
					expect(observe(b)).toEqual(observe(a));
				}),
				{ numRuns: runs },
			);
		},
		timeout,
	);

	it(
		"resumes a session saved at any point and ends as if never stopped",
		() => {
			fc.assert(
				fc.property(
					commandLogArb(scenario, frameAdvanceSeconds).chain((log) =>
						fc.tuple(fc.constant(log), fc.nat({ max: log.length })),
					),
					([log, at]) => {
						const straight = newEngine(scenario);
						const straightResults = play(straight, log);

						const first = newEngine(scenario);
						play(first, log.slice(0, at));
						const saved = saveAndLoad(first);
						const { map, timetable } = scenario.build();
						const resumed = createEngine({
							map,
							timetable,
							snapshot: saved,
							chances: CHANCES,
						});
						// why: a session resumes paused, so the signaller restarts the clock only if it was running.
						// why: set directly, as a message waiting in the save refuses the command.
						resumed.state.run = saved.state.run;
						const resumedResults = play(resumed, log.slice(at));

						const firstCommands = log
							.slice(0, at)
							.filter((s) => s.kind === "command").length;
						expect(resumedResults).toEqual(
							straightResults.slice(firstCommands),
						);
						expect(resumed.snapshot()).toEqual(straight.snapshot());
						expect(resumed.view()).toEqual(straight.view());
					},
				),
				{ numRuns: runs },
			);
		},
		timeout,
	);

	it(
		"saves and loads any reachable session unchanged",
		() => {
			fc.assert(
				fc.property(commandLogArb(scenario, frameAdvanceSeconds), (log) => {
					const engine = newEngine(scenario);
					play(engine, log);
					expect(saveAndLoad(engine)).toEqual(engine.snapshot());
				}),
				{ numRuns: runs },
			);
		},
		timeout,
	);

	it(
		"steps the same however an advance is split",
		() => {
			fc.assert(
				fc.property(
					commandLogArb(scenario),
					advanceSeconds,
					advanceSeconds,
					(log, a, b) => {
						const whole = newEngine(scenario);
						const split = newEngine(scenario);
						play(whole, log);
						play(split, log);
						whole.advance(a + b);
						split.advance(a);
						split.advance(b);
						// why: the carry left over may differ in its last float bits; whether it reaches another step does not.
						const { carry: wholeCarry, ...wholeState } = whole.snapshot().state;
						const { carry: splitCarry, ...splitState } = split.snapshot().state;
						expect(splitCarry).toBeCloseTo(wholeCarry, 9);
						expect(splitState).toEqual(wholeState);
						expect(split.drainLog()).toEqual(whole.drainLog());
					},
				),
				{ numRuns: runs },
			);
		},
		timeout,
	);
});
