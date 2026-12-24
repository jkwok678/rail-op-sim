import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { defined } from "../../railway/__tests__/test-helpers";
import { numRuns } from "../../testing";
import type { Engine } from "../engine";
import type { RouteKind, SimCommand, SimView } from "../types";
import { applyViewChanges } from "../view";
import {
	commandLogArb,
	frameAdvanceSeconds,
	newEngine,
	play,
	SCENARIOS,
	type Scenario,
	type Step,
} from "./arbitraries";
import { cell } from "./fixtures";

const runs = numRuns(100);
/** why: a soak run with a raised `FC_NUM_RUNS` outlasts vitest's default timeout. */
const timeout = Math.max(10_000, runs * 60);

const MOVING = ["counters", "message", "run", "speed", "time", "trains"];

describe.each(SCENARIOS)("$name", (scenario) => {
	it(
		"changes laid over the first view give the engine's view at every step",
		() => {
			fc.assert(
				fc.property(
					// why: a send can cover several steps, so not every step is followed by one.
					commandLogArb(scenario, frameAdvanceSeconds).chain((log) =>
						fc.tuple(
							fc.constant(log),
							fc.array(fc.boolean(), {
								minLength: log.length,
								maxLength: log.length,
							}),
						),
					),
					([log, sends]) => {
						const engine = newEngine(scenario);
						let view = engine.view();
						for (const [i, step] of log.entries()) {
							play(engine, [step]);
							if (!sends[i] && i < log.length - 1) continue;
							view = applyViewChanges(view, engine.drainChanges());
							expect(view).toEqual(engine.view());
						}
					},
				),
				{ numRuns: runs },
			);
		},
		timeout,
	);
});

describe("drainChanges", () => {
	const twoWayLine = defined(
		SCENARIOS.find((s) => s.name === "two-way line"),
		"two-way line",
	);
	const signalledLoop = defined(
		SCENARIOS.find((s) => s.name === "signalled loop"),
		"signalled loop",
	);
	const sent = (engine: Engine) => Object.keys(engine.drainChanges()).sort();
	const command = (cmd: SimCommand): Step => ({ kind: "command", cmd });

	it("sends only what moves while nothing else changes", () => {
		const engine = newEngine(twoWayLine);
		expect(sent(engine)).toEqual(MOVING);
		play(engine, [
			command({ type: "setSpeed", speed: 4 }),
			command({ type: "pause" }),
		]);
		expect(sent(engine)).toEqual(MOVING);
	});

	it("sends a thrown set of points once", () => {
		const engine = newEngine(signalledLoop);
		const at = defined(engine.view().points[0], "points[0]");
		play(engine, [command({ type: "togglePoints", at: cell(at.gx, at.gy) })]);
		expect(sent(engine)).toContain("points");
		expect(sent(engine)).not.toContain("points");
	});

	it("sends failed points again only when the repair time reads differently", () => {
		const engine = newEngine(signalledLoop);
		const at = defined(engine.view().points[0], "points[0]");
		const node = engine.graph.nodes.findIndex(
			(n) => n.cell.gx === at.gx && n.cell.gy === at.gy,
		);
		const { time } = engine.state;
		engine.state.failures.push({
			node,
			failedAt: time,
			repairAt: time + 20 * 60,
		});
		play(engine, [command({ type: "run" })]);
		const seen: unknown[] = [];
		for (let i = 0; i <= 20 * 60; i++) {
			const { failures } = engine.drainChanges();
			if (failures) seen.push(failures);
			engine.advance(1);
		}
		seen.push(engine.drainChanges().failures);
		const failed = (repair: string) => [
			{ gx: at.gx, gy: at.gy, kind: "points", repair },
		];
		expect(seen).toEqual([
			failed("unknown"),
			failed("underHalfHour"),
			failed("underTenMinutes"),
			[],
		]);
	});

	const setRoute = (from: number, to: number, kind: RouteKind): Step =>
		command({
			type: "setRoute",
			from: cell(from),
			to: cell(to),
			kind,
			via: [],
		});

	it("sends a route set in place of another of the same length", () => {
		const engine = newEngine(signalledLoop);
		play(engine, [setRoute(1, 3, "preferred")]);
		const view = applyViewChanges(engine.view(), engine.drainChanges());
		play(engine, [
			command({ type: "cancelRoute", at: cell(1) }),
			setRoute(1, 3, "unrestricted"),
		]);
		const next = applyViewChanges(view, engine.drainChanges());
		expect(next.routes.map((r) => r.kind)).toEqual(["unrestricted"]);
		expect(next).toEqual(engine.view());
	});

	it("sends a route that starts setting once another has set", () => {
		const engine = newEngine(twoWayLine);
		play(engine, [command({ type: "run" }), setRoute(12, 9, "preferred")]);
		const view = applyViewChanges(engine.view(), engine.drainChanges());
		const setting = defined(view.pendingRoute, "pendingRoute");
		play(engine, [
			{ kind: "advance", seconds: 3 },
			setRoute(1, 5, "preferred"),
		]);
		const next = applyViewChanges(view, engine.drainChanges());
		expect(next.pendingRoute?.kind).toBe(setting.kind);
		expect(next.pendingRoute).not.toEqual(setting);
		expect(next).toEqual(engine.view());
	});

	/** why: walks a session one second at a time, so each section's own change is seen apart from the rest. */
	const sectionsThatChange = (
		scenario: Scenario,
		steps: readonly Step[],
		seconds: number,
	): Set<string> => {
		const engine = newEngine(scenario);
		const changed = new Set<string>();
		let view: SimView = engine.view();
		play(engine, steps);
		for (let i = 0; i < seconds; i++) {
			const changes = engine.drainChanges();
			view = applyViewChanges(view, changes);
			expect(view).toEqual(engine.view());
			for (const key of Object.keys(changes)) changed.add(key);
			engine.advance(1);
		}
		return changed;
	};

	/** why: the train behind this lock stops at the red signal, and none enters it from the far end, so it lasts its whole time. */
	it("sends a lock when it is made and again when it is released, and not in between", () => {
		const engine = newEngine(twoWayLine);
		let view = engine.view();
		play(engine, twoWayLine.lockPrelude);
		const sections: (readonly SimView["lockedRoutes"][number][] | null)[] = [];
		for (let i = 0; i < 150; i++) {
			const changes = engine.drainChanges();
			view = applyViewChanges(view, changes);
			expect(view).toEqual(engine.view());
			sections.push(changes.lockedRoutes ?? null);
			engine.advance(1);
		}
		const sent = sections.flatMap((section, i) => (section ? [i] : []));
		expect(sent).toHaveLength(2);
		const [added, released] = sent;
		expect(sections[added ?? -1]).toHaveLength(1);
		expect(sections[released ?? -1]).toEqual([]);
		expect((released ?? 0) - (added ?? 0)).toBeGreaterThanOrEqual(119);
	});

	it("sends a route, its signals and its crossing as a train runs through", () => {
		const changed = sectionsThatChange(
			twoWayLine,
			[
				command({ type: "run" }),
				setRoute(1, 5, "preferred"),
				{ kind: "advance", seconds: 10 },
				setRoute(5, 13, "preferred"),
			],
			400,
		);
		expect([...changed].sort()).toEqual(
			[
				...MOVING,
				"actionsDue",
				"arrivals",
				"levelCrossings",
				"pendingRoute",
				"routes",
				"scoring",
				"signals",
			].sort(),
		);
	});
});
