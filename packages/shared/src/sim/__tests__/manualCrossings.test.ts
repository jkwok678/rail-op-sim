import { describe, expect, it } from "vitest";
import { Map_ } from "../../railway/map/map";
import { setPreferredDirectionsAlongPath } from "../../railway/map/map-connectivity";
import { createEngine } from "../engine";
import { LOCKED_MESSAGE } from "../routeLock";
import { parseEngineSnapshot } from "../snapshot";
import {
	addTrain,
	CELL,
	cell,
	engineFor,
	line,
	needsLock,
	place,
	runFor,
	timetable,
} from "./fixtures";

/** X(0) >(1) -(2) L(3) -(4) X(5): one signal protecting one crossing. */
const guarded = () => line("X>-L-X");

type Engine = ReturnType<typeof engineFor>;

const barriers = (engine: Engine) =>
	engine.view().levelCrossings.map((lc) => lc.barriers);

const handMarks = (engine: Engine) =>
	engine.view().levelCrossings.map((lc) => lc.manual);

const forgotten = (engine: Engine) =>
	engine.view().levelCrossings.map((lc) => lc.forgotten);

const aspectAt = (engine: Engine, gx: number) =>
	engine.view().signals.find((s) => s.gx === gx)?.aspect;

const click = (engine: Engine, gx = 3, gy = 0) =>
	engine.handle({ type: "toggleCrossing", at: cell(gx, gy) });

const setRoute = (engine: Engine, from = 1, to = 5, gy = 0) =>
	engine.handle({
		type: "setRoute",
		from: cell(from, gy),
		to: cell(to, gy),
		kind: "preferred",
		via: [],
	});

const reminders = (engine: Engine) =>
	engine.drainLog().filter((line) => line.text.includes("lowered by hand"));

/** A running engine with the crossing already down by hand. */
function downByHand(): Engine {
	const engine = engineFor(guarded());
	engine.handle({ type: "run" });
	click(engine);
	runFor(engine, 31);
	expect(barriers(engine)).toEqual(["down"]);
	return engine;
}

/** Two tracks, one above the other, with one crossing over both. */
function twoTracks(): Engine {
	const map = new Map_();
	for (const gy of [0, 1]) {
		place(map, 0, gy, "exit", "EXITLEFT");
		place(map, 1, gy, "signal", "SIGNALRIGHT");
		place(map, 2, gy, "straight", "STRAIGHTH");
		place(map, 3, gy, "straight", "STRAIGHTH", false, true);
		place(map, 4, gy, "straight", "STRAIGHTH");
		place(map, 5, gy, "exit", "EXITRIGHT");
	}
	map.makeTrackList();
	for (const gy of [0, 1]) {
		const left = map.getTrackAt(0, gy * CELL);
		const right = map.getTrackAt(5 * CELL, gy * CELL);
		if (!left || !right) throw new Error("no ends");
		setPreferredDirectionsAlongPath(map, left, right);
	}
	return engineFor(map);
}

describe("lowering a crossing by hand", () => {
	it("is at once before the clock starts", () => {
		const engine = engineFor(guarded());
		expect(click(engine)).toEqual({ ok: true });
		expect(barriers(engine)).toEqual(["down"]);
		expect(handMarks(engine)).toEqual([true]);
	});

	it("takes 30 seconds once the clock runs, and is refused meanwhile", () => {
		const engine = engineFor(guarded());
		engine.handle({ type: "run" });
		click(engine);
		runFor(engine, 20);
		expect(barriers(engine)).toEqual(["lowering"]);
		expect(click(engine)).toEqual({
			ok: false,
			message: "That level crossing is still moving.",
		});
		runFor(engine, 11);
		expect(barriers(engine)).toEqual(["down"]);
	});

	it("takes the same real time at a slow clock speed", () => {
		const engine = engineFor(guarded());
		engine.handle({ type: "run" });
		engine.handle({ type: "setSpeed", speed: 0.5 });
		click(engine);
		runFor(engine, 16);
		expect(barriers(engine)).toEqual(["down"]);
	});

	it("is refused off a crossing and while paused", () => {
		const engine = engineFor(guarded());
		expect(click(engine, 2)).toEqual({
			ok: false,
			message: "That is not a level crossing.",
		});
		engine.handle({ type: "run" });
		engine.handle({ type: "pause" });
		expect(click(engine)).toEqual({
			ok: false,
			message: "Level crossings cannot be changed while paused.",
		});
	});
});

describe("a crossing lowered by hand", () => {
	it("never rises by itself", () => {
		const engine = downByHand();
		runFor(engine, 1200);
		expect(barriers(engine)).toEqual(["down"]);
		expect(engine.state.counters.excessLcDownMins).toBe(0);
	});

	it("stays down after a train has passed over it", () => {
		const engine = engineFor(guarded());
		const train = addTrain(engine, cell(0), cell(1));
		engine.handle({ type: "run" });
		click(engine);
		runFor(engine, 31);
		setRoute(engine);
		runFor(engine, 200);
		expect(engine.state.trains).not.toContain(train);
		expect(train.status).not.toBe("crashed");
		runFor(engine, 600);
		expect(barriers(engine)).toEqual(["down"]);
	});

	it("stays down when a route over it is cancelled", () => {
		const engine = downByHand();
		setRoute(engine);
		runFor(engine, 2);
		expect(engine.handle({ type: "cancelRoute", at: cell(1) }).ok).toBe(true);
		runFor(engine, 600);
		expect(barriers(engine)).toEqual(["down"]);
	});

	it("stays down when a route over it is cancelled before the clock starts", () => {
		const engine = engineFor(guarded());
		click(engine);
		setRoute(engine);
		engine.handle({ type: "cancelRoute", at: cell(1) });
		expect(engine.state.routes).toEqual([]);
		expect(barriers(engine)).toEqual(["down"]);
	});

	it("lets a route clear its signal at once, with no lowering", () => {
		const engine = downByHand();
		expect(setRoute(engine).ok).toBe(true);
		runFor(engine, 1);
		expect(barriers(engine)).toEqual(["down"]);
		expect(aspectAt(engine, 1)).toBe(3);
	});

	it("is raised by a click, in 10 seconds, and then belongs to the routes again", () => {
		const engine = downByHand();
		expect(click(engine)).toEqual({ ok: true });
		runFor(engine, 5);
		expect(barriers(engine)).toEqual(["raising"]);
		expect(click(engine).ok).toBe(false);
		runFor(engine, 6);
		expect(barriers(engine)).toEqual(["up"]);
		expect(handMarks(engine)).toEqual([false]);
		setRoute(engine);
		runFor(engine, 2);
		expect(barriers(engine)).toEqual(["lowering"]);
	});

	it("is raised at once before the clock starts", () => {
		const engine = engineFor(guarded());
		click(engine);
		expect(click(engine)).toEqual({ ok: true });
		expect(barriers(engine)).toEqual(["up"]);
		expect(handMarks(engine)).toEqual([false]);
	});

	it("cannot be raised while a route is set over it", () => {
		const engine = downByHand();
		setRoute(engine);
		runFor(engine, 2);
		expect(click(engine)).toEqual({
			ok: false,
			message: "A route is set over that level crossing.",
		});
		expect(barriers(engine)).toEqual(["down"]);
	});

	it("cannot be raised while a route over it is still setting", () => {
		const engine = downByHand();
		setRoute(engine);
		expect(engine.state.pending).not.toBeNull();
		expect(click(engine).ok).toBe(false);
		expect(barriers(engine)).toEqual(["down"]);
	});

	it("cannot be raised while a train is on it", () => {
		const engine = engineFor(guarded());
		click(engine);
		addTrain(engine, cell(2), cell(3));
		expect(click(engine)).toEqual({
			ok: false,
			message: "A train is on that level crossing.",
		});
		expect(barriers(engine)).toEqual(["down"]);
	});

	it("counts every cell of a crossing over several tracks", () => {
		const engine = twoTracks();
		click(engine);
		addTrain(engine, cell(2, 1), cell(3, 1));
		expect(click(engine).ok).toBe(false);
		const other = twoTracks();
		click(other);
		setRoute(other, 1, 5, 1);
		expect(click(other).ok).toBe(false);
		expect(barriers(other)).toEqual(["down"]);
	});

	it("refuses a route over it while it lowers or raises", () => {
		const engine = engineFor(guarded());
		engine.handle({ type: "run" });
		click(engine);
		runFor(engine, 5);
		const refused = {
			ok: false,
			message:
				"A level crossing on that route is still moving. Try again when its barriers stop.",
		};
		expect(setRoute(engine)).toEqual(refused);
		runFor(engine, 30);
		click(engine);
		runFor(engine, 2);
		expect(setRoute(engine)).toEqual(refused);
		expect(engine.state.routes).toEqual([]);
	});

	it("counts excess down time in full when no train has used it", () => {
		const engine = downByHand();
		const since = engine.state.crossings[0]?.downSince ?? 0;
		runFor(engine, 300);
		click(engine);
		const expected = (engine.state.time - since) / 60;
		expect(engine.state.counters.excessLcDownMins).toBeCloseTo(expected, 5);
		expect(expected).toBeGreaterThan(5);
	});

	it("allows 3 minutes down once a train has crossed", () => {
		const engine = engineFor(guarded());
		addTrain(engine, cell(0), cell(1));
		engine.handle({ type: "run" });
		click(engine);
		runFor(engine, 31);
		const since = engine.state.crossings[0]?.downSince ?? 0;
		setRoute(engine);
		runFor(engine, 400);
		expect(engine.state.trains).toEqual([]);
		click(engine);
		const expected = (engine.state.time - since - 180) / 60;
		expect(expected).toBeGreaterThan(0);
		expect(engine.state.counters.excessLcDownMins).toBeCloseTo(expected, 5);
	});
});

describe("a crossing lowered by hand on locked track", () => {
	/** A train too close to stop, its route cancelled and locked, and the crossing ahead of it down by hand. */
	function lockedOver() {
		const engine = engineFor(
			line("X------->-----L-----X", {}, { oneWay: true }),
		);
		const clickIt = () => click(engine, 14);
		clickIt();
		expect(setRoute(engine, 8, 20)).toEqual({ ok: true });
		const train = addTrain(engine, cell(0), cell(1));
		engine.handle({ type: "run" });
		const near = () =>
			engine.state.routes.some((route) => needsLock(engine, route));
		for (let i = 0; i < 1200 && !near(); i++) runFor(engine, 0.1);
		const cancelled = engine.handle({
			type: "cancelRoute",
			at: cell(8),
			lock: true,
		});
		expect(cancelled.ok).toBe(true);
		expect(engine.state.lockedRoutes).toHaveLength(1);
		return { engine, train, clickIt };
	}

	/** Takes the train away, so only the lock is over the crossing. */
	function withoutTrain() {
		const { engine, train, clickIt } = lockedOver();
		engine.state.trains = engine.state.trains.filter((tr) => tr !== train);
		return { engine, clickIt };
	}

	it("cannot be raised until the lock ends, and is told why", () => {
		const { engine, clickIt } = withoutTrain();
		runFor(engine, 100);
		expect(clickIt()).toEqual({ ok: false, message: LOCKED_MESSAGE });
		expect(barriers(engine)).toEqual(["down"]);
		runFor(engine, 21);
		expect(engine.state.lockedRoutes).toEqual([]);
		expect(clickIt()).toEqual({ ok: true });
		expect(barriers(engine)).toEqual(["raising"]);
	});

	it("stays down when the lock ends, and only then warns", () => {
		const { engine } = withoutTrain();
		engine.drainLog();
		runFor(engine, 100);
		expect(reminders(engine)).toHaveLength(0);
		runFor(engine, 300);
		expect(engine.state.lockedRoutes).toEqual([]);
		expect(barriers(engine)).toEqual(["down"]);
		expect(handMarks(engine)).toEqual([true]);
		expect(reminders(engine)).toHaveLength(1);
	});
});

describe("a crossing lowered for a route", () => {
	it("cannot be taken over by a click, and rises by itself", () => {
		const engine = engineFor(guarded());
		setRoute(engine);
		expect(barriers(engine)).toEqual(["down"]);
		expect(click(engine)).toEqual({
			ok: false,
			message:
				"That level crossing was lowered for a route. It rises by itself.",
		});
		engine.handle({ type: "cancelRoute", at: cell(1) });
		expect(barriers(engine)).toEqual(["up"]);
	});

	it("cannot be clicked while it lowers", () => {
		const engine = engineFor(guarded());
		engine.handle({ type: "run" });
		setRoute(engine);
		runFor(engine, 5);
		expect(click(engine).ok).toBe(false);
		expect(handMarks(engine)).toEqual([false]);
	});
});

describe("barriers lowered for a route", () => {
	/**
	 * A train facing against the route cancels it as it starts, and is still on
	 * the crossing. That is a state the checked engine refuses, so this builds the plain one.
	 */
	it("stay down while a train is on the crossing, though its route is gone", () => {
		const engine = createEngine({ map: guarded(), timetable: timetable([]) });
		setRoute(engine);
		const train = addTrain(engine, cell(4), cell(3));
		engine.handle({ type: "run" });
		const crossing = engine.graph.nodes.find((n) => n.crossing !== null)?.id;
		let seen = 0;
		for (let i = 0; i < 100; i++) {
			runFor(engine, 0.1);
			if (!train.segs.some((seg) => seg.node === crossing)) continue;
			seen++;
			expect(engine.state.routes).toEqual([]);
			expect(barriers(engine)).toEqual(["down"]);
		}
		expect(seen).toBeGreaterThan(20);
	});
});

describe("the warning for a crossing nobody uses", () => {
	it("is logged once when it comes down, not at every step", () => {
		const engine = downByHand();
		runFor(engine, 300);
		const lines = reminders(engine);
		expect(lines).toHaveLength(1);
		expect(lines[0]?.level).toBe("warning");
		expect(lines[0]?.text).toContain("Click it to raise it");
	});

	it("is not given while a route is over it, and returns when the route goes", () => {
		const engine = downByHand();
		expect(reminders(engine)).toHaveLength(1);
		expect(forgotten(engine)).toEqual([true]);
		setRoute(engine);
		runFor(engine, 5);
		expect(reminders(engine)).toHaveLength(0);
		expect(forgotten(engine)).toEqual([false]);
		engine.handle({ type: "cancelRoute", at: cell(1) });
		runFor(engine, 5);
		expect(reminders(engine)).toHaveLength(1);
		expect(forgotten(engine)).toEqual([true]);
	});

	it("shows on the crossing only while its barriers are down", () => {
		const engine = engineFor(guarded());
		engine.handle({ type: "run" });
		click(engine);
		expect(forgotten(engine)).toEqual([false]);
		runFor(engine, 31);
		expect(forgotten(engine)).toEqual([true]);
		click(engine);
		expect(forgotten(engine)).toEqual([false]);
		runFor(engine, 11);
		expect(forgotten(engine)).toEqual([false]);
	});

	it("reaches the client when it changes with the barriers still down", () => {
		const engine = downByHand();
		engine.drainChanges();
		setRoute(engine);
		runFor(engine, 1);
		expect(engine.drainChanges().levelCrossings).toEqual([
			expect.objectContaining({ barriers: "down", forgotten: false }),
		]);
	});

	it("is given again for each time it is lowered", () => {
		const engine = downByHand();
		click(engine);
		runFor(engine, 11);
		click(engine);
		runFor(engine, 31);
		expect(reminders(engine)).toHaveLength(2);
	});

	it("is not given for a crossing a route lowered", () => {
		const engine = engineFor(guarded());
		setRoute(engine);
		runFor(engine, 100);
		expect(reminders(engine)).toEqual([]);
	});
});

describe("sending and saving", () => {
	it("sends the flag to the client when it changes, and not again", () => {
		const engine = engineFor(guarded());
		expect(engine.drainChanges().levelCrossings).toBeUndefined();
		click(engine);
		expect(engine.drainChanges().levelCrossings).toEqual([
			expect.objectContaining({ barriers: "down", manual: true }),
		]);
		expect(engine.drainChanges().levelCrossings).toBeUndefined();
		click(engine);
		expect(engine.drainChanges().levelCrossings).toEqual([
			expect.objectContaining({ barriers: "up", manual: false }),
		]);
	});

	const resume = (engine: Engine): Engine => {
		const saved = parseEngineSnapshot(
			JSON.parse(JSON.stringify(engine.snapshot())),
		);
		const resumed = createEngine({
			map: guarded(),
			timetable: timetable([]),
			snapshot: saved,
		});
		resumed.handle({ type: "run" });
		return resumed;
	};

	it("resumes a session saved while one is down by hand", () => {
		const engine = downByHand();
		const resumed = resume(engine);
		expect(handMarks(resumed)).toEqual([true]);
		runFor(resumed, 900);
		expect(barriers(resumed)).toEqual(["down"]);
		expect(click(resumed)).toEqual({ ok: true });
		runFor(resumed, 11);
		expect(barriers(resumed)).toEqual(["up"]);
	});

	it("resumes a session saved while one is being lowered by hand", () => {
		const engine = engineFor(guarded());
		engine.handle({ type: "run" });
		click(engine);
		runFor(engine, 10);
		const resumed = resume(engine);
		expect(barriers(resumed)).toEqual(["lowering"]);
		runFor(resumed, 25);
		expect(barriers(resumed)).toEqual(["down"]);
		runFor(resumed, 600);
		expect(barriers(resumed)).toEqual(["down"]);
	});

	it("does not warn again after a resume, as the first warning is in the saved log", () => {
		const engine = downByHand();
		const resumed = resume(engine);
		runFor(resumed, 60);
		expect(reminders(resumed)).toHaveLength(1);
	});
});
