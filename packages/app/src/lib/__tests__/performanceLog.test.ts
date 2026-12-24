import { emptyCounters, emptyScoring } from "@rail-op-sim/shared";
import { describe, expect, it } from "vitest";
import {
	performanceLogFileName,
	performanceLogText,
} from "#/lib/performanceLog";
import { simView } from "./test-helpers";

const STARS = "***************************************";
const at = (h: number, m: number) => h * 3600 + m * 60;
const lines = (...texts: string[]) =>
	texts.map((text, i) => ({ time: i, level: "info" as const, text }));

const base = {
	timetableTitle: "Morning peak",
	startTime: at(6, 0),
	log: { lines: [], cut: false },
};

describe("performanceLogText", () => {
	it("writes the log, then the summary, score and rating, as RailOS does", () => {
		const view = simView({
			time: at(6, 30),
			counters: {
				...emptyCounters(),
				onTimeArrivals: 3,
				lateArrivals: 2,
				totLateArrMins: 5,
				earlyArrivals: 1,
				totEarlyArrMins: 2,
				onTimePasses: 1,
				onTimeDeps: 4,
				lateDeps: 1,
				totLateDepMins: 1,
				onTimeExits: 1,
				missedStops: 1,
			},
			scoring: {
				...emptyScoring(),
				maxLateness: {
					mins: 4,
					line: "06:12:00: 1A01 arrived at Ashfield 4 minutes late",
				},
			},
		});
		const text = performanceLogText({
			...base,
			log: {
				lines: lines(
					"06:00:00: 1A01 created at Ashfield",
					"06:12:00: 1A01 arrived at Ashfield 4 minutes late",
				),
				cut: false,
			},
			view,
		});
		expect(text).toBe(
			[
				"Performance Log:",
				"Timetable: Morning peak",
				"Start Time: 06:00",
				"06:00:00: 1A01 created at Ashfield",
				"06:12:00: 1A01 arrived at Ashfield 4 minutes late",
				"",
				"",
				STARS,
				"",
				"Performance summary:",
				"3 on-time arrivals",
				"2 late arrivals (average 2.5 min)",
				"1 early arrival (2.0 min)",
				"1 on-time pass",
				"0 late passes",
				"0 early passes",
				"1 on-time exit",
				"0 late exits",
				"0 early exits",
				"4 on-time departures",
				"1 late departure (1.0 min)",
				"Maximum lateness 4 minutes  (06:12:00: 1A01 arrived at Ashfield 4 minutes late)",
				"1 missed stop",
				"0 other missed events",
				"0 skipped timetable events",
				"0 unexpected train exits",
				"0 incorrect train exits",
				"0 train failures",
				"0 SPAD risks",
				"0 SPADs",
				"0 derailments",
				"0 crashed trains",
				"",
				STARS,
				"",
				"Overall score: 21%",
				"Overall rating: Terrible",
				"",
				STARS,
			].join("\n"),
		);
	});

	it("words one minute, none, and a pile of late arrivals as RailOS does", () => {
		const text = (maxLateness: { mins: number; line: string | null }) =>
			performanceLogText({
				...base,
				view: simView({
					time: at(6, 30),
					scoring: { ...emptyScoring(), maxLateness },
				}),
			});
		expect(text({ mins: 1, line: "x" })).toContain(
			"\nMaximum lateness 1 minute (x)\n",
		);
		expect(text({ mins: 0, line: null })).toContain(
			"\nMaximum lateness 0 minutes\n",
		);
		expect(text({ mins: 2, line: "x" })).toContain(
			"\nMaximum lateness 2 minutes  (x)\n",
		);
	});

	it("adds the excess crossing time and the locations not reached when there are some", () => {
		const view = simView({
			time: at(6, 30),
			counters: {
				...emptyCounters(),
				onTimeArrivals: 1,
				excessLcDownMins: 2.5,
			},
			scoring: {
				...emptyScoring(),
				unreached: { count: 2, bookedSum: at(6, 0) + at(6, 10) },
			},
		});
		const text = performanceLogText({ ...base, view });
		expect(text).toContain(
			"2.5 excess minutes of level crossing barrier down time\n0 missed stops",
		);
		// 30 and 20 minutes late
		expect(text).toContain(
			"2 locations that trains failed to reach (average lateness 25.0 min)\n0 SPAD risks",
		);
	});

	it("gives the whole minutes lost to random delays when there are some", () => {
		const text = (randomDelayMins: number) =>
			performanceLogText({
				...base,
				view: simView({ counters: { ...emptyCounters(), randomDelayMins } }),
			});
		expect(text(4.9)).toContain(
			"\n4 minutes lost due to random delays when stopped at locations\n0 missed stops",
		);
		expect(text(0.9)).not.toContain("random delays");
	});

	it("counts the train failures, gives the hours between them when set, and excuses a poor rating", () => {
		const text = (trainFailures: number, trainFailureHours: number) => {
			const blank = simView();
			return performanceLogText({
				...base,
				view: simView({
					counters: {
						...emptyCounters(),
						onTimeArrivals: 1,
						totLateArrMins: 4,
						trainFailures,
					},
					disruptions: { ...blank.disruptions, trainFailureHours },
				}),
			});
		};
		expect(text(1, 1)).toContain(
			"\n1 train failure\n1 hour mean time between train failures\n0 SPAD risks",
		);
		expect(text(1, 1)).toContain(
			"\nOverall score: 50%\nOverall rating: Poor, though the failure would account for some poor performance\n",
		);
		expect(text(2, 24)).toContain(
			"\n2 train failures\n24 hours mean time between train failures\n",
		);
		expect(text(0, 0)).toContain("\n0 train failures\n0 SPAD risks");
	});

	it("says there is no score when nothing was timed", () => {
		const text = performanceLogText({ ...base, view: simView() });
		expect(text).toContain(
			`\n${STARS}\n\nThere were no timetabled departures, arrivals or exits so there is insufficient information to provide a performance score or rating\n\n${STARS}`,
		);
		expect(text).not.toContain("Overall score");
	});

	it("says earlier lines are missing when the log was cut, and not otherwise", () => {
		const cut = performanceLogText({
			...base,
			log: { lines: lines("06:00:00: 1A01 created at Ashfield"), cut: true },
			view: simView(),
		});
		expect(cut.split("\n").slice(0, 5)).toEqual([
			"Performance Log:",
			"Timetable: Morning peak",
			"Start Time: 06:00",
			"Earlier lines of the log are not in this file.",
			"06:00:00: 1A01 created at Ashfield",
		]);
		expect(performanceLogText({ ...base, view: simView() })).not.toContain(
			"Earlier lines",
		);
	});

	it("leaves out the timetable line when it has no title", () => {
		const text = performanceLogText({
			...base,
			timetableTitle: undefined,
			view: simView(),
		});
		expect(text.split("\n").slice(0, 2)).toEqual([
			"Performance Log:",
			"Start Time: 06:00",
		]);
	});

	it("gives the score a SPAD or a crash sets, whatever else happened", () => {
		const spad = performanceLogText({
			...base,
			view: simView({ counters: { ...emptyCounters(), spads: 1 } }),
		});
		expect(spad).toContain("1 SPAD\n");
		expect(spad).toContain(
			"Overall score: 5%\nOverall rating: Disastrous - potential loss of life",
		);
		const crash = performanceLogText({
			...base,
			view: simView({ counters: { ...emptyCounters(), crashedTrains: 2 } }),
		});
		expect(crash).toContain("2 crashed trains\n");
		expect(crash).toContain(
			"Overall score: 0%\nOverall rating: Catastrophic - loss of life",
		);
	});
});

describe("performanceLogFileName", () => {
	it("follows the RailOS name, with the time the file was saved", () => {
		const when = new Date(2026, 11, 5, 9, 4, 7);
		expect(performanceLogFileName(when, "Morning peak")).toBe(
			"Log 05-12-2026 09.04.07; Morning peak.txt",
		);
		expect(performanceLogFileName(when, undefined)).toBe(
			"Log 05-12-2026 09.04.07.txt",
		);
	});

	it("replaces the characters a file name cannot hold", () => {
		expect(performanceLogFileName(new Date(2026, 0, 1), "AM/PM: 1?")).toBe(
			"Log 01-01-2026 00.00.00; AM-PM- 1-.txt",
		);
	});
});
