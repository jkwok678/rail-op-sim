import { describe, expect, it } from "vitest";
import { defined } from "../../railway/__tests__/test-helpers";
import type { Map_ } from "../../railway/map/map";
import type { Action } from "../../railway/timetable/types";
import { SIM_DT } from "../clock";
import { createEngine, type Engine } from "../engine";
import { parseEngineSnapshot } from "../snapshot";
import type { Train } from "../types";
import {
	addTrain,
	cell,
	line,
	nameCells,
	service,
	t,
	timetable,
} from "./fixtures";
import { checkEveryCall } from "./invariants";

const LONG = `X${"-".repeat(40)}X`;

/** why: at one step to the hour, an hour between failures means the very next step. */
function running(map: Map_, tt = timetable([])): Engine {
	const engine = checkEveryCall(
		createEngine({
			map,
			timetable: tt,
			chances: { trainFailureStepsPerHour: 1 },
		}),
	);
	engine.handle({ type: "run" });
	return engine;
}

/** Fails every train that can fail, on one step, and returns what was said. */
function failNow(engine: Engine): string[] {
	engine.state.trainFailureHours = 1;
	engine.advance(SIM_DT);
	engine.state.trainFailureHours = 0;
	const said = engine.state.messages.map(({ text }) => text);
	for (const { id } of [...engine.state.messages]) {
		engine.handle({ type: "acknowledge", id });
	}
	return said;
}

const trainOf = (engine: Engine, headcode: string): Train =>
	defined(
		engine.state.trains.find((train) => train.headcode === headcode),
		headcode,
	);

const enter = (rear: number, front: number): Action => ({
	kind: "startNew",
	time: t("06:00"),
	rear: cell(rear),
	front: cell(front),
});

describe("the hours between failures", () => {
	it("can be set only before the clock starts, and only to a whole number up to 9,999", () => {
		const engine = createEngine({ map: line(LONG), timetable: timetable([]) });
		for (const hours of [-1, 1.5, 10_000]) {
			expect(engine.handle({ type: "setTrainFailureRate", hours }).ok).toBe(
				false,
			);
		}
		expect(engine.handle({ type: "setTrainFailureRate", hours: 9999 })).toEqual(
			{ ok: true },
		);
		expect(engine.view().disruptions.trainFailureHours).toBe(9999);
		engine.handle({ type: "run" });
		expect(engine.handle({ type: "setTrainFailureRate", hours: 5 }).ok).toBe(
			false,
		);
		expect(engine.state.trainFailureHours).toBe(9999);
	});

	it("draw nothing at 0", () => {
		const engine = running(line(LONG));
		addTrain(engine, cell(1), cell(2));
		const before = [...engine.state.random];
		engine.advance(60);
		expect(engine.state.random).toEqual(before);
	});

	it("come out right on average", () => {
		const engine = createEngine({
			map: line(LONG),
			timetable: timetable([]),
			chances: { trainFailureStepsPerHour: 25 },
		});
		engine.handle({ type: "setTrainFailureRate", hours: 2 });
		engine.handle({ type: "run" });
		const train = addTrain(engine, cell(1), cell(2), { maxSpeedKmh: 1 });
		const steps = 5000;
		for (let i = 0; i < steps; i++) {
			engine.advance(SIM_DT);
			for (const { id } of [...engine.state.messages]) {
				engine.handle({ type: "acknowledge", id });
			}
			train.failed = false;
		}
		// 1 in 50 of 5,000, give or take three standard deviations.
		expect(engine.state.counters.trainFailures).toBeGreaterThan(70);
		expect(engine.state.counters.trainFailures).toBeLessThan(130);
	});
});

describe("a train that fails", () => {
	it("is reported in the log, on screen and in a message, and counted", () => {
		const map = line("X-P-------X");
		nameCells(map, [2], "Old Street");
		const engine = running(map);
		const train = addTrain(engine, cell(1), cell(2));
		expect(failNow(engine)).toEqual([
			"1A01 has suffered an onboard power failure at Old Street",
		]);
		expect(engine.drainLog()).toMatchObject([
			{
				text: "06:00:00 WARNING: 1A01 suffered an onboard power failure at Old Street",
				screen:
					"06:00:00: 1A01 suffered an onboard power failure at Old Street",
			},
		]);
		expect(train.failed).toBe(true);
		expect(engine.view().trains[0]?.failed).toBe(true);
		expect(engine.state.counters.trainFailures).toBe(1);
	});

	it("coasts to a stand", () => {
		const engine = running(line(LONG));
		const train = addTrain(engine, cell(1), cell(2), { startSpeedKmh: 72 });
		failNow(engine);
		const before = train.speed;
		engine.advance(10);
		expect(before - train.speed).toBeCloseTo(0.3, 6);
		train.speed = 1;
		engine.advance(40);
		expect(train).toMatchObject({ speed: 0, status: "waiting", wait: "power" });
	});

	it("still stops at a red signal", () => {
		const engine = running(line("X-------->--X"));
		const train = addTrain(engine, cell(1), cell(2), { startSpeedKmh: 72 });
		failNow(engine);
		engine.advance(120);
		expect(train.speed).toBe(0);
		expect(engine.state.counters.spads).toBe(0);
	});

	it("still calls at its stop, but cannot leave until repaired", () => {
		const map = line("X----PP------X");
		nameCells(map, [5, 6], "Ashfield");
		const engine = running(
			map,
			timetable([
				service("1A01", [
					enter(1, 2),
					{
						kind: "stop",
						location: "Ashfield",
						arrive: t("06:01"),
						depart: t("06:03"),
					},
					{ kind: "finishExit", time: t("06:10"), exits: [cell(13)] },
				]),
			]),
		);
		engine.advance(45);
		engine.drainLog();
		failNow(engine);
		engine.advance(300);
		const train = trainOf(engine, "1A01");
		expect(train.status).toBe("dwelling");
		expect(engine.drainLog().map((l) => l.text)).toContain(
			"06:03:00 WARNING: 1A01 can't depart because it has no power at Ashfield",
		);

		const trainId = train.id;
		engine.handle({ type: "takeControl", trainId });
		expect(engine.handle({ type: "repairTrain", trainId })).toEqual({
			ok: true,
		});
		engine.handle({ type: "restoreTimetable", trainId });
		engine.advance(300);
		expect(engine.state.trains).toHaveLength(0);
		expect(engine.state.counters.lateDeps).toBe(1);
	});

	it("is due an action once it stands, until the signaller takes it", () => {
		const engine = running(line(LONG));
		const train = addTrain(engine, cell(1), cell(2), { startSpeedKmh: 3 });
		failNow(engine);
		expect(engine.view().actionsDue).toEqual([]);
		engine.advance(60);
		expect(engine.view().actionsDue).toMatchObject([
			{ headcode: "1A01", due: "now" },
		]);
		engine.handle({ type: "takeControl", trainId: train.id });
		expect(engine.view().actionsDue).toEqual([]);
	});

	it("splits into two failed trains that share its power, and each can be repaired", () => {
		const map = line("X-PPPP-X");
		nameCells(map, [2, 3, 4, 5], "Bay");
		const engine = running(
			map,
			timetable([
				service("1A01", [
					enter(2, 3),
					{
						kind: "frontSplit",
						time: t("06:01"),
						newRef: "2B01",
						massPercent: 50,
						powerPercent: 25,
					},
					{ kind: "finishRemainHere" },
				]),
				service(
					"2B01",
					[
						{ kind: "startFromSplit", time: t("06:01"), fromRef: "1A01" },
						{ kind: "finishRemainHere" },
					],
					{ train: undefined },
				),
			]),
		);
		engine.advance(5);
		failNow(engine);
		engine.advance(120);
		for (const [headcode, powerW] of [
			["1A01", 1_500_000],
			["2B01", 500_000],
		] as const) {
			const train = trainOf(engine, headcode);
			expect(train).toMatchObject({ failed: true, powerW });
			engine.handle({ type: "takeControl", trainId: train.id });
			engine.handle({ type: "repairTrain", trainId: train.id });
			expect(train).toMatchObject({ failed: false, powerW });
		}
	});
});

describe("a train cannot fail", () => {
	const cases: { name: string; change: (train: Train) => void }[] = [
		{
			name: "twice",
			change: (train) => {
				train.failed = true;
			},
		},
		{
			name: "without power",
			change: (train) => {
				train.powerW = 0;
			},
		},
		{
			name: "with its timetable finished",
			change: (train) => {
				train.working.done = true;
			},
		},
		{
			name: "once crashed",
			change: (train) => {
				train.status = "crashed";
			},
		},
		{
			name: "once derailed",
			change: (train) => {
				train.status = "derailed";
			},
		},
	];

	it.each(cases)("$name", ({ change }) => {
		const engine = running(line(LONG));
		const train = addTrain(engine, cell(1), cell(2));
		change(train);
		const before = [...engine.state.random];
		expect(failNow(engine)).toEqual([]);
		expect(engine.state.random).toEqual(before);
	});

	it("while any of it is on an exit", () => {
		const engine = running(line(LONG));
		addTrain(engine, cell(0), cell(1));
		expect(failNow(engine)).toEqual([]);
	});

	it("while stopped under signaller control, but can when moving", () => {
		const engine = running(line(LONG));
		const trainId = addTrain(engine, cell(1), cell(2)).id;
		engine.handle({ type: "takeControl", trainId });
		expect(failNow(engine)).toEqual([]);
		engine.handle({ type: "moveForwards", trainId });
		engine.advance(5);
		expect(failNow(engine)).toHaveLength(1);
	});
});

describe("a repair", () => {
	it("needs a failed train, stopped and under signaller control", () => {
		const engine = running(line(LONG));
		const train = addTrain(engine, cell(1), cell(2), { startSpeedKmh: 72 });
		const repair = () =>
			engine.handle({ type: "repairTrain", trainId: train.id });
		expect(repair()).toMatchObject({ message: "The train has not failed." });
		failNow(engine);
		expect(repair()).toMatchObject({
			message: "Take signaller control before repairing the train.",
		});
		engine.handle({ type: "takeControl", trainId: train.id });
		expect(repair()).toMatchObject({
			message: "Train must be stopped before it can be repaired.",
		});
		expect(train.failed).toBe(true);
	});

	it("gives back exactly the power it had, and leaves the train waiting for the signaller", () => {
		const engine = running(line(LONG));
		const train = addTrain(engine, cell(1), cell(2), { startSpeedKmh: 3 });
		const { powerW } = train;
		const trainId = train.id;
		failNow(engine);
		engine.handle({ type: "takeControl", trainId });
		engine.advance(60);
		expect(engine.handle({ type: "moveForwards", trainId }).ok).toBe(false);
		engine.drainLog();

		expect(engine.handle({ type: "repairTrain", trainId })).toEqual({
			ok: true,
		});
		expect(train.powerW).toBe(powerW);
		engine.advance(10);
		expect(train).toMatchObject({ speed: 0, wait: "signaller" });
		expect(engine.state.messages).toEqual([]);
		const [repaired] = engine.drainLog();
		expect(repaired?.level).toBe("info");
		expect(repaired?.text).toContain("1A01 failure repaired at (3, 0)");
		expect(repaired?.screen).toBeUndefined();

		expect(engine.handle({ type: "moveForwards", trainId }).ok).toBe(true);
		engine.advance(5);
		expect(train.speed).toBeGreaterThan(0);
	});
});

describe("calling on", () => {
	function waitingOutside(): { engine: Engine; train: Train } {
		const map = line("-->-PPPP]");
		nameCells(map, [4, 5, 6, 7], "Bay");
		const call: Action = {
			kind: "stop",
			arrive: t("06:05"),
			location: "Bay",
		};
		const engine = running(
			map,
			timetable([
				service("1A01", [enter(6, 7), call, { kind: "finishRemainHere" }]),
				service("2B02", [enter(0, 1), call, { kind: "finishRemainHere" }]),
			]),
		);
		engine.advance(60);
		const train = trainOf(engine, "2B02");
		expect(train.callingOnAllowed).toBe(true);
		return { engine, train };
	}
	const callOn = { type: "callOn", at: cell(2) } as const;

	it("is refused to a failed train until it is repaired", () => {
		const { engine, train } = waitingOutside();
		failNow(engine);
		expect(train.callingOnAllowed).toBe(false);
		expect(engine.handle(callOn).ok).toBe(false);

		const trainId = train.id;
		engine.handle({ type: "takeControl", trainId });
		engine.handle({ type: "repairTrain", trainId });
		engine.advance(1);
		engine.handle({ type: "restoreTimetable", trainId });
		engine.advance(1);
		expect(engine.handle(callOn)).toEqual({ ok: true });
	});

	it("ends when the train fails, and the signal holds it again", () => {
		const { engine, train } = waitingOutside();
		expect(engine.handle(callOn)).toEqual({ ok: true });
		failNow(engine);
		expect(train).toMatchObject({ callingOn: false, allowedCallOnNode: null });
		expect(engine.state.callingOnSignals).toEqual([]);
		engine.advance(60);
		expect(train.speed).toBe(0);
		expect(engine.state.counters.spads).toBe(0);
	});
});

it("a saved session keeps its failed trains and the hours", () => {
	const map = line(LONG);
	const engine = running(map);
	addTrain(engine, cell(1), cell(2));
	failNow(engine);
	engine.state.trainFailureHours = 24;
	const snapshot = parseEngineSnapshot(
		JSON.parse(JSON.stringify(engine.snapshot())),
	);
	expect(snapshot.state).toMatchObject({
		trainFailureHours: 24,
		trains: [{ failed: true }],
		counters: { trainFailures: 1 },
	});
});
