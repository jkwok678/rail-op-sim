import { describe, expect, it } from "vitest";
import { defined } from "../../railway/__tests__/test-helpers";
import { nodeAt, nodeOf } from "../graph";
import {
	addTrain,
	CELL,
	cell,
	crossingLines,
	crossoverPoints,
	engineFor,
	frontCell,
	line,
	linkedLine,
	passingLoop,
	signalledLoop,
} from "./fixtures";

/** Signals at 2 and 5 face right; exits at both ends. */
const twoSignals = () => line("X->-->-X");

const segNodes = (engine: ReturnType<typeof engineFor>, i = 0) =>
	defined(engine.state.routes[i], "routes[i]").segs.map(
		(s) => nodeOf(engine.graph, s.node).cell.gx,
	);

describe("setting routes", () => {
	it("sets a preferred route from a signal up to, not onto, the next one", () => {
		const engine = engineFor(twoSignals());
		const result = engine.handle({
			type: "setRoute",
			via: [],
			from: cell(2),
			to: cell(5),
			kind: "preferred",
		});
		expect(result).toEqual({ ok: true });
		expect(segNodes(engine)).toEqual([2, 3, 4]);
	});

	it("runs a route to an exit onto the exit itself", () => {
		const engine = engineFor(twoSignals());
		engine.handle({
			type: "setRoute",
			via: [],
			from: cell(5),
			to: cell(7),
			kind: "auto",
		});
		expect(segNodes(engine)).toEqual([5, 6, 7]);
	});

	it("starts a route at an exit, heading into the railway", () => {
		const engine = engineFor(twoSignals());
		engine.handle({
			type: "setRoute",
			via: [],
			from: cell(0),
			to: cell(2),
			kind: "preferred",
		});
		expect(segNodes(engine)).toEqual([0, 1]);
	});

	it("will not start a preferred route on plain track", () => {
		const engine = engineFor(twoSignals());
		const result = engine.handle({
			type: "checkRouteStart",
			at: cell(3),
			kind: "preferred",
		});
		expect(result.ok).toBe(false);
	});

	it("runs a preferred route through a signal to an exit", () => {
		const engine = engineFor(twoSignals());
		const result = engine.handle({
			type: "setRoute",
			via: [],
			from: cell(2),
			to: cell(7),
			kind: "preferred",
		});
		expect(result).toEqual({ ok: true });
		expect(segNodes(engine)).toEqual([2, 3, 4, 5, 6, 7]);
	});

	it("will not run a signal route against the way it faces", () => {
		const engine = engineFor(twoSignals());
		const result = engine.handle({
			type: "setRoute",
			via: [],
			from: cell(5),
			to: cell(0),
			kind: "preferred",
		});
		expect(result.ok).toBe(false);
	});

	it("lets an unrestricted route run past signals, either way", () => {
		const engine = engineFor(twoSignals());
		engine.handle({
			type: "setRoute",
			via: [],
			from: cell(6),
			to: cell(1),
			kind: "unrestricted",
		});
		expect(segNodes(engine)).toEqual([6, 5, 4, 3, 2, 1]);
	});

	it("will not let routes share a rail", () => {
		const engine = engineFor(twoSignals());
		engine.handle({
			type: "setRoute",
			via: [],
			from: cell(1),
			to: cell(4),
			kind: "unrestricted",
		});
		const result = engine.handle({
			type: "setRoute",
			via: [],
			from: cell(6),
			to: cell(3),
			kind: "unrestricted",
		});
		expect(result.ok).toBe(false);
	});

	it("refuses an automatic route into buffers", () => {
		const engine = engineFor(line("X->-]"));
		const auto = engine.handle({
			type: "setRoute",
			via: [],
			from: cell(2),
			to: cell(4),
			kind: "auto",
		});
		expect(auto.ok).toBe(false);
		const preferred = engine.handle({
			type: "setRoute",
			via: [],
			from: cell(2),
			to: cell(4),
			kind: "preferred",
		});
		expect(preferred.ok).toBe(true);
	});
});

describe("points", () => {
	it("sets the points a route needs and locks them", () => {
		const engine = engineFor(passingLoop());
		const sw = defined(nodeAt(engine.graph, cell(2)), "switch");
		const main = engine.state.lies[sw];
		engine.handle({
			type: "setRoute",
			via: [],
			from: cell(1),
			to: cell(4, 1),
			kind: "unrestricted",
		});
		expect(engine.state.lies[sw]).not.toBe(main);
		expect(engine.handle({ type: "togglePoints", at: cell(2) }).ok).toBe(false);
	});

	it("throws free points over by hand", () => {
		const engine = engineFor(passingLoop());
		const sw = defined(nodeAt(engine.graph, cell(5)), "switch");
		const before = defined(engine.state.lies[sw], "lies[sw]");
		expect(engine.handle({ type: "togglePoints", at: cell(5) })).toEqual({
			ok: true,
		});
		expect(engine.state.lies[sw]).toBe(1 - before);
		expect(engine.view().points).toHaveLength(2);
	});

	/** Whether the points of the crossover's lower and upper ends lie for the diverging leg. */
	const crossoverLies = (engine: ReturnType<typeof engineFor>) =>
		[cell(2, 0), cell(3, 1)].map((at) => {
			const node = nodeOf(engine.graph, nodeAt(engine.graph, at) ?? -1);
			return node.rails[engine.state.lies[node.id] ?? -1]?.secondary;
		});

	it("throws both ends of a crossover together", () => {
		const engine = engineFor(crossoverPoints());
		expect(crossoverLies(engine)).toEqual([false, false]);
		engine.handle({ type: "togglePoints", at: cell(2, 0) });
		expect(crossoverLies(engine)).toEqual([true, true]);
		engine.handle({ type: "togglePoints", at: cell(3, 1) });
		expect(crossoverLies(engine)).toEqual([false, false]);
	});

	it("throws only the end clicked when the two ends lie differently", () => {
		const engine = engineFor(crossoverPoints());
		engine.handle({ type: "togglePoints", at: cell(2, 0) });
		// A route along the lower line throws its own end back, and leaves the other.
		engine.handle({
			type: "setRoute",
			via: [],
			from: cell(1, 0),
			to: cell(5, 0),
			kind: "preferred",
		});
		engine.handle({ type: "cancelRoute", at: cell(1, 0) });
		expect(crossoverLies(engine)).toEqual([false, true]);
		engine.handle({ type: "togglePoints", at: cell(3, 1) });
		expect(crossoverLies(engine)).toEqual([false, false]);
	});

	it("will not throw a crossover while its other end is locked or occupied", () => {
		const locked = engineFor(crossoverPoints());
		locked.handle({
			type: "setRoute",
			via: [],
			from: cell(1, 1),
			to: cell(5, 1),
			kind: "preferred",
		});
		expect(locked.handle({ type: "togglePoints", at: cell(2, 0) })).toEqual({
			ok: false,
			message: "The other end of that crossover is locked by a route.",
		});
		const occupied = engineFor(crossoverPoints());
		addTrain(occupied, cell(2, 1), cell(3, 1));
		expect(occupied.handle({ type: "togglePoints", at: cell(2, 0) })).toEqual({
			ok: false,
			message: "A train is on the other end of that crossover.",
		});
	});

	it("does not take the two ends of a loop for a crossover", () => {
		const engine = engineFor(passingLoop());
		const before = [...engine.state.lies];
		engine.handle({ type: "togglePoints", at: cell(2) });
		const moved = engine.state.lies.filter((lie, i) => lie !== before[i]);
		expect(moved).toHaveLength(1);
	});

	it("takes the loop for a preferred route when the main line is held", () => {
		const engine = engineFor(passingLoop());
		engine.handle({
			type: "setRoute",
			via: [],
			from: cell(3),
			to: cell(4),
			kind: "unrestricted",
		});
		const result = engine.handle({
			type: "setRoute",
			via: [],
			from: cell(0),
			to: cell(7),
			kind: "preferred",
		});
		expect(result).toEqual({ ok: true });
		const cells = defined(engine.state.routes[1], "routes[1]").segs.map(
			(s) => nodeOf(engine.graph, s.node).cell,
		);
		expect(cells).toContainEqual({ gx: 3, gy: 1 });
	});

	const routeCells = (engine: ReturnType<typeof engineFor>) =>
		defined(engine.state.routes[0], "routes[0]").segs.map(
			(s) => nodeOf(engine.graph, s.node).cell,
		);

	it("runs straight along the main line rather than round a loop as short", () => {
		for (const [from, to, kind] of [
			[cell(0), cell(7), "preferred"],
			[cell(7), cell(0), "preferred"],
			[cell(1), cell(6), "unrestricted"],
			[cell(6), cell(1), "unrestricted"],
		] as const) {
			const engine = engineFor(passingLoop());
			expect(
				engine.handle({ type: "setRoute", from, to, kind, via: [] }),
			).toEqual({
				ok: true,
			});
			expect(routeCells(engine).every((c) => c.gy === 0)).toBe(true);
		}
	});

	it("takes the shorter way in metres, not in cells", () => {
		const map = passingLoop();
		// The main line between the points is made far longer than the loop.
		for (const gx of [3, 4])
			map.getTrackAt(gx * CELL, 0)?.setTrackMainLength(1000);
		const engine = engineFor(map);
		engine.handle({
			type: "setRoute",
			via: [],
			from: cell(0),
			to: cell(7),
			kind: "preferred",
		});
		expect(routeCells(engine)).toContainEqual({ gx: 3, gy: 1 });
	});

	it("runs straight even when that means throwing points lying for the loop", () => {
		const engine = engineFor(passingLoop());
		const sw = defined(nodeAt(engine.graph, cell(2)), "switch");
		const main = engine.state.lies[sw];
		engine.handle({ type: "togglePoints", at: cell(2) });
		engine.handle({
			type: "setRoute",
			via: [],
			from: cell(0),
			to: cell(7),
			kind: "preferred",
		});
		expect(routeCells(engine).every((c) => c.gy === 0)).toBe(true);
		expect(engine.state.lies[sw]).toBe(main);
	});

	it("routes over either leg of facing points, setting them to match", () => {
		const lies: number[] = [];
		for (const [to, via] of [
			[cell(4), { gx: 4, gy: 0 }],
			[cell(4, 1), { gx: 3, gy: 1 }],
		] as const) {
			const engine = engineFor(passingLoop());
			const sw = defined(nodeAt(engine.graph, cell(2)), "switch");
			const result = engine.handle({
				type: "setRoute",
				via: [],
				from: cell(1),
				to,
				kind: "unrestricted",
			});
			expect(result).toEqual({ ok: true });
			expect(routeCells(engine)).toContainEqual(via);
			lies.push(defined(engine.state.lies[sw], "lies[sw]"));
		}
		expect(lies[0]).not.toBe(lies[1]);
	});

	it("throws points lying the other way back for either leg", () => {
		for (const to of [cell(4), cell(4, 1)]) {
			const engine = engineFor(passingLoop());
			const sw = defined(nodeAt(engine.graph, cell(2)), "switch");
			const fresh = engineFor(passingLoop());
			fresh.handle({
				type: "setRoute",
				via: [],
				from: cell(1),
				to,
				kind: "unrestricted",
			});
			const wanted = fresh.state.lies[sw];
			// Start with the points lying the other way.
			if (engine.state.lies[sw] === wanted) {
				engine.handle({ type: "togglePoints", at: cell(2) });
			}
			expect(engine.state.lies[sw]).not.toBe(wanted);
			const result = engine.handle({
				type: "setRoute",
				via: [],
				from: cell(1),
				to,
				kind: "unrestricted",
			});
			expect(result).toEqual({ ok: true });
			expect(engine.state.lies[sw]).toBe(wanted);
		}
	});

	it("sets preferred and auto routes to a signal on either leg", () => {
		for (const kind of ["preferred", "auto"] as const) {
			const lies: number[] = [];
			for (const [to, via] of [
				[cell(3), { gx: 3, gy: 0 }],
				[cell(4, 1), { gx: 3, gy: 1 }],
			] as const) {
				const engine = engineFor(signalledLoop());
				const sw = defined(nodeAt(engine.graph, cell(2)), "switch");
				const result = engine.handle({
					type: "setRoute",
					via: [],
					from: cell(1),
					to,
					kind,
				});
				expect(result).toEqual({ ok: true });
				const cells = routeCells(engine);
				if (to.gy === 1) expect(cells).toContainEqual(via);
				else expect(cells).not.toContainEqual({ gx: 3, gy: 1 });
				lies.push(defined(engine.state.lies[sw], "lies[sw]"));
			}
			expect(lies[0]).not.toBe(lies[1]);
		}
	});

	it("refuses a preferred route over a leg with no preferred direction", () => {
		const to = cell(4, 1);
		const preferred = engineFor(signalledLoop({ loopPreferred: false }));
		expect(
			preferred.handle({
				type: "setRoute",
				via: [],
				from: cell(1),
				to,
				kind: "preferred",
			}).ok,
		).toBe(false);
		const free = engineFor(signalledLoop({ loopPreferred: false }));
		expect(
			free.handle({
				type: "setRoute",
				via: [],
				from: cell(1),
				to,
				kind: "unrestricted",
			}),
		).toEqual({ ok: true });
	});
});

describe("route timing and cancelling", () => {
	it("holds a route pending while it sets, longer when points move", () => {
		const engine = engineFor(passingLoop());
		engine.handle({ type: "run" });
		engine.handle({
			type: "setRoute",
			via: [],
			from: cell(1),
			to: cell(4, 1),
			kind: "unrestricted",
		});
		expect(engine.state.routes).toHaveLength(0);
		expect(engine.view().pendingRoute).not.toBeNull();
		engine.advance(2);
		expect(engine.state.routes).toHaveLength(0);
		engine.advance(0.6);
		expect(engine.state.routes).toHaveLength(1);
		expect(engine.view().pendingRoute).toBeNull();
	});

	it("cancels a whole route", () => {
		const engine = engineFor(twoSignals());
		engine.handle({
			type: "setRoute",
			via: [],
			from: cell(2),
			to: cell(5),
			kind: "preferred",
		});
		expect(engine.handle({ type: "cancelRoute", at: cell(2) })).toEqual({
			ok: true,
		});
		expect(engine.state.routes).toHaveLength(0);
		expect(engine.handle({ type: "cancelRoute", at: cell(2) }).ok).toBe(false);
	});

	it("will not set routes while paused", () => {
		const engine = engineFor(twoSignals());
		engine.handle({ type: "run" });
		engine.handle({ type: "pause" });
		const result = engine.handle({
			type: "setRoute",
			via: [],
			from: cell(2),
			to: cell(5),
			kind: "preferred",
		});
		expect(result.ok).toBe(false);
	});
});

describe("a route with one cell left", () => {
	const routeOf = (
		tokens: string,
		[from, to]: [number, number],
		train: [number, number],
	) => {
		const engine = engineFor(line(tokens));
		engine.handle({ type: "run" });
		engine.handle({
			type: "setRoute",
			via: [],
			from: cell(from),
			to: cell(to),
			kind: "unrestricted",
		});
		engine.advance(1);
		addTrain(engine, cell(train[0]), cell(train[1]));
		return engine;
	};
	/** Runs until the first route is down to one cell, and says whether it is still there a step later. */
	const staysAtOneCell = (engine: ReturnType<typeof engineFor>) => {
		const { id } = defined(engine.state.routes[0], "route");
		const length = () =>
			engine.state.routes.find((r) => r.id === id)?.segs.length ?? 0;
		while (length() > 1) engine.advance(0.1);
		expect(length()).toBe(1);
		engine.advance(0.1);
		return length() === 1;
	};

	it("goes before the train reaches it", () => {
		const engine = routeOf("X--------X", [2, 7], [0, 1]);
		expect(staysAtOneCell(engine)).toBe(false);
		const train = defined(engine.state.trains[0], "train");
		expect(frontCell(engine, train)).toEqual(cell(6));
	});

	it("stays when it leads to a signal", () => {
		const engine = routeOf("X------>-X", [2, 7], [0, 1]);
		expect(staysAtOneCell(engine)).toBe(true);
	});

	it("stays when it is a level crossing, whose barriers would rise in front of the train", () => {
		const engine = routeOf("X-----L--X", [2, 7], [0, 1]);
		// No route may be set to end on a crossing, but a cut can leave one that does.
		expect(engine.handle({ type: "cancelRoute", at: cell(7) })).toEqual({
			ok: true,
		});
		expect(staysAtOneCell(engine)).toBe(true);
	});

	it("stays while another route starts where it ends", () => {
		const engine = routeOf("X--------X", [2, 4], [0, 1]);
		engine.handle({
			type: "setRoute",
			via: [],
			from: cell(5),
			to: cell(8),
			kind: "unrestricted",
		});
		engine.advance(1);
		expect(engine.state.routes).toHaveLength(2);
		expect(staysAtOneCell(engine)).toBe(true);
	});
});

describe("setting every automatic route", () => {
	const setAll = (engine: ReturnType<typeof engineFor>) =>
		engine.handle({ type: "setAllAutoRoutes" });
	const allNodes = (engine: ReturnType<typeof engineFor>) =>
		engine.state.routes.map((r) =>
			r.segs.map((s) => {
				const { gx, gy } = nodeOf(engine.graph, s.node).cell;
				return `${gx},${gy}`;
			}),
		);

	it("sets every plain section, each stopping short of the next signal", () => {
		const engine = engineFor(line("X->-->-X", {}, { oneWay: true }));
		expect(setAll(engine)).toEqual({
			ok: true,
			message: "Set 3 automatic routes.",
		});
		expect(engine.state.routes.every((r) => r.kind === "auto")).toBe(true);
		expect(engine.state.routes.map((_, i) => segNodes(engine, i))).toEqual([
			[0, 1],
			[2, 3, 4],
			[5, 6, 7],
		]);
		expect(engine.state.pending).toBeNull();
	});

	it("clears the signals at once", () => {
		const engine = engineFor(line("X->-->-X", {}, { oneWay: true }));
		setAll(engine);
		const signal = defined(nodeAt(engine.graph, cell(2)), "signal");
		expect(engine.state.aspects[signal]).toBeGreaterThan(0);
	});

	it("leaves a section into buffers alone", () => {
		const engine = engineFor(line("X->-]", {}, { oneWay: true }));
		setAll(engine);
		expect(engine.state.routes.map((_, i) => segNodes(engine, i))).toEqual([
			[0, 1],
		]);
	});

	it("leaves track preferred both ways alone", () => {
		const engine = engineFor(twoSignals());
		expect(setAll(engine).ok).toBe(false);
		expect(engine.state.routes).toHaveLength(0);
	});

	it("leaves a section through points alone", () => {
		const engine = engineFor(passingLoop());
		expect(setAll(engine).ok).toBe(false);
	});

	it("skips a section a route or a train already holds", () => {
		const engine = engineFor(line("X->-->-X", {}, { oneWay: true }));
		engine.handle({
			type: "setRoute",
			via: [],
			from: cell(2),
			to: cell(5),
			kind: "preferred",
		});
		addTrain(engine, cell(6), cell(7));
		expect(setAll(engine)).toEqual({
			ok: true,
			message: "Set 1 automatic route.",
		});
		expect(engine.state.routes.map((r) => r.kind)).toEqual([
			"preferred",
			"auto",
		]);
		expect(segNodes(engine, 1)).toEqual([0, 1]);
	});

	it("says when there is nothing left to set", () => {
		const engine = engineFor(line("X->-->-X", {}, { oneWay: true }));
		setAll(engine);
		expect(setAll(engine)).toEqual({
			ok: false,
			message: "No automatic routes left to set.",
		});
	});

	it("will not set them while paused", () => {
		const engine = engineFor(line("X->-->-X", {}, { oneWay: true }));
		engine.handle({ type: "run" });
		engine.handle({ type: "pause" });
		expect(setAll(engine).ok).toBe(false);
		expect(engine.state.routes).toHaveLength(0);
	});

	it("carries a section on through paired linked tracks", () => {
		const engine = engineFor(linkedLine());
		setAll(engine);
		expect(allNodes(engine)).toEqual([
			["0,0", "1,0"],
			["2,0", "3,0", "4,0", "0,3", "1,3"],
			["2,3", "3,3", "4,3"],
		]);
	});

	it("never ends a section on an unpaired linked track", () => {
		const engine = engineFor(linkedLine({ paired: false }));
		setAll(engine);
		expect(allNodes(engine)).toEqual([
			["0,0", "1,0"],
			["2,3", "3,3", "4,3"],
		]);
	});

	it("leaves a section alone while a train stands beyond the hop", () => {
		const engine = engineFor(linkedLine());
		addTrain(engine, cell(0, 3), cell(1, 3));
		setAll(engine);
		expect(allNodes(engine)).toEqual([
			["0,0", "1,0"],
			["2,3", "3,3", "4,3"],
		]);
	});
});

/** Signals for rightward running at 2, 4, 6 and 8, exit at 10. */
const fourSignals = () => line("X->->->->-X");

describe("routes through intermediate signals", () => {
	for (const kind of ["preferred", "auto"] as const) {
		it(`sets a ${kind} route past a signal, stopping short of the end signal`, () => {
			const engine = engineFor(fourSignals());
			const result = engine.handle({
				type: "setRoute",
				via: [],
				from: cell(2),
				to: cell(6),
				kind,
			});
			expect(result).toEqual({ ok: true });
			expect(segNodes(engine)).toEqual([2, 3, 4, 5]);
		});
	}

	it("refuses a route when the section beyond the middle signal is occupied", () => {
		const engine = engineFor(fourSignals());
		addTrain(engine, cell(4), cell(5));
		const result = engine.handle({
			type: "setRoute",
			via: [],
			from: cell(2),
			to: cell(6),
			kind: "preferred",
		});
		expect(result.ok).toBe(false);
	});

	it("refuses a route when another route holds the section beyond the middle signal", () => {
		const engine = engineFor(fourSignals());
		engine.handle({
			type: "setRoute",
			via: [],
			from: cell(4),
			to: cell(6),
			kind: "preferred",
		});
		const result = engine.handle({
			type: "setRoute",
			via: [],
			from: cell(2),
			to: cell(6),
			kind: "preferred",
		});
		expect(result.ok).toBe(false);
	});

	it("still lets routes be chained signal to signal", () => {
		const engine = engineFor(fourSignals());
		for (const [from, to] of [
			[2, 4],
			[4, 6],
		] as const) {
			const result = engine.handle({
				type: "setRoute",
				via: [],
				from: cell(from),
				to: cell(to),
				kind: "preferred",
			});
			expect(result).toEqual({ ok: true });
		}
		expect(segNodes(engine, 0)).toEqual([2, 3]);
		expect(segNodes(engine, 1)).toEqual([4, 5]);
	});
});

describe("via points", () => {
	const cellsOf = (engine: ReturnType<typeof engineFor>) =>
		defined(engine.state.routes[0], "routes[0]").segs.map(
			(s) => nodeOf(engine.graph, s.node).cell,
		);
	const route = (
		engine: ReturnType<typeof engineFor>,
		via: { gx: number; gy: number }[],
		kind: "preferred" | "unrestricted" = "preferred",
	) =>
		engine.handle({
			type: "setRoute",
			from: cell(0),
			to: cell(7),
			kind,
			via,
		});

	it("keeps to the main line without one", () => {
		const engine = engineFor(passingLoop());
		expect(route(engine, [])).toEqual({ ok: true });
		expect(cellsOf(engine)).not.toContainEqual({ gx: 3, gy: 1 });
	});

	it("steers a route round the loop through a via point", () => {
		const engine = engineFor(passingLoop());
		expect(route(engine, [cell(3, 1)])).toEqual({ ok: true });
		expect(cellsOf(engine)).toEqual([
			cell(0),
			cell(1),
			cell(2),
			cell(3, 1),
			cell(4, 1),
			cell(5),
			cell(6),
			cell(7),
		]);
	});

	it("passes several via points in the order given", () => {
		const engine = engineFor(passingLoop());
		expect(route(engine, [cell(3, 1), cell(4, 1)])).toEqual({ ok: true });
		expect(cellsOf(engine)).toContainEqual(cell(4, 1));
	});

	it("refuses via points that cannot be passed in that order", () => {
		const engine = engineFor(passingLoop());
		const result = route(engine, [cell(4, 1), cell(3, 1)]);
		expect(result).toEqual({
			ok: false,
			message:
				"No route through those via points: it must follow preferred directions through each in turn.",
		});
		expect(engine.state.routes).toHaveLength(0);
	});

	it("refuses via points that would need the train to turn back", () => {
		const engine = engineFor(passingLoop());
		const result = route(engine, [cell(4, 1), cell(1)], "unrestricted");
		expect(result.ok).toBe(false);
		expect(engine.state.routes).toHaveLength(0);
	});

	it.each([
		["the start", cell(0)],
		["the end", cell(7)],
	])("refuses a via point on %s", (_, at) => {
		const engine = engineFor(passingLoop());
		expect(route(engine, [at])).toEqual({
			ok: false,
			message:
				"Each via point must be a different track from the start, the end and each other.",
		});
	});

	it("refuses a via point with no track", () => {
		const engine = engineFor(passingLoop());
		expect(route(engine, [cell(3, 3)])).toEqual({
			ok: false,
			message: "There is no track at that via point.",
		});
	});

	it("refuses a via point behind the start", () => {
		const engine = engineFor(twoSignals());
		const result = engine.handle({
			type: "setRoute",
			from: cell(2),
			to: cell(5),
			kind: "preferred",
			via: [cell(1)],
		});
		expect(result.ok).toBe(false);
	});
});

describe("routes that cross", () => {
	type Line = "across" | "down";
	const lines = {
		across: { from: cell(2, 2), to: cell(6, 2) },
		down: { from: cell(4, 1), to: cell(4, 4) },
	};
	const over = cell(4, 2);
	const setLine = (
		engine: ReturnType<typeof engineFor>,
		name: Line,
		kind: "preferred" | "auto" = "preferred",
	) =>
		expect(
			engine.handle({ type: "setRoute", via: [], kind, ...lines[name] }),
		).toEqual({ ok: true });
	const routeStarts = (engine: ReturnType<typeof engineFor>) =>
		engine.state.routes.map(
			(r) => nodeOf(engine.graph, defined(r.segs[0], "first seg").node).cell,
		);
	const bothSet = (first: Line, second: Line, kind?: "preferred" | "auto") => {
		const engine = engineFor(crossingLines({ flyover: true }));
		setLine(engine, first, kind);
		setLine(engine, second, kind);
		return engine;
	};

	for (const kind of ["preferred", "auto"] as const) {
		it(`leaves the other level's ${kind} route set while a train crosses a flyover`, () => {
			const acrossRuns = bothSet("down", "across", kind);
			addTrain(acrossRuns, cell(0, 2), cell(1, 2));
			acrossRuns.handle({ type: "run" });
			acrossRuns.advance(120);
			expect(acrossRuns.state.trains).toHaveLength(0);
			expect(routeStarts(acrossRuns)).toContainEqual(lines.down.from);

			const downRuns = bothSet("across", "down", kind);
			addTrain(downRuns, cell(4, 0), cell(4, 1));
			downRuns.handle({ type: "run" });
			downRuns.advance(120);
			expect(downRuns.state.trains).toHaveLength(0);
			expect(routeStarts(downRuns)).toContainEqual(lines.across.from);
		});
	}

	it("does not put a signal back to danger in front of a train on the other level", () => {
		const engine = bothSet("across", "down");
		addTrain(engine, cell(4, 0), cell(4, 1));
		engine.handle({ type: "run" });
		// A second behind, so this train is too close to its signal to stop when the first reaches the flyover.
		engine.advance(1);
		addTrain(engine, cell(0, 2), cell(1, 2));
		engine.advance(120);
		expect(engine.state.counters.spads).toBe(0);
		expect(engine.state.trains).toHaveLength(0);
	});

	it("cancels only the route on its own level when a train enters from the wrong end", () => {
		const engine = engineFor(crossingLines({ flyover: true }));
		setLine(engine, "down");
		expect(
			engine.handle({
				type: "setRoute",
				via: [],
				from: cell(2, 2),
				to: cell(5, 2),
				kind: "unrestricted",
			}),
		).toEqual({ ok: true });
		addTrain(engine, cell(6, 2), cell(5, 2));
		engine.handle({ type: "run" });
		engine.advance(120);
		expect(engine.state.trains).toHaveLength(0);
		expect(routeStarts(engine)).toEqual([lines.down.from]);
	});

	it("still cancels a route when a train cuts across it on a level crossover", () => {
		const engine = engineFor(crossingLines());
		setLine(engine, "across");
		addTrain(engine, cell(4, 4), cell(4, 3));
		engine.handle({ type: "run" });
		engine.advance(120);
		expect(engine.state.trains).toHaveLength(0);
		expect(engine.state.routes).toHaveLength(0);
	});

	it("will not cancel a route from a flyover", () => {
		const engine = bothSet("down", "across");
		expect(engine.handle({ type: "cancelRoute", at: over })).toEqual({
			ok: false,
			message:
				"A route cannot be cancelled from a flyover. Cancel it from elsewhere along it.",
		});
		expect(engine.state.routes).toHaveLength(2);
	});

	it("will not cancel from the flyover even with one route left on it", () => {
		const engine = bothSet("down", "across");
		expect(
			engine.handle({ type: "cancelRoute", at: lines.across.from }),
		).toEqual({
			ok: true,
		});
		expect(routeStarts(engine)).toEqual([lines.down.from]);
		expect(engine.handle({ type: "cancelRoute", at: over }).ok).toBe(false);
		expect(engine.handle({ type: "cancelRoute", at: lines.down.from })).toEqual(
			{
				ok: true,
			},
		);
		expect(engine.state.routes).toHaveLength(0);
	});
});
