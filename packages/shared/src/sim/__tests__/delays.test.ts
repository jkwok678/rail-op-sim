import { beforeEach, describe, expect, it, vi } from "vitest";
import { defined } from "../../railway/__tests__/test-helpers";
import type { Action, Service } from "../../railway/timetable/types";
import { delayDeparture } from "../delays";
import type { DisruptionLevel } from "../disruptions";
import { createEngine, type Engine } from "../engine";
import { PerformanceLog } from "../log";
import { parseEngineSnapshot } from "../snapshot";
import {
	addTrain,
	cell,
	engineFor,
	line,
	nameCells,
	service,
	t,
	timetable,
} from "./fixtures";

/** why: a test names the numbers it needs, and any draw past them is a real one. */
const draws = vi.hoisted(() => {
	const next: number[] = [];
	return { next, count: 0 };
});
vi.mock("../random", async (original) => {
	const real = await original<typeof import("../random")>();
	return {
		...real,
		randomBelow: (...args: Parameters<typeof real.randomBelow>) => {
			draws.count++;
			return draws.next.shift() ?? real.randomBelow(...args);
		},
	};
});
const draw = (...values: number[]) => {
	draws.next.push(...values);
};

beforeEach(() => {
	draws.next.length = 0;
	draws.count = 0;
});

describe("the rules for one stop", () => {
	const NOW = t("06:10");

	/** A train that has just arrived, booked away `bookedIn` seconds from now. */
	function stopAt({
		mode = "moderate",
		bookedIn = 0,
		dwell = 0,
		had = 0,
		lastDelayAt = null,
	}: {
		mode?: DisruptionLevel;
		bookedIn?: number;
		dwell?: number;
		had?: number;
		lastDelayAt?: number | null;
	}) {
		const engine = createEngine({
			map: line("X--X"),
			timetable: timetable([]),
		});
		const train = addTrain(engine, cell(0), cell(1));
		engine.state.time = NOW;
		engine.state.delayMode = mode;
		engine.state.lastDelayAt = lastDelayAt;
		train.delayS = had;
		train.working.lastActionAt = NOW;
		const log = new PerformanceLog(engine.state.counters);
		const booked = NOW + bookedIn;
		const release = delayDeparture({ state: engine.state, log }, train, {
			location: "Old Street",
			arrivedAt: NOW,
			booked,
			dwell,
			releaseAt: Math.max(booked, NOW + dwell),
		});
		return {
			train,
			late: release - booked,
			state: engine.state,
			lines: log.lines,
		};
	}
	// why: 3 * ln(3000 / 300) is 6.908 minutes.
	const MODERATE_300 = 414;

	it.each([
		["minor", 1, 684],
		["minor", 1100, 0],
		["minor", 2000, 0],
		["moderate", 300, MODERATE_300],
		["moderate", 0, 0],
		["moderate", 3000, 0],
		["major", 1, 2938],
		["major", 3499, 0],
	] as const)("%s, drawing %i, gives %i seconds", (mode, r, seconds) => {
		draw(r);
		const { train, late } = stopAt({ mode });
		expect(train.delayS).toBe(seconds);
		expect(late).toBe(seconds);
	});

	it("gives nothing in the five minutes after a delay to any train", () => {
		draw(300, 300);
		expect(stopAt({ lastDelayAt: NOW - 300 }).train.delayS).toBe(0);
		expect(stopAt({ lastDelayAt: NOW - 301 }).train.delayS).toBe(MODERATE_300);
	});

	it("takes the booked stand off, then counts what is left from the arrival", () => {
		draw(300);
		const { train, late, lines } = stopAt({ bookedIn: 100 });
		expect(late).toBe(MODERATE_300 - 100 - 100);
		expect(train.delayS).toBe(late);
		expect(lines[0]?.text).toContain("by 3 minutes");
	});

	it("takes the shortest dwell off a train that is already late", () => {
		draw(300);
		const { late } = stopAt({ bookedIn: -600, dwell: 60 });
		expect(late).toBe(600 + MODERATE_300 - 60);
	});

	it("comes to nothing within the booked stand", () => {
		draw(1);
		const { train, late, state } = stopAt({ mode: "minor", bookedIn: 20 * 60 });
		expect([train.delayS, late]).toEqual([0, 0]);
		expect(state.lastDelayAt).toBeNull();
		expect(state.messages).toEqual([]);
	});

	it("shrinks a delay the train brought by the stand, and adds only what is over it", () => {
		draw(0, 300);
		expect(stopAt({ bookedIn: -400, dwell: 60, had: 400 }).train.delayS).toBe(
			340,
		);
		const { train, lines } = stopAt({ bookedIn: -400, dwell: 60, had: 400 });
		expect(train.delayS).toBe(MODERATE_300 - 60);
		// why: only 14 seconds of it is new, so it is not reported.
		expect(lines).toEqual([]);
	});

	it("forgets a delay the train has since made up", () => {
		draw(0);
		expect(stopAt({ bookedIn: 30, had: 400 }).train.delayS).toBe(0);
	});

	it("keeps a delay shrinking once the setting is off, and draws nothing", () => {
		const { train } = stopAt({
			mode: "none",
			bookedIn: -400,
			dwell: 60,
			had: 400,
		});
		expect(train.delayS).toBe(340);
		expect(draws.count).toBe(0);
	});

	it.each([
		// why: 1.5 * ln(2000 / 800) is 82 seconds.
		["minor", [800], "by 1 minute", "of a minor technical issue"],
		["moderate", [300], "by 6 minutes", "of a minor problem"],
		["major", [1, 0], "by 48 minutes", "a driver is awaited"],
		["major", [1, 23], "by 48 minutes", "of a shortage of on train crew"],
	] as const)(
		"%s, drawing %j, is told as RailOS does",
		(mode, drawn, by, why) => {
			draw(...drawn);
			const { state, lines } = stopAt({ mode });
			const screen = `1A01 delayed at Old Street ${by}`;
			expect(lines).toEqual([
				{
					time: NOW,
					level: "warning",
					text: `06:10:00 WARNING: ${screen} because ${why}`,
					screen: `06:10:00: ${screen}`,
				},
			]);
			expect(state.messages).toEqual([
				{ id: 1, text: `${screen} because ${why}` },
			]);
			expect(state.lastDelayAt).toBe(NOW);
		},
	);
});

const enter: Action = {
	kind: "startNew",
	time: t("06:00"),
	rear: cell(0),
	front: cell(1),
};
const leave: Action = {
	kind: "finishExit",
	time: t("06:05"),
	exits: [cell(6)],
};
const call = (location: string, arrive: string, depart: string): Action => ({
	kind: "stop",
	location,
	arrive: t(arrive),
	depart: t(depart),
});

function railway(...services: Service[]) {
	const map = line("X-P-P-X");
	nameCells(map, [2], "Ashfield");
	nameCells(map, [4], "Barton");
	return { map, timetable: timetable(services) };
}
const through = () =>
	railway(
		service("1A01", [
			enter,
			call("Ashfield", "06:01", "06:02"),
			call("Barton", "06:03", "06:04"),
			leave,
		]),
	);

/** Runs on for `seconds`, closing each message as it comes. */
function runOn(engine: Engine, seconds: number): void {
	const end = engine.state.time + seconds;
	while (engine.state.time < end - 0.01) {
		engine.advance(end - engine.state.time);
		for (const { id } of [...engine.state.messages]) {
			engine.handle({ type: "acknowledge", id });
		}
	}
}

function start(
	{ map, timetable: tt }: ReturnType<typeof railway>,
	mode: DisruptionLevel = "major",
): Engine {
	const engine = engineFor(map, tt);
	engine.handle({ type: "setDelayMode", mode });
	engine.handle({ type: "run" });
	return engine;
}

describe("delays in a session", () => {
	it("hold the train and the clock, and show on the train", () => {
		draw(300);
		const engine = start(through(), "moderate");
		engine.advance(600);
		const { state } = engine;
		const train = defined(state.trains[0], "train");
		const { arrivedAt, releaseAt } = train.working;
		expect(state.time).toBeCloseTo(defined(arrivedAt) + 0.1);
		const mins = Math.floor((defined(releaseAt) - t("06:02")) / 60);
		expect(mins).toBeGreaterThan(0);
		expect(engine.view()).toMatchObject({
			message: {
				text: expect.stringContaining(`1A01 delayed at Ashfield by ${mins}`),
			},
			trains: [{ randomDelayMins: mins }],
			counters: { randomDelayMins: 0 },
			disruptions: { delays: "moderate" },
		});
	});

	it("are drawn once a stop, and never by looking at the actions due", () => {
		draw(0, 0);
		const engine = start(through());
		for (let i = 0; i < 400; i++) {
			engine.advance(1);
			engine.view();
		}
		expect(engine.state.trains).toEqual([]);
		expect(draws.count).toBe(2);
	});

	it("are drawn once a stop when control is taken and given back", () => {
		draw(300);
		const engine = start(through(), "moderate");
		runOn(engine, 60);
		const train = defined(engine.state.trains[0], "train");
		const before = train.working.releaseAt;
		engine.handle({ type: "takeControl", trainId: 1 });
		runOn(engine, 10);
		engine.handle({ type: "restoreTimetable", trainId: 1 });
		runOn(engine, 10);
		expect(train.working.releaseAt).toBe(before);
		expect(draws.count).toBe(1);
	});

	it("carry to the next stop, less its stand, and are counted at both", () => {
		draw(1, 0);
		// why: no time booked at Barton or on the way, so none of the delay is made up.
		const engine = start(
			railway(
				service("1A01", [
					enter,
					call("Ashfield", "06:01", "06:02"),
					call("Barton", "06:02", "06:02"),
					leave,
				]),
			),
		);
		runOn(engine, 60);
		const train = defined(engine.state.trains[0], "train");
		const had = train.delayS;
		expect(had).toBeGreaterThan(40 * 60);
		runOn(engine, 3600);
		expect(train.delayS).toBe(had - 30);
		const { counters } = engine.state;
		expect(counters.lateDeps).toBe(2);
		expect(counters.randomDelayMins * 60).toBeCloseTo(had + had - 30);
	});

	it("go with the train into its next service", () => {
		draw(1, 0, 0);
		const engine = start(
			railway(
				service("1A01", [
					enter,
					call("Ashfield", "06:01", "06:02"),
					{ kind: "stop", location: "Barton", arrive: t("06:03") },
					{ kind: "finishNewService", time: t("06:04"), nextRef: "2B01" },
				]),
				{
					ref: "2B01",
					actions: [
						{ kind: "startNewService", time: t("06:04"), fromRef: "1A01" },
						{ kind: "stop", location: "Barton", depart: t("06:05") },
						leave,
					],
				},
			),
		);
		runOn(engine, 60);
		const train = defined(engine.state.trains[0], "train");
		const had = train.delayS;
		expect(had).toBeGreaterThan(0);
		while (train.headcode === "1A01") runOn(engine, 1);
		expect(train.headcode).toBe("2B01");
		runOn(engine, 1);
		// why: the slack booked at Barton makes some of it up, and the rest is still this train's.
		const { delayS } = train;
		expect(delayS).toBe(
			Math.round(defined(train.working.releaseAt) - t("06:05")),
		);
		expect(delayS).toBeGreaterThan(40 * 60);
		expect(delayS).toBeLessThan(had);
		runOn(engine, 600);
		expect(engine.state.counters.lateDeps).toBe(2);
		expect(engine.state.counters.randomDelayMins * 60).toBeCloseTo(
			had + delayS,
		);
	});

	it("are not drawn for a train that starts at the station, or a stop with no booked departure", () => {
		const engine = start(
			railway(
				service("1A01", [
					{ kind: "startNew", time: t("06:00"), rear: cell(1), front: cell(2) },
					{ kind: "stop", location: "Ashfield", depart: t("06:02") },
					{ kind: "stop", location: "Barton", arrive: t("06:03") },
					leave,
				]),
			),
		);
		runOn(engine, 600);
		expect(engine.state.trains).toEqual([]);
		expect(draws.count).toBe(0);
	});

	it("draw nothing while the setting is off", () => {
		const engine = start(through(), "none");
		const { random } = engine.snapshot().state;
		runOn(engine, 600);
		expect(engine.state.trains).toEqual([]);
		expect(engine.state.random).toEqual(random);
	});

	it("log a change of the setting, and only a change", () => {
		const engine = engineFor(line("X--X"));
		for (const mode of ["none", "minor", "minor", "major", "none"] as const) {
			expect(engine.handle({ type: "setDelayMode", mode })).toEqual({
				ok: true,
			});
		}
		expect(engine.drainLog().map((l) => l.text)).toEqual([
			"06:00:00: Minor random delays selected",
			"06:00:00: Major random delays selected",
			"06:00:00: No random delays selected",
		]);
	});

	it("play on the same from a save", () => {
		const { map } = through();
		const tt = timetable([
			service(
				"1A01",
				[
					enter,
					call("Ashfield", "06:01", "06:02"),
					call("Barton", "06:03", "06:04"),
					leave,
				],
				{ repeat: { intervalMinutes: 10, headcodeIncrement: 1, count: 20 } },
			),
		]);
		const straight = start({ map, timetable: tt });
		while (straight.state.lastDelayAt === null) straight.advance(1);
		for (let i = 0; i < 3; i++) {
			const saved = JSON.parse(JSON.stringify(straight.snapshot()));
			const resumed = createEngine({
				map,
				timetable: tt,
				snapshot: parseEngineSnapshot(saved),
			});
			resumed.state.run = "running";
			runOn(straight, 3000);
			runOn(resumed, 3000);
			expect(resumed.snapshot()).toEqual(straight.snapshot());
		}
		expect(straight.state.counters.randomDelayMins).toBeGreaterThan(5);
	}, 30_000);
});
