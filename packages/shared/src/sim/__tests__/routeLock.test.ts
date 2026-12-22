import { describe, expect, it } from "vitest";
import { defined } from "../../railway/__tests__/test-helpers";
import { createEngine, type Engine } from "../engine";
import { segLength } from "../graph";
import { LOCKED_MESSAGE } from "../routeLock";
import { InvalidSnapshotError, parseEngineSnapshot } from "../snapshot";
import type { Train } from "../types";
import { applyViewChanges } from "../view";
import { newEngine, play, SCENARIOS } from "./arbitraries";
import {
	addTrain,
	cell,
	crossedDiagonals,
	engineFor,
	frontCell,
	line,
	nameCells,
	needsLock,
	service,
	signalledLoop,
	t,
	timetable,
} from "./fixtures";

/** X(0) >(1) five plain cells, >(7) five plain cells, X(13): two signals on one route. */
const twoSignals = () => line("X>----->-----X", {}, { oneWay: true });

const MOVING = "A moving train is on that route or coming towards it.";

const aspectAt = (engine: Engine, gx: number, gy = 0) =>
	engine.view().signals.find((s) => s.gx === gx && s.gy === gy)?.aspect;

const barriers = (engine: Engine) =>
	engine.view().levelCrossings.map((lc) => lc.barriers);

function setRoute(
	engine: Engine,
	from: { gx: number; gy: number },
	to: { gx: number; gy: number },
	kind: "auto" | "preferred" | "unrestricted" = "preferred",
) {
	return engine.handle({ type: "setRoute", from, to, kind, via: [] });
}

/** Takes the train off the railway, as a stopped signaller-controlled train could be. */
function clear(engine: Engine, train: Train) {
	engine.state.trains = engine.state.trains.filter((tr) => tr !== train);
}

/**
 * Runs until cancelling the route needs a lock. With `late` it runs on until
 * the train is within `LATE_M` of its next cell, too close to stop at a signal
 * that goes red.
 */
function runUntilClose(engine: Engine, train: Train, late = false) {
	const LATE_M = 8;
	engine.handle({ type: "run" });
	for (let i = 0; i < 1200; i++) {
		const [route] = engine.state.routes;
		const front = defined(train.segs.at(-1), "train front");
		const left = segLength(engine.graph, front) - train.frontM;
		const close = route && needsLock(engine, route);
		if (close && (!late || left < LATE_M)) return;
		engine.advance(0.1);
	}
	throw new Error("the train never came close to the route");
}

/** A train enters at the exit and runs towards a route from the first signal. */
function closeTrain(
	map = twoSignals(),
	to = cell(13),
	from = cell(1),
	kind: "auto" | "preferred" | "unrestricted" = "preferred",
) {
	const engine = engineFor(map);
	expect(setRoute(engine, from, to, kind)).toEqual({ ok: true });
	engine.handle({ type: "run" });
	engine.advance(1);
	const train = addTrain(engine, cell(0), cell(1));
	runUntilClose(engine, train);
	return { engine, train };
}

function locked(map = twoSignals(), to = cell(13), from = cell(1)) {
	const { engine, train } = closeTrain(map, to, from);
	const result = engine.handle({ type: "cancelRoute", at: from, lock: true });
	return { engine, train, result };
}

describe("cancelling a route with a moving train coming towards it", () => {
	it("is refused with no lock or with lock: false", () => {
		for (const cmd of [
			{ type: "cancelRoute", at: cell(1) },
			{ type: "cancelRoute", at: cell(1), lock: false },
		] as const) {
			const { engine } = closeTrain();
			expect(engine.handle(cmd)).toEqual({
				ok: false,
				message: MOVING,
				canLock: true,
			});
			expect(engine.state.routes).toHaveLength(1);
			expect(engine.state.lockedRoutes).toEqual([]);
			expect(aspectAt(engine, 1)).toBeGreaterThan(0);
		}
	});

	it("flags only this refusal as one a lock would turn into a cancel", () => {
		const { engine } = closeTrain();
		expect(engine.handle({ type: "cancelRoute", at: cell(1) })).toMatchObject({
			ok: false,
			canLock: true,
		});
		const others = [
			engine.handle({ type: "cancelRoute", at: cell(0) }),
			engine.handle({ type: "cancelRoute", at: cell(1), lock: true }),
			engine.handle({ type: "cancelRoute", at: cell(1) }),
			engine.handle({ type: "cancelRoute", at: cell(1), lock: true }),
		];
		expect(others.map((r) => r.ok)).toEqual([false, true, false, false]);
		for (const result of others) expect(result).not.toHaveProperty("canLock");
	});

	it("with lock: true turns every signal of the route red at once", () => {
		const { engine, result } = locked();
		expect(result.ok).toBe(true);
		expect(engine.state.routes).toEqual([]);
		expect(engine.state.lockedRoutes).toHaveLength(1);
		expect([aspectAt(engine, 1), aspectAt(engine, 7)]).toEqual([0, 0]);
	});

	it("counts as a SPAD risk and says where in the log", () => {
		const { engine } = closeTrain();
		engine.drainLog();
		engine.handle({ type: "cancelRoute", at: cell(1) });
		expect(engine.state.counters.spadRisks).toBe(0);
		engine.handle({ type: "cancelRoute", at: cell(1), lock: true });
		expect(engine.view().counters.spadRisks).toBe(1);
		expect(engine.drainLog().map(({ level, text }) => [level, text])).toEqual([
			[
				"error",
				expect.stringMatching(
					/ERROR: SPAD RISK: signals reset ahead of a train, route cancelled at \(1, 0\)$/,
				),
			],
		]);
	});

	it("is not a SPAD risk when an ordinary cancel would do", () => {
		const engine = engineFor(twoSignals());
		setRoute(engine, cell(1), cell(13));
		engine.handle({ type: "cancelRoute", at: cell(1), lock: true });
		expect(engine.state.counters.spadRisks).toBe(0);
		expect(engine.drainLog()).toEqual([]);
	});

	it("holds the track for 120 seconds of timetable time, then lets it go", () => {
		const { engine, train } = locked();
		clear(engine, train);
		const [lock] = engine.state.lockedRoutes;
		expect(defined(lock, "lock").releaseAt).toBeCloseTo(
			engine.state.time + 120,
			6,
		);
		engine.advance(119.5);
		expect(engine.state.lockedRoutes).toHaveLength(1);
		expect(setRoute(engine, cell(1), cell(13)).ok).toBe(false);
		engine.advance(0.6);
		expect(engine.state.lockedRoutes).toEqual([]);
		expect(setRoute(engine, cell(1), cell(13))).toEqual({ ok: true });
	});

	it("does not count the time while the clock is paused", () => {
		const { engine, train } = locked();
		clear(engine, train);
		engine.advance(60);
		engine.handle({ type: "pause" });
		engine.advance(600);
		engine.handle({ type: "run" });
		engine.advance(30);
		expect(engine.state.lockedRoutes).toHaveLength(1);
		engine.advance(31);
		expect(engine.state.lockedRoutes).toEqual([]);
	});

	it("with lock: true and no train moving is an ordinary cancel", () => {
		const engine = engineFor(twoSignals());
		setRoute(engine, cell(1), cell(13));
		engine.handle({ type: "run" });
		engine.advance(1);
		addTrain(engine, cell(0), cell(1));
		const result = engine.handle({
			type: "cancelRoute",
			at: cell(1),
			lock: true,
		});
		expect(result).toEqual({ ok: true });
		expect(engine.state.lockedRoutes).toEqual([]);
		expect(setRoute(engine, cell(1), cell(13))).toEqual({ ok: true });
	});

	it("cannot be done again to track that is already locked", () => {
		const { engine } = locked();
		const [before] = engine.state.lockedRoutes;
		for (const at of [cell(1), cell(5), cell(7)]) {
			for (const lock of [true, false]) {
				expect(engine.handle({ type: "cancelRoute", at, lock })).toEqual({
					ok: false,
					message: "That route is already locked.",
				});
			}
		}
		expect(engine.state.lockedRoutes).toEqual([before]);
	});
});

/** Cancels from the cell, and says whether that went through, needs a lock, or is refused. */
function answerAt(engine: Engine, gx: number) {
	const result = engine.handle({ type: "cancelRoute", at: cell(gx) });
	if (result.ok) return "cancelled";
	return result.canLock ? "asks for a lock" : "refused";
}

/** Stops the train where it is, as a signaller would. */
function halt(engine: Engine, train: Train) {
	engine.handle({ type: "takeControl", trainId: train.id });
	engine.handle({ type: "stop", trainId: train.id });
	while (train.speed > 0) engine.advance(0.1);
}

const cellsOf = (engine: Engine, segs: readonly { node: number }[]) =>
	segs.map((s) => engine.graph.nodes[s.node]?.cell.gx);

describe("which moving trains need a lock", () => {
	interface Row {
		name: string;
		map: string;
		/** Preferred routes set before the train comes, as start and end cells. */
		routes: [number, number][];
		/** The rear and front cells of the train, or of each train. */
		moving?: [number, number];
		standing?: [number, number];
		click: number;
		answer: "cancelled" | "asks for a lock";
	}
	const rows: Row[] = [
		{
			name: "one about to enter the route",
			map: "X>-->-->-->--X",
			routes: [[1, 13]],
			moving: [0, 1],
			click: 1,
			answer: "asks for a lock",
		},
		{
			name: "one with two signals before the cut",
			map: "X>-->-->-->--X",
			routes: [[1, 13]],
			moving: [0, 1],
			click: 5,
			answer: "asks for a lock",
		},
		{
			name: "not one with three signals before the cut",
			map: "X>-->-->-->--X",
			routes: [[1, 13]],
			moving: [0, 1],
			click: 8,
			answer: "cancelled",
		},
		{
			name: "one on another route that leads into this one",
			map: "X>-->-->-->--X",
			routes: [
				[1, 4],
				[4, 13],
			],
			moving: [0, 1],
			click: 4,
			answer: "asks for a lock",
		},
		{
			name: "not one with a stopped train in between",
			map: "X>-->-->-->--X",
			routes: [[1, 13]],
			moving: [0, 1],
			standing: [2, 3],
			click: 4,
			answer: "cancelled",
		},
		{
			name: "not one behind a red signal, here held by a crossing",
			map: "X>L->--X",
			routes: [
				[1, 4],
				[4, 7],
			],
			moving: [0, 1],
			click: 4,
			answer: "cancelled",
		},
		{
			name: "one with no route, on the cell before the route",
			map: "X---->--X",
			routes: [[5, 8]],
			moving: [2, 3],
			click: 5,
			answer: "asks for a lock",
		},
		{
			name: "not one with no route, further back",
			map: "X---->--X",
			routes: [[5, 8]],
			moving: [1, 2],
			click: 5,
			answer: "cancelled",
		},
		{
			name: "not one running away from the route",
			map: "X---->--X",
			routes: [[5, 8]],
			moving: [4, 3],
			click: 5,
			answer: "cancelled",
		},
	];
	it.each(rows)("$name", (row) => {
		const engine = engineFor(line(row.map));
		engine.handle({ type: "run" });
		for (const [from, to] of row.routes) {
			expect(setRoute(engine, cell(from), cell(to))).toEqual({ ok: true });
			engine.advance(1);
		}
		if (row.standing) {
			const [rear, front] = row.standing;
			const train = addTrain(engine, cell(rear), cell(front));
			engine.handle({ type: "takeControl", trainId: train.id });
		}
		if (row.moving) {
			const [rear, front] = row.moving;
			addTrain(engine, cell(rear), cell(front));
		}
		engine.advance(0.5);
		expect(answerAt(engine, row.click)).toBe(row.answer);
	});
});

describe("a route with a train on it", () => {
	/** A train that has run on to the route as far as cell 3, still moving. */
	function onRoute(kind: "auto" | "preferred" = "preferred") {
		const { engine, train } = closeTrain(twoSignals(), cell(13), cell(1), kind);
		while (train.segs.at(-1)?.node !== 3) engine.advance(0.1);
		return { engine, train };
	}

	it("starts just ahead of the train", () => {
		const { engine } = onRoute();
		const [route] = engine.state.routes;
		expect(cellsOf(engine, route?.segs ?? [])[0]).toBe(4);
	});

	it("is cancelled outright while the train is stopped", () => {
		const { engine, train } = onRoute();
		halt(engine, train);
		const [route] = engine.state.routes;
		const [first] = cellsOf(engine, route?.segs ?? []);
		expect(answerAt(engine, first ?? -1)).toBe("cancelled");
		expect(engine.state.routes).toEqual([]);
		expect(engine.state.lockedRoutes).toEqual([]);
	});

	it("needs a lock while the train is moving", () => {
		const { engine } = onRoute();
		expect(answerAt(engine, 4)).toBe("asks for a lock");
		expect(
			engine.handle({ type: "cancelRoute", at: cell(4), lock: true }).ok,
		).toBe(true);
		const [lock] = engine.state.lockedRoutes;
		expect(cellsOf(engine, lock?.route.segs ?? [])[0]).toBe(4);
	});

	it("holds an automatic one under the train, and cancels it the same way", () => {
		const { engine, train } = onRoute("auto");
		expect(answerAt(engine, 1)).toBe("asks for a lock");
		halt(engine, train);
		expect(answerAt(engine, 1)).toBe("cancelled");
		expect(engine.state.routes).toEqual([]);
	});
});

describe("cutting part of a route with a moving train close", () => {
	it("refuses to cancel from one signal to the next", () => {
		const engine = engineFor(line("X>-->-->--X"));
		setRoute(engine, cell(1), cell(10));
		engine.handle({ type: "run" });
		addTrain(engine, cell(0), cell(1));
		engine.advance(0.5);
		for (const lock of [false, true]) {
			expect(engine.handle({ type: "cancelRoute", at: cell(4), lock })).toEqual(
				{
					ok: false,
					message:
						"A moving train is too close to cancel only as far as the next signal. Cancel from the cell after the signal to lock the rest of the route.",
				},
			);
		}
		expect(answerAt(engine, 5)).toBe("asks for a lock");
		expect(engine.state.routes).toHaveLength(1);
	});

	it("locks only the part removed, and keeps the rest set for the train", () => {
		const { engine } = closeTrain();
		expect(engine.handle({ type: "cancelRoute", at: cell(7) })).toEqual({
			ok: false,
			message: MOVING,
			canLock: true,
		});
		const cut = { type: "cancelRoute", at: cell(7), lock: true } as const;
		expect(engine.handle(cut).ok).toBe(true);

		const [kept] = engine.state.routes;
		const [lock] = engine.state.lockedRoutes;
		expect(cellsOf(engine, kept?.segs ?? []).at(-1)).toBe(6);
		expect(cellsOf(engine, lock?.route.segs ?? [])).toEqual([
			7, 8, 9, 10, 11, 12, 13,
		]);
		expect(lock?.route.id).not.toBe(kept?.id);
		expect(aspectAt(engine, 7)).toBe(0);
		expect(engine.handle(cut)).toEqual({
			ok: false,
			message: "That route is already locked.",
		});
	});
});

describe("the rest of a route that is part locked", () => {
	const REFUSED = {
		ok: false,
		message: "Part of that route is locked. Wait for the lock to end.",
	};

	it("cannot be cancelled until the lock ends", () => {
		const { engine, train } = closeTrain();
		engine.handle({ type: "cancelRoute", at: cell(7), lock: true });
		for (const lock of [false, true]) {
			expect(engine.handle({ type: "cancelRoute", at: cell(1), lock })).toEqual(
				REFUSED,
			);
		}
		clear(engine, train);
		expect(engine.handle({ type: "cancelRoute", at: cell(1) })).toEqual(
			REFUSED,
		);
		engine.advance(121);
		expect(engine.handle({ type: "cancelRoute", at: cell(1) })).toEqual({
			ok: true,
		});
	});

	it("does not hold any other route", () => {
		const engine = engineFor(line("X>-->-->-->--X"));
		for (const [from, to] of [
			[1, 7],
			[7, 13],
		] as const) {
			expect(setRoute(engine, cell(from), cell(to))).toEqual({ ok: true });
		}
		engine.handle({ type: "run" });
		addTrain(engine, cell(0), cell(1));
		engine.advance(0.5);
		expect(
			engine.handle({ type: "cancelRoute", at: cell(5), lock: true }).ok,
		).toBe(true);
		expect(engine.state.lockedRoutes).toHaveLength(1);
		expect(engine.handle({ type: "cancelRoute", at: cell(7) })).not.toEqual(
			REFUSED,
		);
	});

	it("can be cancelled in a session saved before that was held", () => {
		const { engine, train } = closeTrain();
		engine.handle({ type: "cancelRoute", at: cell(7), lock: true });
		clear(engine, train);
		const saved = JSON.parse(JSON.stringify(engine.snapshot()));
		for (const lock of saved.state.lockedRoutes) delete lock.partOf;
		const resumed = createEngine({
			map: twoSignals(),
			timetable: timetable([]),
			snapshot: parseEngineSnapshot(saved),
		});
		expect(resumed.state.lockedRoutes[0]?.partOf).toBeNull();
		expect(resumed.handle({ type: "cancelRoute", at: cell(1) }).ok).toBe(true);
	});
});

describe("while a route is locked", () => {
	it("refuses a new route over its track, and says the track is locked", () => {
		const { engine, train } = locked();
		clear(engine, train);
		const refused = { ok: false, message: LOCKED_MESSAGE };
		expect(setRoute(engine, cell(1), cell(13))).toEqual(refused);
		expect(setRoute(engine, cell(7), cell(13))).toEqual(refused);
		expect(setRoute(engine, cell(3), cell(5), "unrestricted")).toEqual(refused);
		expect(
			engine.handle({ type: "checkRouteStart", at: cell(7), kind: "auto" }),
		).toEqual(refused);
		expect(engine.state.routes).toEqual([]);
		expect(engine.state.pending).toBeNull();
	});

	it("refuses a route over track that crosses a locked diagonal", () => {
		const engine = engineFor(crossedDiagonals());
		setRoute(engine, cell(2, 0), cell(6, 1));
		engine.handle({ type: "run" });
		engine.advance(1);
		const train = addTrain(engine, cell(0, 0), cell(1, 0));
		runUntilClose(engine, train);
		expect(
			engine.handle({ type: "cancelRoute", at: cell(2, 0), lock: true }).ok,
		).toBe(true);
		clear(engine, train);
		expect(setRoute(engine, cell(6, 0), cell(0, 1))).toEqual({
			ok: false,
			message: LOCKED_MESSAGE,
		});
		engine.advance(121);
		expect(setRoute(engine, cell(6, 0), cell(0, 1))).toEqual({ ok: true });
	});

	it("keeps points from being thrown by hand or by another route", () => {
		const engine = engineFor(signalledLoop());
		setRoute(engine, cell(1, 0), cell(8, 0));
		engine.handle({ type: "run" });
		const train = addTrain(engine, cell(0, 0), cell(1, 0));
		runUntilClose(engine, train);
		engine.handle({ type: "cancelRoute", at: cell(1, 0), lock: true });
		clear(engine, train);
		const lies = [...engine.state.lies];
		expect(engine.handle({ type: "togglePoints", at: cell(6, 0) })).toEqual({
			ok: false,
			message: LOCKED_MESSAGE,
		});
		expect(setRoute(engine, cell(4, 1), cell(8, 0))).toEqual({
			ok: false,
			message: LOCKED_MESSAGE,
		});
		expect(engine.state.lies).toEqual(lies);
		engine.advance(121);
		expect(engine.handle({ type: "togglePoints", at: cell(6, 0) })).toEqual({
			ok: true,
		});
	});

	it("is skipped when all automatic routes are set", () => {
		const engine = engineFor(twoSignals());
		expect(engine.handle({ type: "setAllAutoRoutes" }).ok).toBe(true);
		const train = addTrain(engine, cell(0), cell(1));
		engine.handle({ type: "run" });
		const route = defined(
			engine.state.routes.find((r) => r.segs[0]?.node === 1),
			"route from the first signal",
		);
		while (!needsLock(engine, route)) engine.advance(0.1);
		engine.handle({ type: "cancelRoute", at: cell(1), lock: true });
		clear(engine, train);
		expect(engine.handle({ type: "setAllAutoRoutes" })).toEqual({
			ok: false,
			message: "No automatic routes left to set.",
		});
		engine.advance(121);
		expect(engine.handle({ type: "setAllAutoRoutes" }).ok).toBe(true);
	});

	it("does not bring a train on at an exit over it", () => {
		const map = twoSignals();
		const tt = timetable([
			service("1A01", [
				{
					kind: "startNew",
					time: t("06:00") + 40,
					rear: cell(8),
					front: cell(9),
				},
				{ kind: "finishExit", time: t("06:10"), exits: [cell(13)] },
			]),
		]);
		const engine = createEngine({ map, timetable: tt });
		setRoute(engine, cell(1), cell(13));
		engine.handle({ type: "run" });
		engine.advance(1);
		const train = addTrain(engine, cell(0), cell(1));
		runUntilClose(engine, train);
		engine.handle({ type: "cancelRoute", at: cell(1), lock: true });
		clear(engine, train);
		engine.drainLog();
		engine.advance(60);
		expect(engine.state.trains).toEqual([]);
		expect(engine.drainLog().map((l) => l.text)).toEqual([
			"06:00:40 WARNING: 1A01 is unable to start: its start is on locked track.",
		]);
		engine.advance(70);
		expect(engine.state.trains.map((tr) => tr.headcode)).toEqual(["1A01"]);
	});

	it("treats it as someone else's route when a train is called on", () => {
		const map = line("X->-PPPP]");
		nameCells(map, [4, 5, 6, 7], "Bay");
		const tt = timetable([
			service("1A01", [
				{ kind: "startNew", time: t("06:00"), rear: cell(6), front: cell(7) },
				{ kind: "stop", arrive: t("06:00"), location: "Bay" },
				{ kind: "finishRemainHere" },
			]),
			service("2B02", [
				{ kind: "startNew", time: t("06:00"), rear: cell(0), front: cell(1) },
				{ kind: "stop", arrive: t("06:05"), location: "Bay" },
				{ kind: "finishRemainHere" },
			]),
		]);
		const engine = engineFor(map, tt);
		expect(setRoute(engine, cell(1), cell(5), "unrestricted").ok).toBe(true);
		engine.handle({ type: "run" });
		const waiting = () =>
			engine.view().trains.find((tr) => tr.headcode === "2B02");
		let close = false;
		for (let i = 0; i < 600 && !close; i++) {
			engine.advance(0.1);
			const [route] = engine.state.routes;
			close = route !== undefined && needsLock(engine, route);
		}
		expect(close).toBe(true);
		expect(
			engine.handle({ type: "cancelRoute", at: cell(1), lock: true }).ok,
		).toBe(true);
		engine.advance(60);
		expect(waiting()?.wait).toBe("signal");
		expect(waiting()?.callingOnAllowed).toBe(false);
		expect(engine.handle({ type: "callOn", at: cell(2) }).ok).toBe(false);
		engine.advance(70);
		expect(waiting()?.callingOnAllowed).toBe(true);
		expect(engine.handle({ type: "callOn", at: cell(2) })).toEqual({
			ok: true,
		});
	});
});

describe("a train that passes the red signal", () => {
	it("runs over locked points without moving them, and frees each cell under it", () => {
		const engine = engineFor(signalledLoop());
		setRoute(engine, cell(1, 0), cell(8, 0));
		engine.handle({ type: "run" });
		const train = addTrain(engine, cell(0, 0), cell(1, 0));
		runUntilClose(engine, train, true);
		engine.handle({ type: "cancelRoute", at: cell(1, 0), lock: true });
		const lies = [...engine.state.lies];
		const lockedCells = () =>
			engine.view().lockedRoutes.map((l) => l.segs.map((s) => s.gx));
		expect(lockedCells()).toEqual([[1, 2, 3, 4, 5, 6, 7, 8]]);
		for (let i = 0; i < 100 && train.status !== "spad"; i++) {
			engine.advance(0.5);
		}
		expect(lockedCells()).toEqual([[2, 3, 4, 5, 6, 7, 8]]);
		engine.handle({ type: "takeControl", trainId: train.id });
		engine.handle({ type: "moveForwards", trainId: train.id });
		engine.advance(30);
		expect(frontCell(engine, train)).toEqual(cell(2, 0));
		expect(engine.state.counters.spads).toBe(1);
		expect(lockedCells()).toEqual([[3, 4, 5, 6, 7, 8]]);
		expect(engine.state.lies).toEqual(lies);
		expect(engine.handle({ type: "togglePoints", at: cell(6, 0) })).toEqual({
			ok: false,
			message: LOCKED_MESSAGE,
		});
	});

	it("keeps an automatic route locked under it for the whole time", () => {
		const { engine, train } = closeTrain(
			twoSignals(),
			cell(13),
			cell(1),
			"auto",
		);
		engine.handle({ type: "cancelRoute", at: cell(1), lock: true });
		const [lock] = engine.state.lockedRoutes;
		engine.advance(20);
		expect(train.wait).toBe("signal");
		engine.handle({ type: "takeControl", trainId: train.id });
		engine.handle({ type: "passRed", trainId: train.id });
		engine.advance(40);
		expect(frontCell(engine, train).gx).toBeGreaterThan(1);
		expect(engine.state.lockedRoutes).toEqual([lock]);
		engine.advance(61);
		expect(engine.state.lockedRoutes).toEqual([]);
	});

	it("ends the lock by entering it from the far end", () => {
		const { engine, train } = locked();
		clear(engine, train);
		addTrain(engine, cell(13), cell(12));
		engine.advance(20);
		expect(engine.state.lockedRoutes).toEqual([]);
		expect(engine.drainLog().map((l) => l.text)).toContainEqual(
			expect.stringMatching(
				/entered a route from the wrong end .*; the route was cancelled$/,
			),
		);
	});

	it("tells clients which cells are still locked", () => {
		const { engine, train } = closeTrain();
		runUntilClose(engine, train, true);
		engine.handle({ type: "cancelRoute", at: cell(1), lock: true });
		const view = applyViewChanges(engine.view(), engine.drainChanges());
		engine.advance(5);
		expect(train.status).toBe("spad");
		const changes = engine.drainChanges();
		expect(changes.lockedRoutes?.[0]?.segs[0]?.gx).toBe(2);
		expect(applyViewChanges(view, changes)).toEqual(engine.view());
	});

	it("lets the lock run out with a train standing on its points, which then stay fixed", () => {
		const { engine, train } = locked(signalledLoop(), cell(8, 0), cell(1, 0));
		clear(engine, train);
		const standing = addTrain(engine, cell(1, 0), cell(2, 0));
		engine.handle({ type: "takeControl", trainId: standing.id });
		engine.advance(125);
		expect(standing.speed).toBe(0);
		expect(engine.state.lockedRoutes).toEqual([]);
		expect(engine.handle({ type: "togglePoints", at: cell(2, 0) })).toEqual({
			ok: false,
			message: "A train is on those points.",
		});
	});
});

describe("level crossings on a locked route", () => {
	const crossing = () => line("X>--L--->--X", {}, { oneWay: true });

	it("keep their barriers down while the route is locked, then raise them", () => {
		const engine = engineFor(crossing());
		engine.handle({ type: "run" });
		setRoute(engine, cell(1), cell(11));
		engine.advance(35);
		expect(barriers(engine)).toEqual(["down"]);
		const train = addTrain(engine, cell(0), cell(1));
		runUntilClose(engine, train);
		engine.handle({ type: "cancelRoute", at: cell(1), lock: true });
		clear(engine, train);
		engine.advance(100);
		expect(barriers(engine)).toEqual(["down"]);
		engine.advance(25);
		expect(barriers(engine)).toEqual(["raising"]);
		engine.advance(11);
		expect(barriers(engine)).toEqual(["up"]);
	});

	it("keep the route from being locked while they move", () => {
		const engine = engineFor(crossing());
		engine.handle({ type: "run" });
		setRoute(engine, cell(1), cell(11));
		engine.advance(1);
		addTrain(engine, cell(0), cell(1));
		engine.advance(0.5);
		expect(barriers(engine)).toEqual(["lowering"]);
		expect(
			engine.handle({ type: "cancelRoute", at: cell(1), lock: true }),
		).toEqual({
			ok: false,
			message: "The level crossing on that route is still moving.",
		});
		expect(engine.state.lockedRoutes).toEqual([]);
	});

	it("are not raised under a train standing on them when the lock ends", () => {
		const engine = engineFor(crossing());
		engine.handle({ type: "run" });
		setRoute(engine, cell(1), cell(11));
		engine.advance(35);
		const train = addTrain(engine, cell(0), cell(1));
		runUntilClose(engine, train);
		engine.handle({ type: "cancelRoute", at: cell(1), lock: true });
		engine.advance(10);
		engine.handle({ type: "takeControl", trainId: train.id });
		engine.handle({ type: "stop", trainId: train.id });
		for (const tr of engine.state.trains) {
			tr.segs = [{ node: 4, entry: 3, exit: 5 }];
			tr.speed = 0;
			tr.status = "running";
			tr.frontM = 1;
		}
		engine.advance(130);
		expect(engine.state.lockedRoutes).toEqual([]);
		expect(barriers(engine)).toEqual(["down"]);
	});
});

describe("a session saved part way through a lock", () => {
	const save = (engine: Engine) =>
		parseEngineSnapshot(JSON.parse(JSON.stringify(engine.snapshot())));

	it("resumes with the right time left", () => {
		const { engine, train } = locked();
		clear(engine, train);
		engine.advance(70);
		const resumed = createEngine({
			map: twoSignals(),
			timetable: timetable([]),
			snapshot: save(engine),
		});
		resumed.handle({ type: "run" });
		expect(resumed.state.lockedRoutes).toEqual(engine.state.lockedRoutes);
		resumed.advance(49);
		engine.advance(49);
		expect(resumed.state.lockedRoutes).toHaveLength(1);
		expect(setRoute(resumed, cell(1), cell(13))).toEqual({
			ok: false,
			message: LOCKED_MESSAGE,
		});
		resumed.advance(2);
		engine.advance(2);
		expect(resumed.state.lockedRoutes).toEqual([]);
		expect(engine.state.lockedRoutes).toEqual([]);
	});

	it("loads as no locks when saved before approach locking", () => {
		const engine = engineFor(twoSignals());
		const { lockedRoutes: _, ...state } = engine.snapshot().state;
		const old = parseEngineSnapshot({ state, log: [] });
		expect(old.state.lockedRoutes).toEqual([]);
	});

	it("loads with no SPAD risks when saved before they were counted", () => {
		const { state } = engineFor(twoSignals()).snapshot();
		const { spadRisks: _, ...counters } = state.counters;
		const old = parseEngineSnapshot({
			state: { ...state, counters },
			log: [],
		});
		expect(old.state.counters.spadRisks).toBe(0);
	});

	it("is refused when a locked route names a node the railway does not have", () => {
		const { engine } = locked();
		const snapshot = save(engine);
		const [lock] = snapshot.state.lockedRoutes;
		const seg = defined(lock?.route.segs[0], "first seg");
		seg.node = 9999;
		expect(() =>
			createEngine({ map: twoSignals(), timetable: timetable([]), snapshot }),
		).toThrow(InvalidSnapshotError);
	});
});

describe("the property tests' own scenarios", () => {
	it.each(SCENARIOS)("reach a lock in $name", (scenario) => {
		const engine = newEngine(scenario);
		play(engine, scenario.lockPrelude);
		expect(engine.state.lockedRoutes).toHaveLength(1);
	});
});
