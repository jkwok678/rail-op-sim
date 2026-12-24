import { describe, expect, it } from "vitest";
import { defined } from "../../railway/__tests__/test-helpers";
import type { Action } from "../../railway/timetable/types";
import { createEngine, emptyCounters } from "../engine";
import { emptyScoring, NO_MAX_LATENESS, scanMaxLateness } from "../lateness";
import {
	NO_SCORE_MESSAGE,
	overallScore,
	performanceAt,
	ratingFor,
} from "../score";
import { parseEngineSnapshot } from "../snapshot";
import type { Counters, LogLine, ScoringBasis } from "../types";
import {
	cell,
	engineFor,
	line,
	nameCells,
	runFor,
	service,
	t,
	timetable,
} from "./fixtures";
import savedSession from "./session-2026-12-22.json";

const NONE = { count: 0, lateMins: 0 };
const counters = (over: Partial<Counters>): Counters => ({
	...emptyCounters(),
	...over,
});
const percentOf = (c: Counters, unreached = NONE, excess = 0) => {
	const score = overallScore(c, unreached, excess);
	return score.scored ? score.percent : null;
};

describe("overall score", () => {
	it("is perfect with nothing late or missed", () => {
		const score = overallScore(
			counters({ onTimeArrivals: 4, onTimeDeps: 4 }),
			NONE,
			0,
		);
		expect(score).toEqual({ scored: true, percent: 100, rating: "Perfect!" });
	});

	it("scores late arrivals and departures by their average over all events", () => {
		// 8 events, 10 minutes late: 100 * exp(-0.1732 * 10 / 8) = 80.5
		const c = counters({
			onTimeArrivals: 2,
			lateArrivals: 2,
			totLateArrMins: 6,
			onTimeDeps: 3,
			lateDeps: 1,
			totLateDepMins: 4,
		});
		expect(overallScore(c, NONE, 0)).toEqual({
			scored: true,
			percent: 80,
			rating: "Good",
		});
	});

	it("truncates to a whole percent and does not round", () => {
		// 100 * exp(-0.1732 * 3 / 10) = 94.9, which a round would call 95 and Excellent
		const c = counters({
			onTimeArrivals: 9,
			lateArrivals: 1,
			totLateArrMins: 3,
		});
		expect(overallScore(c, NONE, 0)).toEqual({
			scored: true,
			percent: 94,
			rating: "Very good",
		});
	});

	it("drops the fraction of arrival and departure minutes before scoring, as the C++ int does", () => {
		// 3.2 minutes late on one event: 3 gives 100 * exp(-0.5196) = 59.5 and 3.2 would give 57.5
		expect(percentOf(counters({ lateArrivals: 1, totLateArrMins: 3.2 }))).toBe(
			59,
		);
	});

	it("takes random delays off arrival and departure lateness, down to none, and off nothing else", () => {
		const c = counters({
			lateArrivals: 1,
			totLateArrMins: 2,
			lateDeps: 1,
			totLateDepMins: 8,
		});
		// 2 events, 10 - 6 = 4 minutes: 100 * exp(-0.1732 * 4 / 2) = 70.7
		expect(percentOf({ ...c, randomDelayMins: 6.9 })).toBe(70);
		expect(percentOf({ ...c, randomDelayMins: 30 })).toBe(100);
		const exits = counters({ lateExits: 1, totLateExitMins: 15 });
		expect(percentOf({ ...exits, randomDelayMins: 30 })).toBe(7);
	});

	it("scores missed stops, SPAD risks and incorrect exits as a share of events", () => {
		// 20 events, one missed stop: 100 * exp(-17.33 / 20) = 42.0
		const c = counters({
			onTimeArrivals: 10,
			onTimeDeps: 10,
			missedStops: 1,
		});
		expect(percentOf(c)).toBe(42);
		expect(percentOf({ ...c, missedStops: 0, spadRisks: 1 })).toBe(42);
		expect(percentOf({ ...c, missedStops: 0, incorrectExits: 1 })).toBe(42);
	});

	it("charges 15 minutes for each skipped, other missed and unexpected event", () => {
		// 10 events, 30 minutes: 100 * exp(-0.1732 * 30 / 10) = 59.5
		const base = counters({ onTimeArrivals: 5, onTimeDeps: 5 });
		expect(percentOf({ ...base, skippedEvents: 2 })).toBe(59);
		expect(percentOf({ ...base, otherMissedEvents: 2 })).toBe(59);
		expect(percentOf({ ...base, unexpectedExits: 2 })).toBe(59);
		expect(percentOf(base, NONE, 2)).toBe(59);
	});

	it("counts unreached locations as events and their lateness as minutes", () => {
		// 2 events, 10 minutes: 100 * exp(-0.1732 * 10 / 2) = 42.0
		const c = counters({ onTimeArrivals: 1 });
		expect(percentOf(c, { count: 1, lateMins: 10 })).toBe(42);
	});

	it("counts exits as events and their lateness as minutes, and leaves passes out", () => {
		const exits = counters({ lateExits: 1, totLateExitMins: 15 });
		expect(percentOf(exits)).toBe(7);
		const passes = counters({ latePasses: 4, totLatePassMins: 40 });
		expect(overallScore(passes, NONE, 0)).toEqual({
			scored: false,
			message: NO_SCORE_MESSAGE,
		});
	});

	it("combines every part", () => {
		const c = counters({
			onTimeArrivals: 3,
			lateArrivals: 1,
			totLateArrMins: 4,
			onTimeDeps: 3,
			lateDeps: 1,
			totLateDepMins: 2,
			onTimeExits: 1,
			lateExits: 1,
			totLateExitMins: 5,
			otherMissedEvents: 1,
			skippedEvents: 1,
			missedStops: 1,
			spadRisks: 1,
		});
		// events 12; late 6 + 7 + 5 + 15 * (1 + 1 + 0.4) = 54; faults 2
		// 100 * exp(-0.1732 * 54 / 12) * exp(-17.33 * 2 / 12) = 2.55
		expect(overallScore(c, { count: 2, lateMins: 7 }, 0.4)).toEqual({
			scored: true,
			percent: 2,
			rating: "Abysmal",
		});
	});

	it("gives 5 for a SPAD or a derailment, whatever else happened", () => {
		const c = counters({ onTimeArrivals: 4, onTimeDeps: 4 });
		for (const over of [{ spads: 1 }, { derailments: 1 }]) {
			expect(overallScore({ ...c, ...over }, NONE, 0)).toEqual({
				scored: true,
				percent: 5,
				rating: "Disastrous - potential loss of life",
			});
		}
		expect(overallScore(counters({ spads: 1 }), NONE, 0)).toEqual({
			scored: true,
			percent: 5,
			rating: "Disastrous - potential loss of life",
		});
	});

	it("gives 0 for a crash, over a SPAD", () => {
		const c = counters({ onTimeArrivals: 4, crashedTrains: 2, spads: 1 });
		expect(overallScore(c, NONE, 0)).toEqual({
			scored: true,
			percent: 0,
			rating: "Catastrophic - loss of life",
		});
	});

	it("gives no score without events, a crash, a SPAD or a derailment", () => {
		expect(overallScore(counters({}), NONE, 0)).toEqual({
			scored: false,
			message:
				"There were no timetabled departures, arrivals or exits so there is insufficient information to provide a performance score or rating",
		});
	});

	it("rates Dire from 5 to 9 and Abysmal below 5 when nothing disastrous happened", () => {
		// one event, 15 minutes: 7.4; 20 minutes: 3.1
		expect(
			overallScore(counters({ lateArrivals: 1, totLateArrMins: 15 }), NONE, 0),
		).toEqual({ scored: true, percent: 7, rating: "Dire" });
		expect(
			overallScore(counters({ lateArrivals: 1, totLateArrMins: 20 }), NONE, 0),
		).toEqual({ scored: true, percent: 3, rating: "Abysmal" });
	});

	it("names each band from its lowest percent", () => {
		const bands: [number, string][] = [
			[100, "Perfect!"],
			[99, "Excellent"],
			[95, "Excellent"],
			[94, "Very good"],
			[90, "Very good"],
			[89, "Good"],
			[80, "Good"],
			[79, "Fair"],
			[70, "Fair"],
			[69, "Unacceptable"],
			[60, "Unacceptable"],
			[59, "Poor"],
			[50, "Poor"],
			[49, "Bad"],
			[40, "Bad"],
			[39, "Very bad"],
			[30, "Very bad"],
			[29, "Terrible"],
			[20, "Terrible"],
			[19, "Appalling"],
			[10, "Appalling"],
			[9, "Dire"],
			[5, "Dire"],
			[4, "Abysmal"],
			[0, "Abysmal"],
		];
		for (const [percent, rating] of bands) {
			expect(ratingFor(percent, false, false, 0)).toBe(rating);
		}
		expect(ratingFor(5, true, false, 0)).toBe(
			"Disastrous - potential loss of life",
		);
		expect(ratingFor(0, false, true, 0)).toBe("Catastrophic - loss of life");
	});

	it("excuses a poor rating when trains have failed, but not the best or the very worst", () => {
		const one = ", though the failure would account for some poor performance";
		for (const [percent, rating] of [
			[69, "Unacceptable"],
			[50, "Poor"],
			[40, "Bad"],
			[30, "Very bad"],
			[20, "Terrible"],
			[10, "Appalling"],
			[5, "Dire"],
		] as const) {
			expect(ratingFor(percent, false, false, 1)).toBe(rating + one);
		}
		expect(ratingFor(50, false, false, 2)).toBe(
			"Poor, though the failures would account for some poor performance",
		);
		expect(ratingFor(70, false, false, 1)).toBe("Fair");
		expect(ratingFor(4, false, false, 1)).toBe("Abysmal");
		expect(ratingFor(5, true, false, 1)).toBe(
			"Disastrous - potential loss of life",
		);
		expect(ratingFor(0, false, true, 1)).toBe("Catastrophic - loss of life");
	});
});

describe("performance at a time", () => {
	const view = (
		over: Partial<Counters>,
		scoring: Partial<ScoringBasis> = {},
		time = t("06:30"),
	) => ({
		time,
		counters: counters(over),
		scoring: scoringOf(scoring),
	});
	const scoringOf = (over: Partial<ScoringBasis>): ScoringBasis => ({
		...emptyScoring(),
		...over,
	});

	it("turns the booked times of unreached arrivals into minutes late now", () => {
		// booked 06:15 and 06:25, now 06:30: 15 and 5 minutes late
		const bookedSum = t("06:15") + t("06:25");
		const p = performanceAt(view({}, { unreached: { count: 2, bookedSum } }));
		expect(p.unreached).toEqual({ count: 2, lateMins: 20 });
	});

	it("charges a crossing still down for the time past three minutes", () => {
		const down = (secondsAgo: number) =>
			performanceAt(view({}, { crossingsDownSince: [t("06:30") - secondsAgo] }))
				.excessLcDownMins;
		expect(down(180)).toBe(0);
		expect(down(300)).toBe(2);
		// why: two crossings add, each with its own allowance.
		expect(
			performanceAt(
				view({}, { crossingsDownSince: [t("06:30") - 300, t("06:30") - 420] }),
			).excessLcDownMins,
		).toBe(6);
	});

	it("adds that to the excess already counted", () => {
		const p = performanceAt(
			view(
				{ excessLcDownMins: 1.5 },
				{ crossingsDownSince: [t("06:30") - 300] },
			),
		);
		expect(p.excessLcDownMins).toBe(3.5);
	});

	it("drops excess of a tenth of a minute or less, so it cannot lower the score", () => {
		const c = { onTimeArrivals: 1, excessLcDownMins: 0.05 };
		expect(performanceAt(view(c)).excessLcDownMins).toBe(0);
		expect(performanceAt(view(c)).score).toMatchObject({ percent: 100 });
		// 0.2 minutes is 3 minutes late on one event, which is 59
		const kept = performanceAt(view({ ...c, excessLcDownMins: 0.2 }));
		expect(kept.excessLcDownMins).toBeCloseTo(0.2, 6);
		expect(kept.score).toMatchObject({ percent: 59 });
	});

	it("scores a session stopped early with a late train that never arrived", () => {
		// one on-time arrival and one booked 06:00 not reached by 06:30: 30 minutes over 2 events
		const p = performanceAt(
			view(
				{ onTimeArrivals: 1 },
				{ unreached: { count: 1, bookedSum: t("06:00") } },
			),
		);
		// 100 * exp(-0.1732 * 30 / 2) = 7.4
		expect(p.score).toEqual({ scored: true, percent: 7, rating: "Dire" });
	});
});

describe("maximum lateness", () => {
	const lines = (...texts: string[]): LogLine[] =>
		texts.map((text) => ({ time: 0, level: "info", text }));

	it("keeps the latest-running line, and the first of a tie", () => {
		const found = scanMaxLateness(
			NO_MAX_LATENESS,
			lines(
				"06:05:40: 2F46 arrived at Old Street 4 minutes late",
				"06:07:40: 2F47 arrived at Old Street 12 minutes late",
				"06:09:40: 2F48 arrived at Old Street 12 minutes late",
				"06:11:40: 2F49 arrived at Old Street 9 minutes late",
			),
		);
		expect(found).toEqual({
			mins: 12,
			line: "06:07:40: 2F47 arrived at Old Street 12 minutes late",
		});
	});

	it("takes one minute late only while there is nothing later", () => {
		const one = "06:05:40: 2F46 passed Old Street 1 minute late";
		const first = scanMaxLateness(NO_MAX_LATENESS, lines(one));
		expect(first).toEqual({ mins: 1, line: one });
		const second = scanMaxLateness(
			first,
			lines("06:06:40: 2F47 passed Old Street 1 minute late"),
		);
		expect(second).toBe(first);
	});

	it("ignores early, on time and other lines", () => {
		const found = scanMaxLateness(
			NO_MAX_LATENESS,
			lines(
				"06:05:40: 2F46 arrived at Old Street on time",
				"06:05:40: 2F46 arrived at Old Street 30 minutes early",
				"06:05:40 ERROR: 2F46 missed its stop at Old Street",
			),
		);
		expect(found).toBe(NO_MAX_LATENESS);
	});

	it("carries on from what it has found, so a log is read once", () => {
		const all = lines(
			"06:05:40: 2F46 arrived at Old Street 4 minutes late",
			"06:07:40: 2F47 arrived at Old Street 12 minutes late",
		);
		const part = scanMaxLateness(NO_MAX_LATENESS, all.slice(0, 1));
		expect(scanMaxLateness(part, all.slice(1))).toEqual(
			scanMaxLateness(NO_MAX_LATENESS, all),
		);
	});

	it("is in the view, and survives a resume", () => {
		const map = line("X--P--P--X");
		nameCells(map, [3], "Ashfield");
		const tt = timetable([
			service("1A01", [
				{ kind: "startNew", time: t("06:00"), rear: cell(0), front: cell(1) },
				{ kind: "stop", location: "Ashfield", arrive: t("05:50") },
				{ kind: "finishExit", time: t("06:30"), exits: [cell(9)] },
			]),
		]);
		const engine = engineFor(map, tt);
		engine.handle({ type: "run" });
		runFor(engine, 120);
		const { maxLateness } = engine.view().scoring;
		expect(maxLateness.mins).toBeGreaterThanOrEqual(10);
		expect(maxLateness.line).toMatch(
			/1A01 arrived at Ashfield \d+ minutes late$/,
		);
		expect(engine.state.counters.totLateArrMins).toBe(maxLateness.mins);

		const resumed = createEngine({
			map,
			timetable: tt,
			snapshot: engine.snapshot(),
		});
		expect(resumed.view().scoring.maxLateness).toEqual(maxLateness);
	});
});

describe("late locations not yet reached", () => {
	/** 3A01 runs Ashfield then Barton, repeated twice more at ten-minute intervals. */
	const pending = () => {
		const map = line("X--P--P--X");
		nameCells(map, [3], "Ashfield");
		nameCells(map, [6], "Barton");
		const tt = timetable([
			service(
				"3A01",
				[
					{ kind: "startNew", time: t("06:10"), rear: cell(0), front: cell(1) },
					{
						kind: "stop",
						location: "Ashfield",
						arrive: t("06:15"),
						depart: t("06:16"),
					},
					{
						kind: "stop",
						location: "Barton",
						arrive: t("06:25"),
						depart: t("06:26"),
					},
					{ kind: "finishExit", time: t("06:30"), exits: [cell(9)] },
				],
				{ repeat: { intervalMinutes: 10, headcodeIncrement: 1, count: 2 } },
			),
		]);
		return engineFor(map, tt);
	};
	const unreached = (engine: ReturnType<typeof pending>) =>
		engine.view().scoring.unreached;

	it("counts nothing before a service is due to start", () => {
		const engine = pending();
		engine.state.time = t("06:09");
		expect(unreached(engine)).toEqual({ count: 0, bookedSum: 0 });
	});

	it("counts a stop for a service not started once its departure has passed too", () => {
		const engine = pending();
		// why: at 06:15:30 Ashfield was booked 06:15 but the departure at 06:16 is ahead, and RailOS stops looking there.
		engine.state.time = t("06:15") + 30;
		expect(unreached(engine).count).toBe(0);
		engine.state.time = t("06:20");
		expect(unreached(engine)).toEqual({ count: 1, bookedSum: t("06:15") });
	});

	it("counts every repeat that is due, each at its own booked time", () => {
		const engine = pending();
		engine.state.time = t("06:27");
		// first repeat: Ashfield 06:15 and Barton 06:25 (departure 06:26 passed); second: Ashfield 06:25;
		// third starts 06:30 and is not due
		expect(unreached(engine)).toEqual({
			count: 3,
			bookedSum: t("06:15") + t("06:25") + t("06:25"),
		});
		const p = performanceAt(engine.view());
		// 12 + 2 + 2 minutes late
		expect(p.unreached).toEqual({ count: 3, lateMins: 16 });
	});

	it("counts a running train's later stops, and nothing while it stands at a stop", () => {
		const map = line("X--P--P--X");
		nameCells(map, [3], "Ashfield");
		nameCells(map, [6], "Barton");
		const tt = timetable([
			service("1A01", [
				{ kind: "startNew", time: t("06:00"), rear: cell(2), front: cell(3) },
				{
					kind: "stop",
					location: "Ashfield",
					arrive: t("06:00"),
					depart: t("06:02"),
				},
				{
					kind: "stop",
					location: "Barton",
					arrive: t("06:05"),
					depart: t("06:06"),
				},
				{ kind: "finishExit", time: t("06:10"), exits: [cell(9)] },
			]),
		]);
		const engine = engineFor(map, tt);
		engine.handle({ type: "run" });
		runFor(engine, 1);
		const train = defined(engine.state.trains[0], "trains[0]");
		expect(train.status).toBe("dwelling");
		engine.state.time = t("06:30");
		expect(unreached(engine).count).toBe(0);

		train.status = "running";
		train.working.at = null;
		// why: the pointer stays on Ashfield until the train leaves, so its arrival at 06:00 is still ahead of it.
		expect(unreached(engine)).toEqual({
			count: 2,
			bookedSum: t("06:00") + t("06:05"),
		});
	});

	it("sends the scoring section when a location falls due, and not every second", () => {
		const engine = pending();
		engine.drainChanges();
		engine.state.time = t("06:20");
		expect(Object.keys(engine.drainChanges())).toContain("scoring");
		engine.state.time = t("06:20") + 30;
		expect(Object.keys(engine.drainChanges())).not.toContain("scoring");
		engine.state.time = t("06:27");
		expect(engine.drainChanges().scoring?.unreached.count).toBe(3);
	});

	it("sends a crossing still down by when it went down", () => {
		const map = line("X>-L-X");
		const engine = engineFor(map);
		engine.handle({ type: "run" });
		engine.handle({ type: "toggleCrossing", at: cell(3) });
		runFor(engine, 40);
		const down = engine.view().scoring.crossingsDownSince;
		expect(down).toHaveLength(1);
		expect(down[0]).toBeGreaterThan(t("06:00"));
		expect(down[0]).toBeLessThanOrEqual(engine.state.time);
	});
});

describe("skipped timetable events", () => {
	/** 1A01 stands at Ashfield with Barton, a pass, Cobham and Dunmore ahead. */
	function standingAtAshfield() {
		const map = line("X--P--P--P--P--X");
		nameCells(map, [3], "Ashfield");
		nameCells(map, [6], "Barton");
		nameCells(map, [9], "Cobham");
		nameCells(map, [12], "Dunmore");
		const tt = timetable([
			service("1A01", [
				{ kind: "startNew", time: t("06:00"), rear: cell(2), front: cell(3) },
				{
					kind: "stop",
					location: "Ashfield",
					arrive: t("06:00"),
					depart: t("06:30"),
				},
				{ kind: "stop", location: "Barton", arrive: t("06:35") },
				{ kind: "pass", time: t("06:38"), location: "Cobham" },
				{ kind: "changeDirection", time: t("06:39") },
				{ kind: "stop", location: "Dunmore", arrive: t("06:45") },
				{ kind: "finishExit", time: t("06:50"), exits: [cell(15)] },
			]),
		]);
		const engine = engineFor(map, tt);
		engine.handle({ type: "run" });
		runFor(engine, 1);
		const train = defined(engine.state.trains[0], "trains[0]");
		expect(train.status).toBe("dwelling");
		return { engine, train };
	}

	it("starts at nothing", () => {
		expect(emptyCounters().skippedEvents).toBe(0);
	});

	it("counts the stops skipped, and leaves out the stop it stands at, a pass and a change of direction", () => {
		const { engine, train } = standingAtAshfield();
		expect(
			engine.handle({ type: "skipActions", trainId: train.id, toIndex: 5 }),
		).toEqual({ ok: true });
		// Barton only: Ashfield is arrived, and the pass and reversal are not counted
		expect(engine.state.counters.skippedEvents).toBe(1);
	});

	it("adds up over several skips and not for a refused one", () => {
		const { engine, train } = standingAtAshfield();
		engine.handle({ type: "skipActions", trainId: train.id, toIndex: 9 });
		expect(engine.state.counters.skippedEvents).toBe(0);
		engine.handle({ type: "skipActions", trainId: train.id, toIndex: 2 });
		engine.handle({ type: "skipActions", trainId: train.id, toIndex: 5 });
		expect(engine.state.counters.skippedEvents).toBe(1);
	});

	it("counts what is passed over when a train becomes its follow-on service early", () => {
		const map = line("X--P--P--X");
		nameCells(map, [3], "Ashfield");
		nameCells(map, [6], "Barton");
		const tt = timetable([
			service("1A01", [
				{ kind: "startNew", time: t("06:00"), rear: cell(2), front: cell(3) },
				{
					kind: "stop",
					location: "Ashfield",
					arrive: t("06:00"),
					depart: t("06:02"),
				},
				{
					kind: "stop",
					location: "Barton",
					arrive: t("06:05"),
					depart: t("06:06"),
				},
				{ kind: "changeDirection", time: t("06:07") },
				{ kind: "finishNewService", time: t("06:10"), nextRef: "2B99" },
			]),
			service("2B99", [
				{ kind: "startNewService", time: t("06:10"), fromRef: "1A01" },
				{ kind: "stop", location: "Barton", arrive: t("06:09") },
				{
					kind: "stop",
					location: "Ashfield",
					arrive: t("06:10"),
					depart: t("06:11"),
				},
				{ kind: "finishExit", time: t("06:15"), exits: [cell(0)] },
			]),
		]);
		const engine = engineFor(map, tt);
		engine.handle({ type: "run" });
		runFor(engine, 1);
		const train = defined(engine.state.trains[0], "trains[0]");
		expect(
			engine.handle({ type: "becomeNewService", trainId: train.id }),
		).toEqual({ ok: true });
		// 1A01 from its stop at Ashfield: Ashfield and Barton, which RailOS counts as the pointer stands on the first;
		// the reversal is not counted. 2B99 before Ashfield: Barton.
		expect(engine.state.counters.skippedEvents).toBe(3);
	});
});

describe("a session saved before skipped events were counted", () => {
	it("opens with none skipped", () => {
		const snapshot = parseEngineSnapshot(savedSession);
		expect(snapshot.state.counters.skippedEvents).toBe(0);
	});
});

describe("late services that take over a train", () => {
	const bay = () => {
		const map = line("XPPPP]");
		nameCells(map, [1, 2, 3, 4], "Bay");
		return map;
	};
	const stopAt = (arrive: string) => ({
		kind: "stop" as const,
		location: "Bay",
		arrive: t(arrive),
		depart: t(arrive) + 60,
	});
	const unreachedAt = (engine: ReturnType<typeof engineFor>, time: string) => {
		engine.state.time = t(time);
		return engine.view().scoring.unreached;
	};
	const feederTo = (nextRef: string) =>
		service("1A00", [
			{ kind: "startNew", time: t("06:00"), rear: cell(1), front: cell(2) },
			{ kind: "finishNewService", time: t("06:00"), nextRef },
		]);
	/** why: only 1A00 has a run, so a count from 1A01 can only come from the takeover record. */
	const linked = () =>
		engineFor(
			bay(),
			timetable([
				feederTo("1A01"),
				service(
					"1A01",
					[
						{ kind: "startNewService", time: t("06:10"), fromRef: "1A00" },
						stopAt("06:15"),
						{ kind: "finishRemainHere" },
					],
					{
						train: undefined,
						repeat: { intervalMinutes: 10, headcodeIncrement: 1, count: 2 },
					},
				),
			]),
		);

	it("counts a follow-on service that no train has taken over, repeat by repeat", () => {
		const engine = linked();
		const [run] = engine.state.runs;
		if (run) run.status = "done";
		// repeats start 06:10, 06:20 and 06:30; booked 06:15, 06:25 and 06:35
		expect(unreachedAt(engine, "06:09")).toEqual({ count: 0, bookedSum: 0 });
		expect(unreachedAt(engine, "06:17")).toEqual({
			count: 1,
			bookedSum: t("06:15"),
		});
		expect(unreachedAt(engine, "06:50")).toEqual({
			count: 3,
			bookedSum: t("06:15") + t("06:25") + t("06:35"),
		});
	});

	it("leaves out a repeat a train took over, and counts the others", () => {
		const engine = linked();
		const [run] = engine.state.runs;
		if (run) run.status = "done";
		engine.state.takenOver = [{ ref: "1A01", repeat: 1 }];
		expect(unreachedAt(engine, "06:50")).toEqual({
			count: 2,
			bookedSum: t("06:15") + t("06:35"),
		});
	});

	it("counts none from a session that does not say which were taken over", () => {
		const engine = linked();
		engine.state.takenOver = null;
		expect(unreachedAt(engine, "06:50").count).toBe(0);
	});

	it("records the repeat when a train becomes the follow-on service", () => {
		const engine = linked();
		engine.handle({ type: "run" });
		runFor(engine, 60);
		expect(engine.state.takenOver).toEqual([{ ref: "1A01", repeat: 0 }]);
		// why: the train stays on 1A01, so it is the running path that counts it, and not twice.
		expect(unreachedAt(engine, "06:17").count).toBe(0);
	});

	it("records both portions of a split, and a portion nobody formed counts as late", () => {
		const portion = (ref: string) =>
			service(
				ref,
				[
					{ kind: "startFromSplit", time: t("06:00"), fromRef: "1A01" },
					stopAt("06:15"),
					{ kind: "finishRemainHere" },
				],
				{ train: undefined },
			);
		const engine = engineFor(
			bay(),
			timetable([
				service("1A01", [
					{ kind: "startNew", time: t("06:00"), rear: cell(1), front: cell(2) },
					{ kind: "frontSplit", time: t("06:00"), newRef: "2B01" },
					{ kind: "finishRemainHere" },
				]),
				portion("2B01"),
				portion("2B02"),
			]),
		);
		engine.handle({ type: "run" });
		runFor(engine, 60);
		expect(engine.state.takenOver).toEqual([{ ref: "2B01", repeat: 0 }]);
		// why: 2B02 is split from nothing, so it never starts.
		expect(unreachedAt(engine, "06:17")).toEqual({
			count: 1,
			bookedSum: t("06:15"),
		});
	});

	const shuttle = (middle: Action[]) =>
		engineFor(
			bay(),
			timetable([
				service(
					"1A01",
					[
						{
							kind: "startNewShuttle",
							time: t("06:00"),
							rear: cell(1),
							front: cell(2),
							otherRef: "1A01",
						},
						...middle,
						{
							kind: "finishShuttleRemainHere",
							time: t("06:10"),
							otherRef: "1A01",
						},
					],
					{ repeat: { intervalMinutes: 10, headcodeIncrement: 1, count: 2 } },
				),
			]),
		);

	it("records each repeat of a shuttle as the train takes it", () => {
		const engine = shuttle([]);
		engine.handle({ type: "run" });
		runFor(engine, 11 * 60);
		expect(engine.state.takenOver).toEqual([{ ref: "1A01", repeat: 1 }]);
		runFor(engine, 10 * 60);
		expect(engine.state.takenOver).toEqual([
			{ ref: "1A01", repeat: 1 },
			{ ref: "1A01", repeat: 2 },
		]);
	});

	it("counts the repeats of a shuttle that no train has reached, and not its first", () => {
		const engine = shuttle([
			{ kind: "stop", location: "Bay", arrive: t("06:05") },
		]);
		// why: repeat 0 has a run, which is not pending here, so only the later repeats are in question.
		const [run] = engine.state.runs;
		if (run) run.status = "running";
		expect(unreachedAt(engine, "06:30")).toEqual({
			count: 2,
			bookedSum: t("06:15") + t("06:25"),
		});
		engine.state.takenOver = [{ ref: "1A01", repeat: 1 }];
		expect(unreachedAt(engine, "06:30")).toEqual({
			count: 1,
			bookedSum: t("06:25"),
		});
	});
});

describe("saved sessions", () => {
	it("opens one saved before takeovers and the greatest lateness were kept", () => {
		const snapshot = parseEngineSnapshot(savedSession);
		expect(snapshot.state.takenOver).toBeNull();
		expect(snapshot.maxLateness).toEqual(NO_MAX_LATENESS);
	});

	it("keeps the greatest lateness of lines cut from the log", () => {
		const map = line("X--P--P--X");
		nameCells(map, [3], "Ashfield");
		const tt = timetable([
			service("1A01", [
				{ kind: "startNew", time: t("06:00"), rear: cell(0), front: cell(1) },
				{ kind: "stop", location: "Ashfield", arrive: t("05:50") },
				{ kind: "finishExit", time: t("06:30"), exits: [cell(9)] },
			]),
		]);
		const engine = engineFor(map, tt);
		engine.handle({ type: "run" });
		runFor(engine, 120);
		const { maxLateness } = engine.view().scoring;
		expect(maxLateness.mins).toBeGreaterThan(0);
		const snapshot = engine.snapshot();
		const cut = parseEngineSnapshot({
			...snapshot,
			log: snapshot.log.filter((l) => !l.text.endsWith("minutes late")),
		});
		const resumed = createEngine({ map, timetable: tt, snapshot: cut });
		expect(resumed.view().scoring.maxLateness).toEqual(maxLateness);
		expect(resumed.snapshot().maxLateness).toEqual(maxLateness);
	});
});
