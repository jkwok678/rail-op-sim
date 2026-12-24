import { describe, expect, it } from "vitest";
import { defined } from "../../railway/__tests__/test-helpers";
import type { Map_ } from "../../railway/map/map";
import type { Action, Service } from "../../railway/timetable/types";
import type { Engine } from "../engine";
import { LINKS_PER_NODE } from "../graph";
import type { Train } from "../types";
import {
	addTrain,
	cell,
	engineFor,
	line,
	runFor,
	service,
	TRAIN,
	t,
	timetable,
} from "./fixtures";

/** why: every cell is 100 m, so a train that can only do this takes 12 s over each. */
const SLOW_KMH = 30;
const SLOW = { ...TRAIN, startSpeedKmh: SLOW_KMH, maxSpeedKmh: SLOW_KMH };

const plain = (cells: number) => "-".repeat(cells);

const listed = (engine: Engine) =>
	engine.view().actionsDue.map(({ headcode, due }) => [headcode, due]);

function setLimits(engine: Engine, speedKmh: number): void {
	for (const { paths } of engine.graph.nodes) {
		for (const path of paths) path.speedKmh = speedKmh;
	}
}

/** A train standing with its front at the end of cell 2, and the signal `cells` beyond it. */
function trainBefore(cells: number, beyond = "-X") {
	const engine = engineFor(line(`X--${plain(cells)}>${beyond}`));
	const train = addTrain(engine, cell(1), cell(2));
	train.maxSpeed = SLOW_KMH / 3.6;
	return { engine, train };
}

const enter = (time: string, extra: { signallerControl?: true } = {}) =>
	({
		kind: "startNew",
		time: t(time),
		rear: cell(0),
		front: cell(1),
		...extra,
	}) satisfies Action;

const leave = (exit: number): Action => ({
	kind: "finishExit",
	time: t("07:00"),
	exits: [cell(exit)],
});

function running(map: Map_, services: Service[], seconds: number): Engine {
	const engine = engineFor(map, timetable(services));
	engine.handle({ type: "run" });
	runFor(engine, seconds);
	return engine;
}

const onlyTrain = (engine: Engine): Train =>
	defined(engine.state.trains[0], "train");

describe("how long until a train needs the signaller", () => {
	it("is the distance to its next red signal at the speed RailOS expects", () => {
		const { engine, train } = trainBefore(100);
		train.maxSpeed = 400 / 3.6;
		setLimits(engine, 400);
		// why: 10 km, so 60 + 44√10 = 199 km/h.
		expect(engine.view().actionsDue).toEqual([
			{ headcode: "1A01", due: 3, where: { trainId: train.id } },
		]);
	});

	it("marks a train once it has a whole minute of random delay", () => {
		const { engine, train } = trainBefore(100);
		train.delayS = 59;
		expect(engine.drainChanges().actionsDue?.[0]).not.toHaveProperty("delayed");
		train.delayS = 60;
		expect(engine.drainChanges().actionsDue?.[0]?.delayed).toBe(true);
	});

	it.each([
		{ limited: "the train", max: 60, limits: 400, due: 10 },
		{ limited: "the track", max: 400, limits: 60, due: 10 },
		{ limited: "RailOS's least", max: 400, limits: 10, due: 20 },
		{ limited: "a train slower than that", max: 20, limits: 10, due: 30 },
	])("is held down by $limited", ({ max, limits, due }) => {
		const { engine, train } = trainBefore(100);
		train.maxSpeed = max / 3.6;
		setLimits(engine, limits);
		expect(listed(engine)).toEqual([["1A01", due]]);
	});

	it("takes the mean of the limits ahead", () => {
		const { engine, train } = trainBefore(100);
		train.maxSpeed = 400 / 3.6;
		setLimits(engine, 90);
		for (const node of engine.graph.nodes.slice(53)) {
			for (const path of node.paths) path.speedKmh = 30;
		}
		expect(listed(engine)).toEqual([["1A01", 9]]);
	});

	it.each([0, 5, 30])(
		"does not depend on a present speed of %s m/s",
		(speed) => {
			const { engine, train } = trainBefore(50);
			train.maxSpeed = 120 / 3.6;
			train.speed = speed;
			// why: from a stand it really takes three minutes, not the ten it would at a crawl.
			expect(listed(engine)).toEqual([["1A01", 2]]);
		},
	);

	it.each([
		{ cells: 1, due: "now" },
		{ cells: 2, due: 0 },
		{ cells: 4, due: 0 },
		{ cells: 5, due: 1 },
		{ cells: 299, due: 59 },
	])("shows $cells cells at 30 km/h as $due", ({ cells, due }) => {
		expect(listed(trainBefore(cells).engine)).toEqual([["1A01", due]]);
	});

	it("leaves out a train an hour or more away", () => {
		expect(listed(trainBefore(300).engine)).toEqual([]);
	});

	it("looks past signals that are clear", () => {
		const { engine } = trainBefore(5, `${plain(9)}>-X`);
		expect(listed(engine)).toEqual([["1A01", 1]]);
		engine.handle({ type: "run" });
		engine.handle({
			type: "setRoute",
			from: cell(8),
			to: cell(18),
			kind: "preferred",
			via: [],
		});
		runFor(engine, 1);
		expect(listed(engine)).toEqual([["1A01", 2]]);
	});

	it("is now for a train standing at the signal", () => {
		const { engine } = trainBefore(1);
		engine.handle({ type: "run" });
		runFor(engine, 60);
		expect(engine.state.trains[0]?.wait).toBe("signal");
		expect(listed(engine)).toEqual([["1A01", "now"]]);
	});

	it.each(["crashed", "derailed", "spad"] as const)(
		"is now for a %s train",
		(status) => {
			const { engine, train } = trainBefore(30);
			train.status = status;
			expect(listed(engine)).toEqual([["1A01", "now"]]);
		},
	);

	it.each(["train", "buffers"] as const)(
		"is now for a train stopped away from a station by %s",
		(wait) => {
			const { engine, train } = trainBefore(30);
			train.status = "waiting";
			train.wait = wait;
			expect(listed(engine)).toEqual([["1A01", "now"]]);
		},
	);
});

describe("trains that need nothing", () => {
	it("leaves out one the signaller has stopped, until told to move", () => {
		const { engine, train } = trainBefore(10);
		engine.handle({ type: "takeControl", trainId: train.id });
		expect(listed(engine)).toEqual([]);
		engine.handle({ type: "moveForwards", trainId: train.id });
		expect(listed(engine)).toEqual([["1A01", 2]]);
	});

	it("looks past the red signal the signaller let it pass", () => {
		const { engine, train } = trainBefore(0, `${plain(9)}>-X`);
		engine.handle({ type: "takeControl", trainId: train.id });
		engine.handle({ type: "passRed", trainId: train.id });
		expect(listed(engine)).toEqual([["1A01", 2]]);
	});

	it("leaves out one being called on", () => {
		const { engine, train } = trainBefore(0);
		train.allowedCallOnNode = 3;
		expect(listed(engine)).toEqual([]);
		train.allowedCallOnNode = null;
		train.callingOn = true;
		expect(listed(engine)).toEqual([]);
	});

	it("leaves out one that has finished its service", () => {
		const { engine, train } = trainBefore(5);
		train.working.done = true;
		expect(listed(engine)).toEqual([]);
	});

	it("leaves out one standing with no power", () => {
		const { engine, train } = trainBefore(5);
		train.powerW = 0;
		expect(listed(engine)).toEqual([]);
	});

	it.each([
		{ where: "buffers", tokens: "X-----]" },
		{ where: "an exit", tokens: "X-----X" },
	])("leaves out one that reaches $where first", ({ tokens }) => {
		const engine = engineFor(line(tokens));
		addTrain(engine, cell(1), cell(2));
		expect(listed(engine)).toEqual([]);
	});

	it("leaves out one that circles a loop with no red signal", () => {
		const engine = engineFor(line("X-----X"));
		addTrain(engine, cell(1), cell(2));
		// why: joins the right end of cell 5 to the left end of cell 1.
		engine.graph.next[5 * LINKS_PER_NODE + 5] = { node: 1, entry: 3 };
		expect(listed(engine)).toEqual([]);
	});

	it("leaves out one that comes up behind another train first", () => {
		const { engine } = trainBefore(10);
		const ahead = addTrain(engine, cell(6), cell(7));
		ahead.headcode = "2B02";
		ahead.maxSpeed = SLOW_KMH / 3.6;
		expect(listed(engine)).toEqual([["2B02", 1]]);
	});

	it("leaves out one whose next red signal is in an automatic route", () => {
		const { engine, train } = trainBefore(5, `${plain(5)}X`);
		engine.handle({ type: "run" });
		engine.handle({
			type: "setRoute",
			from: cell(8),
			to: cell(14),
			kind: "auto",
			via: [],
		});
		runFor(engine, 5);
		const ahead = addTrain(engine, cell(10), cell(11));
		ahead.headcode = "2B02";
		ahead.status = "crashed";
		ahead.speed = 0;
		runFor(engine, 1);
		expect(engine.view().signals.map((s) => s.aspect)).toEqual([0]);
		expect(train.status).toBe("running");
		expect(listed(engine)).toEqual([["2B02", "now"]]);
	});
});

describe("trains that call at a station", () => {
	const stopping = (...rest: Action[]) => [
		service("1A01", [enter("06:00"), ...rest], {
			train: SLOW,
		}),
	];
	const platformAt = (gx: number, after: string) =>
		line(`X${plain(gx - 1)}P${after}`, { [gx]: "Barton" });

	const dwelling = (rest: Action[], after = "->-X") => {
		const engine = running(platformAt(4, after), stopping(...rest), 70);
		expect(onlyTrain(engine).status).toBe("dwelling");
		return engine;
	};
	const call = {
		kind: "stop",
		location: "Barton",
		arrive: t("06:01"),
		depart: t("06:10"),
	} satisfies Action;

	it("adds the time until it leaves to the run at 30 km/h", () => {
		const engine = dwelling([call, leave(7)], `${plain(10)}>-X`);
		// why: 8 min 50 s until 06:10, then ten cells of 12 s.
		expect(listed(engine)).toEqual([["1A01", 10]]);
	});

	it("leaves out one with something other than leaving to do there", () => {
		const { depart: _, ...arrival } = call;
		const engine = dwelling([
			arrival,
			{ kind: "changeDirection", time: t("06:05") },
			leave(0),
		]);
		expect(listed(engine)).toEqual([]);
	});

	it("looks past a new description", () => {
		const { depart: _, ...arrival } = call;
		const engine = dwelling([
			arrival,
			{ kind: "changeDescription", time: t("06:05"), description: "Extra" },
			{ kind: "stop", location: "Barton", depart: t("06:10") },
			leave(7),
		]);
		expect(listed(engine)).toEqual([["1A01", 9]]);
	});

	it("leaves out one held by a train right in front", () => {
		const engine = dwelling([call, leave(7)], `${plain(5)}>-X`);
		expect(listed(engine)).toEqual([["1A01", 9]]);
		addTrain(engine, cell(5), cell(6)).status = "crashed";
		runFor(engine, 1);
		expect(onlyTrain(engine).wait).toBe("train");
		expect(listed(engine)).toEqual([["1A01", "now"]]);
		expect(engine.view().actionsDue[0]?.where).not.toEqual({
			trainId: onlyTrain(engine).id,
		});
	});

	it("allows for a stop it has yet to make", () => {
		const engine = running(
			platformAt(20, "->-X"),
			stopping(call, leave(23)),
			5,
		);
		expect(onlyTrain(engine).status).toBe("running");
		expect(listed(engine)).toEqual([["1A01", 10]]);
	});

	it("leaves out one that ends its journey before the signal", () => {
		const { depart: _, ...arrival } = call;
		const engine = running(
			platformAt(20, "->-X"),
			stopping(arrival, { kind: "finishRemainHere" }),
			5,
		);
		expect(onlyTrain(engine).status).toBe("running");
		expect(listed(engine)).toEqual([]);
	});

	it("ignores stops while the signaller drives", () => {
		const engine = running(
			platformAt(20, "->-X"),
			stopping(call, leave(23)),
			5,
		);
		engine.handle({ type: "takeControl", trainId: onlyTrain(engine).id });
		// why: about 21 cells of 12 s, and none of the wait until 06:10.
		expect(listed(engine)).toEqual([["1A01", 4]]);
	});
});

describe("trains yet to enter", () => {
	const entering = (...services: Service[]) =>
		engineFor(line(`X${plain(9)}>-X`), timetable(services));

	it("adds the wait before the next one in at each exit", () => {
		const engine = entering(
			service("1A01", [enter("06:05"), leave(12)], {
				train: SLOW,
				repeat: { intervalMinutes: 10, headcodeIncrement: 2, count: 2 },
			}),
		);
		expect(engine.view().actionsDue).toEqual([
			{ headcode: "1A01", due: 7, where: { gx: 0, gy: 0 } },
		]);
	});

	it("counts from now for one that is overdue but held out", () => {
		const engine = entering(
			service("1A01", [enter("06:05"), leave(12)], { train: SLOW }),
		);
		engine.state.time = t("06:20");
		expect(listed(engine)).toEqual([["1A01", 2]]);
	});

	it("leaves one out while a train stands in the exit", () => {
		const engine = entering(service("1A01", [enter("06:05"), leave(12)]));
		const inside = addTrain(engine, cell(1), cell(0));
		inside.headcode = "2B02";
		expect(listed(engine)).toEqual([]);
	});

	it("takes one entering under signaller control to run at the signaller's speed", () => {
		const engine = entering(
			service("1A01", [enter("06:05", { signallerControl: true })], {
				train: { ...TRAIN, signallerSpeedKmh: SLOW_KMH },
			}),
		);
		expect(listed(engine)).toEqual([["1A01", 7]]);
	});

	it("leaves out a service that has no train to enter", () => {
		const { train: _, ...trainless } = service("1A01", [enter("06:05")]);
		expect(listed(entering(trainless))).toEqual([]);
	});
});

describe("the list", () => {
	/** `count` trains, each before a red signal of its own, the first furthest from its signal. */
	function manyTrains(count: number): Engine {
		const engine = engineFor(line(`X${`--${plain(20)}>`.repeat(count)}-X`));
		for (let i = 0; i < count; i++) {
			const rear = 1 + i * 23;
			const train = addTrain(engine, cell(rear), cell(rear + 1));
			train.headcode = `1A${String(i).padStart(2, "0")}`;
			train.maxSpeed = 9 + i;
		}
		return engine;
	}

	it("runs soonest first", () => {
		expect(listed(manyTrains(4)).map(([headcode]) => headcode)).toEqual([
			"1A03",
			"1A02",
			"1A01",
			"1A00",
		]);
	});

	it("keeps the 20 soonest", () => {
		const headcodes = listed(manyTrains(22)).map(([headcode]) => headcode);
		expect(headcodes).toHaveLength(20);
		expect(headcodes).not.toContain("1A00");
		expect(headcodes).not.toContain("1A01");
	});

	it("is sent only when it reads differently", () => {
		const { engine } = trainBefore(30);
		engine.handle({ type: "run" });
		let last = engine.view().actionsDue;
		engine.drainChanges();
		const sends: number[] = [];
		for (let second = 0; second < 40; second++) {
			runFor(engine, 1);
			const { actionsDue } = engine.drainChanges();
			expect(engine.view().actionsDue).toEqual(actionsDue ?? last);
			if (!actionsDue) continue;
			expect(actionsDue).not.toEqual(last);
			last = actionsDue;
			sends.push(second);
		}
		expect(sends.length).toBeGreaterThan(0);
		expect(sends.length).toBeLessThan(10);
	});
});
