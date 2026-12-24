import { describe, expect, it } from "vitest";
import { defined } from "../../railway/__tests__/test-helpers";
import { Map_ } from "../../railway/map/map";
import type { Cell } from "../../railway/timetable/types";
import type { Chances } from "../chances";
import { SIM_DT } from "../clock";
import { createEngine, type Engine } from "../engine";
import { nodeAt, nodeOf } from "../graph";
import { parseEngineSnapshot } from "../snapshot";
import { plainTrackOf } from "../speedRestrictions";
import {
	addTrain,
	cell,
	crossingLines,
	line,
	linkedLine,
	passingLoop,
	place,
	t,
	timetable,
} from "./fixtures";
import { checkEveryCall } from "./invariants";

const START = t("06:00");
const HOUR = 3600;
/** why: the fewest days give the commonest restriction allowed, one minute in two, and `NEVER` gives none, so no test rests on a lucky seed. */
const OFTEN = 0;
const NEVER = 1e12;

const chancesOf = (days: number): Partial<Chances> => ({
	trackDays: { minor: days, moderate: days, major: days },
});

function restricting(map: Map_, days = OFTEN, seed = 0): Engine {
	const engine = checkEveryCall(
		createEngine({
			map,
			timetable: timetable([]),
			seed,
			chances: chancesOf(days),
		}),
	);
	engine.handle({ type: "setFailureMode", mode: "major" });
	return engine;
}

const nodeOn = (engine: Engine, at: Cell) =>
	defined(nodeAt(engine.graph, at) ?? undefined, "node");
const closeAll = (engine: Engine) => {
	for (const { id } of [...engine.state.messages])
		engine.handle({ type: "acknowledge", id });
};
const restrict = (engine: Engine, at: Cell) =>
	engine.state.failures.push({
		node: nodeOn(engine, at),
		failedAt: engine.state.time,
		repairAt: engine.state.time + HOUR,
	});

/** why: the generator moves only when something is rolled, so this finds the steps that made a check. */
function checksWithin(engine: Engine, seconds: number): number[] {
	const at: number[] = [];
	const end = engine.state.time + seconds;
	while (engine.state.time < end) {
		const before = String(engine.state.random);
		engine.advance(SIM_DT);
		if (String(engine.state.random) !== before) at.push(engine.state.time);
		closeAll(engine);
	}
	return at;
}

function untilRestricted(engine: Engine): void {
	engine.handle({ type: "run" });
	for (let i = 0; i < 100 && engine.state.failures.length === 0; i++)
		engine.advance(60);
}

describe("plain track", () => {
	const kindsIn = (map: Map_) => {
		const { graph } = createEngine({ map, timetable: timetable([]) });
		return new Set(plainTrackOf(graph).map((id) => nodeOf(graph, id).kind));
	};

	it("is straight, directed and curved, and nothing else", () => {
		const map = new Map_();
		place(map, 0, 5, "directed", "DIRECTEDLEFT");
		place(map, 2, 5, "bridgeUnderpass", "UNDERPASS1");
		map.makeTrackList();
		expect(kindsIn(map)).toEqual(new Set(["directed"]));
		expect(kindsIn(passingLoop())).toEqual(new Set(["straight", "curved"]));
		for (const other of [
			linkedLine(),
			crossingLines(),
			crossingLines({ flyover: true }),
			line("[>-X"),
		])
			expect(kindsIn(other)).toEqual(new Set(["straight"]));
	});

	it("still counts with a platform, a level crossing or a name", () => {
		const { graph } = createEngine({
			map: line("X-PL>X", { 1: "Ashfield" }),
			timetable: timetable([]),
		});
		expect(plainTrackOf(graph).map((id) => nodeOf(graph, id).cell)).toEqual([
			cell(1),
			cell(2),
			cell(3),
		]);
	});
});

describe("the check for a restriction", () => {
	it("comes on the minute, and does not drift", () => {
		const engine = restricting(line("X-->--X"), NEVER);
		engine.handle({ type: "run" });
		const at = checksWithin(engine, 2 * HOUR + 1);
		expect(at).toHaveLength(120);
		at.forEach((time, i) => {
			expect(Math.abs(time - START - (i + 1) * 60)).toBeLessThan(SIM_DT * 1.01);
		});
	});

	it("comes at the same time in a session saved part way through a minute", () => {
		const engine = restricting(line("X-->--X"), NEVER);
		engine.handle({ type: "run" });
		engine.advance(90);
		const resumed = createEngine({
			map: line("X-->--X"),
			timetable: timetable([]),
			chances: chancesOf(NEVER),
			snapshot: parseEngineSnapshot(
				JSON.parse(JSON.stringify(engine.snapshot())),
			),
		});
		resumed.handle({ type: "run" });
		const at = checksWithin(resumed, 60);
		expect(at).toEqual(checksWithin(engine, 60));
		expect(at).toHaveLength(1);
	});

	it("comes once after a jump of the clock", () => {
		const engine = restricting(line("X-->--X"), NEVER);
		engine.handle({ type: "run" });
		engine.advance(10);
		engine.handle({ type: "pause" });
		engine.handle({ type: "jumpClock", minutes: 60 });
		engine.handle({ type: "run" });
		expect(checksWithin(engine, 40)).toHaveLength(1);
	});

	it.each([
		["failures are off", line("X-->--X"), true, true],
		["the clock has not started", line("X-->--X"), false, false],
		["there is no plain track", line("X>X"), true, false],
	] as const)("draws nothing while %s", (_, map, run, off) => {
		const engine = restricting(map);
		if (off) engine.handle({ type: "setFailureMode", mode: "none" });
		if (run) engine.handle({ type: "run" });
		const before = [...engine.state.random];
		engine.advance(HOUR);
		expect(engine.state.time).toBeCloseTo(START + (run ? HOUR : 0), 3);
		expect(engine.state.random).toEqual(before);
		expect(engine.state.failures).toEqual([]);
	});

	it.each([
		["never more than one minute in two", 0, 1 / 2],
		["days × 1,440 ÷ pieces, rounded down", (3.9 * 4) / 1440, 1 / 3],
	])(
		"has a chance of %s",
		(_, days, expected) => {
			const engine = restricting(line("X-->--X"), days);
			engine.handle({ type: "run" });
			let hits = 0;
			const minutes = 2000;
			for (let i = 0; i < minutes; i++) {
				engine.state.failures.length = 0;
				// why: straight to the step that crosses into the next minute.
				engine.state.time = START + i * 60 + 59.95;
				engine.advance(SIM_DT);
				hits += engine.state.failures.length;
				closeAll(engine);
			}
			expect(Math.abs(hits / minutes - expected)).toBeLessThan(0.05);
		},
		30_000,
	);

	it("does nothing when the piece it picks is already restricted", () => {
		const engine = restricting(line("X>-X"));
		restrict(engine, cell(2));
		engine.handle({ type: "run" });
		engine.advance(1800);
		expect(engine.state.failures).toHaveLength(1);
		expect(engine.state.messages).toEqual([]);
	});
});

describe("a restriction", () => {
	it("is told on the log, on screen and in a message, and is lifted later", () => {
		const engine = restricting(line("X>PX", { 2: "Ashfield" }));
		untilRestricted(engine);
		const failure = defined(engine.state.failures[0], "restriction");
		expect(failure.node).toBe(nodeOn(engine, cell(2)));
		expect(engine.drainLog().at(-1)).toMatchObject({
			level: "warning",
			text: expect.stringMatching(
				/^06:\d\d:00 WARNING: Temporary Speed Restriction at Ashfield$/,
			),
			screen: expect.stringMatching(
				/: Temporary Speed Restriction at Ashfield$/,
			),
		});
		expect(engine.state.messages.map((m) => m.text)).toEqual([
			"Temporary Speed Restriction imposed at Ashfield. Speed limit of 10km/hour applies until track repaired.",
		]);
		const minutes = (failure.repairAt - failure.failedAt) / 60;
		expect(minutes).toBeGreaterThanOrEqual(10);
		expect(minutes).toBeLessThanOrEqual(179);

		closeAll(engine);
		engine.handle({ type: "setFailureMode", mode: "none" });
		engine.advance(3 * HOUR);
		expect(engine.state.failures).toEqual([]);
		const lifted =
			"Temporary Speed Restriction at Ashfield lifted, track restored to full working order";
		expect(engine.drainLog().at(-1)).toMatchObject({
			level: "info",
			text: expect.stringContaining(lifted),
			screen: expect.stringContaining(lifted),
		});
		expect(engine.state.messages.map((m) => m.text)).toEqual([`${lifted}.`]);
	});

	it("does not stop a route being set over it", () => {
		const engine = restricting(line("X>--X"), NEVER);
		restrict(engine, cell(2));
		expect(
			engine.handle({
				type: "setRoute",
				from: cell(1),
				to: cell(4),
				kind: "preferred",
				via: [],
			}),
		).toEqual({ ok: true });
	});
});

describe("a fast train and a restriction", () => {
	const LIMIT = 10 / 3.6;
	/** why: brakes weak enough to need several pieces of track to slow down in. */
	const fastTrain = (engine: Engine) => {
		const train = addTrain(engine, cell(1), cell(2), { brakeForceTonnes: 20 });
		train.speed = 30;
		return train;
	};
	const LONG = `X${"-".repeat(20)}X`;

	it.each([
		["just ahead of it", 3],
		["under it", 2],
	])("brakes at its full rate for one %s, and does not stop dead", (_, gx) => {
		const engine = restricting(line(LONG), NEVER);
		const train = fastTrain(engine);
		engine.handle({ type: "run" });
		engine.advance(SIM_DT);
		restrict(engine, cell(gx));
		const node = nodeOn(engine, cell(gx));
		const fullBrake = train.brakeRate * SIM_DT;
		let before = train.speed;
		engine.advance(SIM_DT);
		expect(before - train.speed).toBeCloseTo(fullBrake);
		for (let left = false; !left; ) {
			before = train.speed;
			engine.advance(SIM_DT);
			expect(before - train.speed).toBeLessThanOrEqual(fullBrake + 1e-9);
			expect(train.speed).toBeGreaterThanOrEqual(LIMIT - 1e-9);
			left = !train.segs.some((s) => s.node <= node);
		}
		engine.advance(20);
		expect(train.speed).toBeGreaterThan(LIMIT * 2);
	});

	it("keeps to 10 km/h over one it had room to brake for, without stopping", () => {
		const engine = restricting(line(LONG), NEVER);
		const train = fastTrain(engine);
		restrict(engine, cell(15));
		const node = nodeOn(engine, cell(15));
		engine.handle({ type: "run" });
		const over: number[] = [];
		while (train.segs.every((s) => s.node <= node + 3)) {
			const wasOn = train.segs.some((s) => s.node === node);
			engine.advance(SIM_DT);
			// why: the step that reaches it is still braking for it.
			if (wasOn && train.segs.some((s) => s.node === node))
				over.push(train.speed);
		}
		expect(over.length).toBeGreaterThan(0);
		expect(Math.max(...over)).toBeLessThanOrEqual(LIMIT + 1e-6);
		expect(Math.min(...over)).toBeGreaterThan(LIMIT * 0.9);
	});
});
