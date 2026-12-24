import { emptyCounters, emptyScoring } from "@rail-op-sim/shared";
import { describe, expect, it } from "vitest";
import {
	formatMinutes,
	formatPunctuality,
	formatWholeMinutes,
	summariseCounters,
	summarisePerformance,
} from "#/lib/performanceSummary";

import { simView } from "./test-helpers";

describe("performanceSummary", () => {
	it("handles all-zero counters with null punctuality and zero incidents", () => {
		const summary = summariseCounters(emptyCounters());
		expect(summary.timed).toBe(0);
		expect(summary.onTime).toBe(0);
		expect(summary.punctuality).toBeNull();
		expect(formatPunctuality(summary.punctuality)).toBe("—");
		expect(summary.incidentCount).toBe(0);
		expect(summary.events).toEqual([
			{
				label: "Arrivals",
				onTime: 0,
				late: 0,
				early: 0,
				lateMins: 0,
				earlyMins: 0,
			},
			{
				label: "Passes",
				onTime: 0,
				late: 0,
				early: 0,
				lateMins: 0,
				earlyMins: 0,
			},
			{
				label: "Departures",
				onTime: 0,
				late: 0,
				early: null,
				lateMins: 0,
				earlyMins: null,
			},
			{
				label: "Exits",
				onTime: 0,
				late: 0,
				early: 0,
				lateMins: 0,
				earlyMins: 0,
			},
		]);
		expect(summary.incidents).toEqual([
			{ label: "Missed stops", value: 0, severity: "warning", unit: "count" },
			{
				label: "Other missed events",
				value: 0,
				severity: "warning",
				unit: "count",
			},
			{
				label: "Unexpected exits",
				value: 0,
				severity: "warning",
				unit: "count",
			},
			{
				label: "Incorrect exits",
				value: 0,
				severity: "warning",
				unit: "count",
			},
			{ label: "SPADs", value: 0, severity: "error", unit: "count" },
			{ label: "SPAD risks", value: 0, severity: "warning", unit: "count" },
			{ label: "Derailments", value: 0, severity: "error", unit: "count" },
			{ label: "Crashed trains", value: 0, severity: "error", unit: "count" },
			{
				label: "Excess crossing-down time",
				value: 0,
				severity: "warning",
				unit: "minutes",
			},
		]);
	});

	it("summarises mixed timed events and excludes excessLcDownMins from incidentCount", () => {
		const summary = summariseCounters({
			...emptyCounters(),
			onTimeArrivals: 5,
			lateArrivals: 2,
			earlyArrivals: 1,
			totLateArrMins: 7,
			totEarlyArrMins: 2,
			onTimePasses: 3,
			latePasses: 1,
			earlyPasses: 0,
			totLatePassMins: 3,
			totEarlyPassMins: 0,
			onTimeDeps: 4,
			lateDeps: 1,
			totLateDepMins: 5,
			onTimeExits: 2,
			lateExits: 0,
			earlyExits: 1,
			totLateExitMins: 0,
			totEarlyExitMins: 1,
			missedStops: 1,
			otherMissedEvents: 2,
			unexpectedExits: 1,
			incorrectExits: 0,
			spads: 1,
			spadRisks: 1,
			derailments: 0,
			crashedTrains: 2,
			excessLcDownMins: 4.5,
		});

		expect(summary.onTime).toBe(14);
		expect(summary.timed).toBe(20);
		expect(summary.punctuality).toBeCloseTo(0.7);
		expect(formatPunctuality(summary.punctuality)).toBe("70%");

		const departures = summary.events[2];
		expect(departures).toEqual({
			label: "Departures",
			onTime: 4,
			late: 1,
			early: null,
			lateMins: 5,
			earlyMins: null,
		});

		// Crashed trains (2) and crossing minutes stay out of the event count.
		expect(summary.incidentCount).toBe(6);
		expect(summary.headline).toEqual([
			{ text: "70% on time", severity: null },
			{ text: "6 incidents", severity: "error" },
			{ text: "2 trains crashed", severity: "error" },
			{ text: "4.5 min excess crossing time", severity: "warning" },
		]);
		expect(summary.incidents[4]).toEqual({
			label: "SPADs",
			value: 1,
			severity: "error",
			unit: "count",
		});
		expect(summary.incidents[5]).toEqual({
			label: "SPAD risks",
			value: 1,
			severity: "warning",
			unit: "count",
		});
		expect(summary.incidents[7]).toEqual({
			label: "Crashed trains",
			value: 2,
			severity: "error",
			unit: "count",
		});
		expect(summary.incidents[8]).toEqual({
			label: "Excess crossing-down time",
			value: 4.5,
			severity: "warning",
			unit: "minutes",
		});
	});

	it("headlines only punctuality and incidents when nothing else happened", () => {
		expect(summariseCounters(emptyCounters()).headline).toEqual([
			{ text: "— on time", severity: null },
			{ text: "0 incidents", severity: null },
		]);
	});

	it("flags crossing-only problems and a single crashed train in the headline", () => {
		const summary = summariseCounters({
			...emptyCounters(),
			onTimeArrivals: 1,
			missedStops: 1,
			derailments: 2,
			crashedTrains: 1,
			excessLcDownMins: 0.02,
		});
		// 0.02 min rounds to "0 min", so it is not worth a headline part.
		expect(summary.headline).toEqual([
			{ text: "100% on time", severity: null },
			{ text: "1 incident", severity: "warning" },
			{ text: "2 trains derailed", severity: "error" },
			{ text: "1 train crashed", severity: "error" },
		]);
		expect(
			summariseCounters({ ...emptyCounters(), excessLcDownMins: 3 }).headline,
		).toEqual([
			{ text: "— on time", severity: null },
			{ text: "0 incidents", severity: null },
			{ text: "3 min excess crossing time", severity: "warning" },
		]);
	});

	it("formats punctuality percentages and null", () => {
		expect(formatPunctuality(null)).toBe("—");
		expect(formatPunctuality(0)).toBe("0%");
		expect(formatPunctuality(0.924)).toBe("92%");
		expect(formatPunctuality(0.925)).toBe("93%");
		expect(formatPunctuality(1)).toBe("100%");
	});

	it("formats whole and fractional minutes", () => {
		expect(formatMinutes(0)).toBe("0 min");
		expect(formatMinutes(12)).toBe("12 min");
		expect(formatMinutes(2.5)).toBe("2.5 min");
		expect(formatMinutes(1 / 3)).toBe("0.3 min");
		expect(formatMinutes(2.04)).toBe("2 min");
	});

	describe("summarisePerformance", () => {
		const at = (over: Parameters<typeof summarisePerformance>[0]) =>
			summarisePerformance(over);
		const base = {
			...simView(),
			time: 6 * 3600 + 30 * 60,
		};

		it("has no score before any event, and says so", () => {
			const summary = at({ ...base, counters: emptyCounters() });
			expect(summary.score.scored).toBe(false);
			expect(summary.headline[0]).toEqual({ text: "No score", severity: null });
			expect(summary.unreached).toBeNull();
			expect(summary.maxLateness).toEqual({ mins: 0, line: null });
		});

		it("puts the score first and adds skipped events to the incidents", () => {
			const summary = at({
				...base,
				counters: { ...emptyCounters(), onTimeArrivals: 2, skippedEvents: 1 },
			});
			// 2 events, 15 minutes: 100 * exp(-0.1732 * 15 / 2) = 27.2
			expect(summary.score).toEqual({
				scored: true,
				percent: 27,
				rating: "Terrible",
			});
			expect(summary.headline[0]).toEqual({
				text: "Score 27%",
				severity: null,
			});
			expect(summary.incidents).toContainEqual({
				label: "Skipped timetable events",
				value: 1,
				severity: "warning",
				unit: "count",
			});
			expect(summary.incidentCount).toBe(0);
		});

		it("shows the whole minutes of random delay, which the score leaves out", () => {
			const summary = at({
				...base,
				counters: {
					...emptyCounters(),
					lateDeps: 1,
					totLateDepMins: 4,
					randomDelayMins: 4.5,
				},
			});
			expect(summary.score).toMatchObject({ percent: 100 });
			expect(summary.incidents).toContainEqual({
				label: "Random delays",
				value: 4,
				severity: "warning",
				unit: "minutes",
			});
		});

		it("counts the train failures and passes on the hours between them", () => {
			const summary = at({
				...base,
				counters: { ...emptyCounters(), trainFailures: 2 },
				disruptions: { ...base.disruptions, trainFailureHours: 24 },
			});
			expect(summary.trainFailureHours).toBe(24);
			expect(summary.incidents).toContainEqual({
				label: "Train failures",
				value: 2,
				severity: "warning",
				unit: "count",
			});
			expect(summary.incidentCount).toBe(0);
		});

		it("reports unreached locations with their average lateness", () => {
			const summary = at({
				...base,
				counters: emptyCounters(),
				scoring: {
					...emptyScoring(),
					// booked 06:20 and 06:25
					unreached: { count: 2, bookedSum: 2 * 6 * 3600 + 45 * 60 },
				},
			});
			expect(summary.unreached).toEqual({ count: 2, averageLateMins: 7.5 });
		});

		it("shows the crossing time the score used, with crossings still down", () => {
			const summary = at({
				...base,
				counters: emptyCounters(),
				scoring: {
					...emptyScoring(),
					crossingsDownSince: [base.time - 300],
				},
			});
			expect(summary.incidents).toContainEqual({
				label: "Excess crossing-down time",
				value: 2,
				severity: "warning",
				unit: "minutes",
			});
		});
	});

	it("says one minute and many minutes the way RailOS does", () => {
		expect(formatWholeMinutes(1)).toBe("1 minute");
		expect(formatWholeMinutes(0)).toBe("0 minutes");
		expect(formatWholeMinutes(12)).toBe("12 minutes");
	});
});
