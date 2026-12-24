import { describe, expect, it } from "vitest";
import { defined } from "../../railway/__tests__/test-helpers";
import type { Action, TrainSpec } from "../../railway/timetable/types";
import type { Engine } from "../engine";
import { segLength } from "../graph";
import { parseEngineSnapshot } from "../snapshot";
import {
	addTrain,
	cell,
	engineFor,
	frontCell,
	line,
	nameCells,
	passingLoop,
	service,
	TRAIN,
	t,
	timetable,
} from "./fixtures";

/** How RailOS trains run: they obey signals, and nothing else keeps them from harm. */

function running(...args: Parameters<typeof engineFor>): Engine {
	const engine = engineFor(...args);
	engine.handle({ type: "run" });
	return engine;
}

const logOf = (engine: Engine) => engine.drainLog().map((l) => l.text);

const enter = (rear = 0, front = 1): Action => ({
	kind: "startNew",
	time: t("06:00"),
	rear: cell(rear),
	front: cell(front),
});

const leave: Action = {
	kind: "finishExit",
	time: t("06:10"),
	exits: [cell(0)],
};

const trainOf = (engine: Engine, headcode: string) =>
	defined(
		engine.state.trains.find((train) => train.headcode === headcode),
		headcode,
	);

describe("a train ahead on the same track", () => {
	it("is run into when no signal is in between", () => {
		const engine = running(line("X--------->-X"));
		const ahead = addTrain(engine, cell(8), cell(9));
		const behind = addTrain(engine, cell(1), cell(2));
		engine.advance(200);
		expect([ahead.status, behind.status]).toEqual(["crashed", "crashed"]);
		expect(engine.state.counters).toMatchObject({ spads: 0, crashedTrains: 2 });
	});

	it("stops a train the signaller drives", () => {
		const engine = running(line("X--------->-X"));
		addTrain(engine, cell(8), cell(9));
		const behind = addTrain(engine, cell(1), cell(2));
		engine.handle({ type: "takeControl", trainId: behind.id });
		engine.handle({ type: "moveForwards", trainId: behind.id });
		engine.advance(200);
		expect(behind.wait).toBe("train");
		expect(frontCell(engine, behind)).toEqual(cell(7));
		expect(engine.state.counters.crashedTrains).toBe(0);
	});

	function intoBay(platforms: number[]) {
		const map = line("X----PPPP]");
		nameCells(map, platforms, "Bay");
		const engine = running(
			map,
			timetable([
				service("1A01", [
					enter(),
					{ kind: "stop", location: "Bay", arrive: t("06:02") },
					{ kind: "finishRemainHere" },
				]),
			]),
		);
		const standing = addTrain(engine, cell(7), cell(8));
		standing.headcode = "9Z99";
		standing.status = "dwelling";
		engine.advance(200);
		return { engine, train: trainOf(engine, "1A01") };
	}

	it("stops a train at the platform it is due at", () => {
		const { engine, train } = intoBay([5, 6, 7, 8]);
		expect(train.status).toBe("finished");
		expect(frontCell(engine, train)).toEqual(cell(6));
		expect(logOf(engine)).toContainEqual(
			expect.stringContaining("1A01 arrived at Bay"),
		);
		expect(engine.state.counters.crashedTrains).toBe(0);
	});

	it("is run into when it fills that platform", () => {
		const { engine, train } = intoBay([7, 8]);
		expect(train.status).toBe("crashed");
		expect(engine.state.counters.crashedTrains).toBe(2);
	});

	it("keeps a train standing right behind it until the line is clear to the next signal", () => {
		const engine = running(line("X-------->----X"));
		const ahead = addTrain(engine, cell(4), cell(5));
		ahead.status = "dwelling";
		const behind = addTrain(engine, cell(2), cell(3));
		engine.advance(30);
		expect(behind.wait).toBe("train");

		ahead.status = "running";
		engine.advance(60);
		expect(frontCell(engine, ahead)).toEqual(cell(8));
		expect(behind.speed).toBe(0);
		expect(frontCell(engine, behind)).toEqual(cell(3));

		engine.handle({
			type: "setRoute",
			from: cell(9),
			to: cell(14),
			kind: "preferred",
			via: [],
		});
		engine.advance(120);
		expect(behind.wait).toBe("signal");
		expect(frontCell(engine, behind)).toEqual(cell(8));
		expect(engine.state.counters.crashedTrains).toBe(0);
	});

	it("holds a departure behind it, and says so once", () => {
		const map = line("X-PPPP---->---X");
		nameCells(map, [2, 3, 4, 5], "Ashfield");
		const engine = running(
			map,
			timetable([
				service("1A01", [
					enter(2, 3),
					{ kind: "stop", location: "Ashfield", depart: t("06:01") },
					{ ...leave, exits: [cell(14)] },
				]),
			]),
		);
		const ahead = addTrain(engine, cell(4), cell(5));
		ahead.headcode = "9Z99";
		ahead.status = "dwelling";
		engine.advance(150);
		const train = trainOf(engine, "1A01");
		expect(train.status).toBe("dwelling");
		expect(logOf(engine).filter((l) => l.includes("depart"))).toEqual([
			"06:01:00 WARNING: 1A01 can't depart because there is a train in front at Ashfield",
		]);

		engine.handle({ type: "takeControl", trainId: ahead.id });
		engine.handle({ type: "removeTrain", trainId: ahead.id });
		engine.advance(5);
		expect(train.speed).toBeGreaterThan(0);
		expect(logOf(engine)).toContainEqual(
			expect.stringContaining("1A01 departed from Ashfield 1 minute late"),
		);
	});

	it("keeps a train from coming in while the first cell inside is taken", () => {
		const engine = running(
			line("X-----X"),
			timetable([service("1A01", [enter(), { ...leave, exits: [cell(6)] }])]),
		);
		const standing = addTrain(engine, cell(1), cell(2));
		standing.headcode = "9Z99";
		standing.status = "dwelling";
		engine.advance(10);
		expect(engine.state.trains).toHaveLength(1);
		expect(logOf(engine)).toContainEqual(
			expect.stringContaining("its start position is occupied"),
		);
		standing.status = "running";
		engine.advance(20);
		expect(trainOf(engine, "1A01").status).toBe("running");
	});
});

describe("points set against a train", () => {
	/** The loop's upper track joins the main line at (5,0), where the points lie along the main line. */
	function onLoop() {
		const engine = running(passingLoop());
		const train = addTrain(engine, cell(3, 1), cell(4, 1));
		return { engine, train };
	}

	it("derail it once it is on them", () => {
		const { engine, train } = onLoop();
		engine.advance(60);
		expect(train.status).toBe("derailed");
		expect(train.speed).toBe(0);
		expect(frontCell(engine, train)).toEqual(cell(5));
		const front = defined(train.segs.at(-1), "front");
		expect(train.frontM).toBe(segLength(engine.graph, front));
		expect(engine.state.counters).toMatchObject({
			derailments: 1,
			crashedTrains: 0,
		});
		expect(logOf(engine)).toEqual([
			expect.stringContaining("DERAILMENT: 1A01 DERAILED at (5, 0)"),
		]);
		expect(engine.view().trains[0]).toMatchObject({
			status: "derailed",
			next: "derailed",
		});
	});

	it("let it through once thrown", () => {
		const { engine } = onLoop();
		engine.handle({ type: "togglePoints", at: cell(5) });
		engine.advance(200);
		expect(engine.state.trains).toHaveLength(0);
		expect(engine.state.counters.derailments).toBe(0);
	});

	it.each([false, true])(
		"never derail a train that comes at them the other way (thrown: %s)",
		(thrown) => {
			const engine = running(passingLoop());
			if (thrown) {
				engine.handle({ type: "togglePoints", at: cell(5) });
				engine.handle({ type: "togglePoints", at: cell(2) });
			}
			addTrain(engine, cell(7), cell(6));
			engine.advance(200);
			expect(engine.state.trains).toHaveLength(0);
			expect(engine.state.counters.derailments).toBe(0);
		},
	);

	it("leave a wreck the signaller can only remove", () => {
		const { engine, train } = onLoop();
		engine.advance(60);
		const trainId = train.id;
		expect(engine.handle({ type: "takeControl", trainId })).toEqual({
			ok: false,
			message: "Derailed trains cannot be controlled.",
		});
		expect(engine.handle({ type: "removeTrain", trainId })).toEqual({
			ok: true,
		});
		expect(engine.state.trains).toHaveLength(0);
	});

	it("leave a wreck another train can run into", () => {
		const { engine, train } = onLoop();
		engine.advance(60);
		const other = addTrain(engine, cell(2), cell(3));
		engine.advance(60);
		expect([train.status, other.status]).toEqual(["crashed", "crashed"]);
	});

	it("keep a service from starting on them", () => {
		const start: Action = {
			kind: "startNew",
			time: t("06:00"),
			rear: cell(4, 1),
			front: cell(5),
		};
		const engine = running(
			passingLoop(),
			timetable([service("1A01", [start, { ...leave, exits: [cell(7)] }])]),
		);
		engine.advance(10);
		expect(engine.state.trains).toHaveLength(0);
		expect(logOf(engine)).toContainEqual(
			expect.stringContaining("the points there are set against it"),
		);
		engine.handle({ type: "togglePoints", at: cell(5) });
		engine.advance(1);
		expect(engine.state.trains).toHaveLength(1);
	});

	it("do not stop the signaller stepping a train onto them", () => {
		const { engine, train } = onLoop();
		engine.handle({ type: "takeControl", trainId: train.id });
		expect(engine.handle({ type: "stepForward", trainId: train.id })).toEqual({
			ok: true,
		});
		engine.advance(120);
		expect(frontCell(engine, train)).toEqual(cell(5));
		// It has stopped at the end of them, so it derails when it next moves.
		expect(train.status).toBe("waiting");
		engine.handle({ type: "moveForwards", trainId: train.id });
		engine.advance(5);
		expect(train.status).toBe("derailed");
	});
});

describe("buffers", () => {
	it("wreck a train too fast to stop at them", () => {
		const engine = running(line("X------]"));
		const train = addTrain(engine, cell(5), cell(6), { startSpeedKmh: 120 });
		engine.advance(20);
		expect(train.status).toBe("crashed");
		expect(engine.state.counters.crashedTrains).toBe(1);
		expect(logOf(engine)).toContainEqual(
			expect.stringContaining("1A01 CRASHED INTO BUFFERS at (7, 0)"),
		);
	});
});

describe("power", () => {
	const LONG = `X${"-".repeat(40)}X`;
	const start = (spec: Partial<TrainSpec>, map = line(LONG)) => {
		const engine = running(map);
		return { engine, train: addTrain(engine, cell(1), cell(2), spec) };
	};

	it("reaches the rail at 80% of what the timetable gives", () => {
		const { engine, train } = start({ startSpeedKmh: 72 });
		engine.advance(0.1);
		// why: 0.8 × 2,000 kW over 200 t gives each kilogram 8 J a second.
		expect((train.speed ** 2 - 20 ** 2) / 2 / 0.1).toBeCloseTo(8, 6);
	});

	it("is all used from rest, with no limit for grip, as in RailOS", () => {
		const { engine, train } = start({ startSpeedKmh: 0 });
		engine.advance(10);
		// why: RailOS's V² = 2PT ÷ m, which is 12.6 m/s. A limit of 1 m/s² would give under 10.
		expect(train.speed).toBeCloseTo(Math.sqrt(2 * 8 * 10), 6);
	});

	it("lets a train without any coast to a stand", () => {
		const { engine, train } = start({ powerKw: 0, startSpeedKmh: 72 });
		engine.advance(100);
		expect(train.speed).toBeCloseTo(17, 6);
		train.speed = 1;
		engine.advance(40);
		expect(train).toMatchObject({ speed: 0, status: "waiting", wait: "power" });

		const trainId = train.id;
		engine.handle({ type: "takeControl", trainId });
		for (const type of ["moveForwards", "stepForward"] as const) {
			expect(engine.handle({ type, trainId })).toEqual({
				ok: false,
				message: "The train has no power.",
			});
		}
		expect(train.wait).toBe("power");
	});

	it("still brakes without any for a red signal", () => {
		const { engine, train } = start(
			{ powerKw: 0, startSpeedKmh: 72 },
			line("X-------->--X"),
		);
		engine.advance(120);
		expect(train.speed).toBe(0);
		expect(train.wait).toBe("power");
		expect(engine.state.counters.spads).toBe(0);
	});

	it("does not leave a train without any half off the railway", () => {
		const { engine, train } = start(
			{ powerKw: 0, startSpeedKmh: 5 },
			line("X---X"),
		);
		train.speed = 3.5;
		engine.advance(600);
		expect(engine.state.trains).toHaveLength(0);
	});

	it("is needed to leave a platform", () => {
		const map = line("X-PP---X");
		nameCells(map, [2, 3], "Ashfield");
		const engine = running(
			map,
			timetable([
				service(
					"1A01",
					[
						enter(2, 3),
						{ kind: "stop", location: "Ashfield", depart: t("06:01") },
						{ ...leave, exits: [cell(7)] },
					],
					{ train: { ...TRAIN, powerKw: 0 } },
				),
			]),
		);
		engine.advance(300);
		expect(trainOf(engine, "1A01").status).toBe("dwelling");
		expect(engine.state.counters.lateDeps).toBe(0);
		expect(logOf(engine).filter((l) => l.includes("depart"))).toEqual([
			"06:01:00 WARNING: 1A01 can't depart because it has no power at Ashfield",
		]);
	});
});

describe("a saved session", () => {
	it("keeps a derailed train", () => {
		const engine = running(passingLoop());
		addTrain(engine, cell(3, 1), cell(4, 1));
		engine.advance(60);
		const { state } = parseEngineSnapshot(
			JSON.parse(JSON.stringify(engine.snapshot())),
		);
		expect(state.trains[0]?.status).toBe("derailed");
		expect(state.counters.derailments).toBe(1);
	});

	it("from before trains derailed still opens", () => {
		const engine = running(passingLoop());
		addTrain(engine, cell(3, 1), cell(4, 1)).status = "waiting";
		const { state, log } = engine.snapshot();
		const { derailments: _, ...counters } = state.counters;
		const trains = state.trains.map((train) => ({ ...train, wait: "points" }));
		const opened = parseEngineSnapshot({
			state: { ...state, counters, trains },
			log,
		});
		expect(opened.state.counters.derailments).toBe(0);
		expect(opened.state.trains[0]?.wait).toBeNull();
	});
});
