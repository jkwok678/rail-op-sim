import { describe, expect, it } from "vitest";
import { defined } from "../../railway/__tests__/test-helpers";
import type { Map_ } from "../../railway/map/map";
import { nodeOf } from "../graph";
import type { RouteKind } from "../types";
import { applyViewChanges } from "../view";
import {
	addTrain,
	cell,
	engineFor,
	frontCell,
	line,
	passingLoop,
	runFor,
	signalledLoop,
} from "./fixtures";

type Engine = ReturnType<typeof engineFor>;

const setRoute = (
	engine: Engine,
	from: number,
	to: number,
	kind: RouteKind,
): void => {
	const result = engine.handle({
		type: "setRoute",
		via: [],
		from: cell(from),
		to: cell(to),
		kind,
	});
	expect(result).toEqual({ ok: true });
};

const cancelAt = (engine: Engine, gx: number) =>
	engine.handle({ type: "cancelRoute", at: cell(gx) });

const routeCells = (engine: Engine): number[][] =>
	engine.state.routes.map((r) =>
		r.segs.map((s) => nodeOf(engine.graph, s.node).cell.gx),
	);

const range = (from: number, to: number): number[] =>
	Array.from({ length: to - from + 1 }, (_, i) => from + i);

const aspectAt = (engine: Engine, gx: number) =>
	engine.view().signals.find((s) => s.gx === gx)?.aspect;

/**
 * Signals at 1, 7 and 13 face right and the exits are at 0 and 15, so a route
 * from 1 to the exit covers 1 to 15.
 */
const THREE_SIGNALS = "X>----->----->-X";

describe("cutting a route with Cancel armed", () => {
	interface Row {
		name: string;
		map?: () => Map_;
		kind: RouteKind;
		from: number;
		to: number;
		click: number;
		/** The routes left, or the message the click is refused with. */
		left: number[][] | string;
		/** Signals that must show red afterwards. */
		red?: number[];
	}
	const AUTO_OR_PREFERRED =
		"must end at a signal. Cancel from a signal, the cell next to one, or the start.";
	const rows: Row[] = [
		{
			name: "the start of the route removes all of it",
			kind: "preferred",
			from: 1,
			to: 15,
			click: 1,
			left: [],
		},
		{
			name: "a signal part way removes up to the next signal, leaving two routes",
			kind: "preferred",
			from: 1,
			to: 15,
			click: 7,
			left: [range(1, 6), range(13, 15)],
			red: [7],
		},
		{
			name: "a signal with no later signal removes to the end",
			kind: "preferred",
			from: 1,
			to: 15,
			click: 13,
			left: [range(1, 12)],
			red: [13],
		},
		{
			name: "the cell just before a signal removes from the start up to it",
			kind: "preferred",
			from: 1,
			to: 15,
			click: 6,
			left: [range(7, 15)],
		},
		{
			name: "the cell just after a signal removes from that signal to the end",
			kind: "preferred",
			from: 1,
			to: 15,
			click: 8,
			left: [range(1, 6)],
			red: [7],
		},
		{
			name: "any other cell of a preferred route is refused",
			kind: "preferred",
			from: 1,
			to: 15,
			click: 10,
			left: `What is left of a preferred route ${AUTO_OR_PREFERRED}`,
		},
		{
			name: "any other cell of an automatic route is refused",
			kind: "auto",
			from: 1,
			to: 15,
			click: 10,
			left: `What is left of an automatic route ${AUTO_OR_PREFERRED}`,
		},
		{
			name: "any other cell of an automatic route is refused, even the last",
			kind: "auto",
			from: 1,
			to: 15,
			click: 15,
			left: `What is left of an automatic route ${AUTO_OR_PREFERRED}`,
		},
		{
			name: "a signal part way along an automatic route cuts like a preferred one",
			kind: "auto",
			from: 1,
			to: 15,
			click: 7,
			left: [range(1, 6), range(13, 15)],
		},
		{
			name: "any other cell of an unrestricted route removes it to the end",
			kind: "unrestricted",
			from: 2,
			to: 14,
			click: 10,
			left: [range(2, 9)],
		},
		{
			name: "an unrestricted route is refused if that would leave points last",
			map: passingLoop,
			kind: "unrestricted",
			from: 1,
			to: 6,
			click: 3,
			left: "That would leave points or a crossing at the end of the route.",
		},
		{
			name: "an unrestricted route is refused if that would leave a crossing last",
			map: () => line("X--L--X"),
			kind: "unrestricted",
			from: 1,
			to: 5,
			click: 4,
			left: "That would leave points or a crossing at the end of the route.",
		},
		{
			name: "an unrestricted route may be cut at a crossing itself",
			map: () => line("X--L--X"),
			kind: "unrestricted",
			from: 1,
			to: 5,
			click: 3,
			left: [[1, 2]],
		},
		{
			name: "the cell next to the start signal is refused, as it would cancel it all",
			kind: "preferred",
			from: 1,
			to: 15,
			click: 2,
			left: "That would cancel the whole route. Right-click its start to do that.",
		},
		{
			name: "a signal wins over the cell just before the next one",
			map: () => line("X>>>-X"),
			kind: "preferred",
			from: 1,
			to: 5,
			click: 2,
			left: [[1], [3, 4, 5]],
			red: [2],
		},
		{
			name: "the cell before a signal wins over the cell after one",
			map: () => line("X>->--X"),
			kind: "preferred",
			from: 1,
			to: 6,
			click: 2,
			left: [[3, 4, 5, 6]],
		},
		{
			name: "the start wins over being the cell just before a signal",
			kind: "unrestricted",
			from: 6,
			to: 10,
			click: 6,
			left: [],
		},
	];
	it.each(rows)("$name", (row) => {
		const engine = engineFor((row.map ?? (() => line(THREE_SIGNALS)))());
		setRoute(engine, row.from, row.to, row.kind);
		const before = routeCells(engine);
		const result = cancelAt(engine, row.click);
		if (typeof row.left === "string") {
			expect(result).toEqual({ ok: false, message: row.left });
			expect(routeCells(engine)).toEqual(before);
			return;
		}
		expect(result).toEqual({ ok: true });
		expect(routeCells(engine)).toEqual(row.left);
		for (const gx of row.red ?? []) expect(aspectAt(engine, gx)).toBe(0);
	});
});

describe("what a cut leaves", () => {
	it("keeps the old id on the rear part and gives the front part a new one", () => {
		const engine = engineFor(line(THREE_SIGNALS));
		setRoute(engine, 1, 15, "preferred");
		const old = defined(engine.state.routes[0], "route").id;
		cancelAt(engine, 7);
		const [rear, front] = engine.state.routes;
		expect(rear?.id).toBe(old);
		expect(front?.id).not.toBe(old);
		expect(engine.state.nextRouteId).toBeGreaterThan(
			Number(front?.id.slice(1)),
		);
		setRoute(engine, 7, 13, "preferred");
		const ids = engine.state.routes.map((r) => r.id);
		expect(new Set(ids).size).toBe(ids.length);
	});

	it("keeps the old id on what is left when only the rear is cut", () => {
		const engine = engineFor(line(THREE_SIGNALS));
		setRoute(engine, 1, 15, "preferred");
		const old = defined(engine.state.routes[0], "route").id;
		cancelAt(engine, 6);
		expect(engine.state.routes.map((r) => r.id)).toEqual([old]);
	});

	it("turns the signal behind the cut to a caution and frees the cut signal to start a route", () => {
		const engine = engineFor(line(THREE_SIGNALS));
		setRoute(engine, 1, 15, "preferred");
		expect(aspectAt(engine, 1)).toBe(3);
		cancelAt(engine, 7);
		expect(aspectAt(engine, 7)).toBe(0);
		expect(aspectAt(engine, 1)).toBe(1);
		expect(aspectAt(engine, 13)).toBe(3);
		setRoute(engine, 7, 13, "preferred");
		expect(routeCells(engine)).toContainEqual(range(7, 12));
	});

	it("unlocks the points in the removed part and keeps those in the kept part", () => {
		const engine = engineFor(signalledLoop());
		setRoute(engine, 1, 8, "preferred");
		expect(engine.handle({ type: "togglePoints", at: cell(6) }).ok).toBe(false);
		cancelAt(engine, 3);
		expect(routeCells(engine)).toEqual([[1, 2]]);
		expect(engine.handle({ type: "togglePoints", at: cell(6) }).ok).toBe(true);
		expect(engine.handle({ type: "togglePoints", at: cell(2) })).toEqual({
			ok: false,
			message: "Those points are locked by a route.",
		});
	});
});

describe("refusing a cut", () => {
	/** A train 45 seconds after it set off from the exit, with its front on signal 7. */
	const trainOnSignalSeven = () => {
		const engine = engineFor(line(THREE_SIGNALS));
		engine.handle({ type: "run" });
		setRoute(engine, 1, 15, "preferred");
		runFor(engine, 0.6);
		const train = addTrain(engine, cell(0), cell(1));
		runFor(engine, 45);
		return { engine, train };
	};

	it("refuses when a train stands on the part removed", () => {
		const { engine, train } = trainOnSignalSeven();
		expect(frontCell(engine, train).gx).toBe(7);
		expect(cancelAt(engine, 7)).toEqual({
			ok: false,
			message: "A train is on that route.",
		});
	});

	it("lets a train stand on the part kept", () => {
		const { engine } = trainOnSignalSeven();
		expect(cancelAt(engine, 13)).toEqual({ ok: true });
	});

	it("refuses a cut the train is too close to stop for, though it is on the part kept", () => {
		const engine = engineFor(line(THREE_SIGNALS));
		engine.handle({ type: "run" });
		setRoute(engine, 1, 15, "preferred");
		runFor(engine, 0.6);
		const train = addTrain(engine, cell(0), cell(1));
		runFor(engine, 40);
		expect(frontCell(engine, train).gx).toBe(6);
		expect(cancelAt(engine, 7)).toEqual({
			ok: false,
			message: "A train is too close to that route to stop for it.",
			canLock: true,
		});
		expect(cancelAt(engine, 13)).toEqual({ ok: true });
	});

	it("measures from the first cell removed, not from the start of the route", () => {
		const engine = engineFor(line(THREE_SIGNALS));
		engine.handle({ type: "run" });
		setRoute(engine, 1, 15, "preferred");
		runFor(engine, 0.6);
		addTrain(engine, cell(0), cell(1), { startSpeedKmh: 60 });
		expect(cancelAt(engine, 1)).toEqual({
			ok: false,
			message: "A train is too close to that route to stop for it.",
			canLock: true,
		});
		expect(cancelAt(engine, 13)).toEqual({ ok: true });
	});

	const crossing = "X>-->-L-X";

	it("refuses while a crossing in the removed part is still moving", () => {
		const engine = engineFor(line(crossing));
		engine.handle({ type: "run" });
		setRoute(engine, 1, 8, "preferred");
		runFor(engine, 5);
		expect(cancelAt(engine, 4)).toEqual({
			ok: false,
			message: "The level crossing on that route is still moving.",
		});
	});

	it("does not mind a crossing still moving in the part kept", () => {
		const engine = engineFor(line("X>-L->---X"));
		engine.handle({ type: "run" });
		setRoute(engine, 1, 9, "preferred");
		runFor(engine, 5);
		expect(cancelAt(engine, 5)).toEqual({ ok: true });
		runFor(engine, 40);
		expect(engine.view().levelCrossings.map((lc) => lc.barriers)).toEqual([
			"down",
		]);
	});

	it("raises the barriers once the cut takes away the route over them", () => {
		const engine = engineFor(line(crossing));
		engine.handle({ type: "run" });
		setRoute(engine, 1, 8, "preferred");
		runFor(engine, 40);
		expect(cancelAt(engine, 4)).toEqual({ ok: true });
		runFor(engine, 1);
		expect(engine.view().levelCrossings.map((lc) => lc.barriers)).toEqual([
			"raising",
		]);
	});
});

describe("telling clients about a cut", () => {
	const viewAfter = (click: number) => {
		const engine = engineFor(line(THREE_SIGNALS));
		setRoute(engine, 1, 15, "preferred");
		const view = applyViewChanges(engine.view(), engine.drainChanges());
		cancelAt(engine, click);
		return { engine, view, changes: engine.drainChanges() };
	};

	it.each([
		["a middle cut", 7],
		["a cut from the rear", 6],
		["a cut to the end", 8],
	])("sends the routes after %s", (_name, click) => {
		const { engine, view, changes } = viewAfter(click);
		expect(changes.routes).toBeDefined();
		expect(applyViewChanges(view, changes)).toEqual(engine.view());
	});

	it("sends a route whose start and end both moved but whose length did not", () => {
		const engine = engineFor(line(THREE_SIGNALS));
		setRoute(engine, 1, 15, "preferred");
		const view = applyViewChanges(engine.view(), engine.drainChanges());
		const route = defined(engine.state.routes[0], "route");
		route.segs = [...route.segs].reverse();
		const changes = engine.drainChanges();
		expect(changes.routes).toBeDefined();
		expect(applyViewChanges(view, changes).routes).not.toEqual(view.routes);
	});
});
