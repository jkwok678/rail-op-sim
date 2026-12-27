import { describe, expect, it } from "vitest";
import { Map_ } from "../../railway/map/map";
import { setPreferredDirectionsAlongPath } from "../../railway/map/map-connectivity";
import {
	createPlaytestRunner,
	estimateTimetableDurationMinutes,
	PLAYTEST_CAVEAT,
	type PlaytestProgress,
	playtest,
} from "../playtest";
import {
	CELL,
	cell,
	line,
	nameCells,
	place,
	service,
	TRAIN,
	t,
	timetable,
} from "./fixtures";

function simpleLine() {
	return line(
		"X->--P--P-->--X",
		{ 5: "Ashfield", 8: "Ashfield" },
		{ oneWay: true },
	);
}

function twoWayCorridor() {
	return line("X->---P---P---<-X", { 6: "Midtown", 10: "Midtown" });
}

function simpleService(
	ref: string,
	start: string,
	arrive: string,
	depart: string,
	exit: string,
	extra?: Parameters<typeof service>[2],
) {
	return service(
		ref,
		[
			{
				kind: "startNew",
				time: t(start),
				rear: cell(0),
				front: cell(1),
			},
			{
				kind: "stop",
				location: "Ashfield",
				arrive: t(arrive),
				depart: t(depart),
			},
			{
				kind: "finishExit",
				time: t(exit),
				exits: [cell(14)],
			},
		],
		extra,
	);
}

describe("estimateTimetableDurationMinutes", () => {
	it("returns a 60 minute minimum for empty or short timetables", () => {
		expect(estimateTimetableDurationMinutes(timetable([]))).toBe(60);
		const short = timetable([
			simpleService("1A01", "06:00", "06:03", "06:04", "06:08"),
		]);
		expect(estimateTimetableDurationMinutes(short)).toBe(60);
	});

	it("accounts for repeats and adds a 15 minute buffer", () => {
		const tt = timetable([
			simpleService("1A01", "06:00", "06:10", "06:12", "06:20", {
				repeat: { intervalMinutes: 30, headcodeIncrement: 1, count: 3 },
			}),
		]);
		// why: final repeat exits at 06:20 + 90m = 07:50 (110m after 06:00), plus 15m buffer.
		expect(estimateTimetableDurationMinutes(tt)).toBe(125);
		expect(estimateTimetableDurationMinutes(tt, t("07:00"))).toBe(65);
	});

	it("ignores actions without booked times such as finishRemainHere", () => {
		const tt = timetable([
			service("1A01", [
				{ kind: "startNew", time: t("06:00"), rear: cell(0), front: cell(1) },
				{ kind: "finishRemainHere" },
			]),
		]);
		expect(estimateTimetableDurationMinutes(tt)).toBe(60);
	});
});

describe("playtest", () => {
	it("plays a clean timetable deterministically and returns a JSON-serializable report", () => {
		const map = simpleLine();
		const tt = timetable([
			simpleService("1A01", "06:00", "06:04", "06:05", "06:10"),
		]);
		const first = playtest(map, tt, { durationMinutes: 15, seed: 42 });
		const second = playtest(map, tt, { durationMinutes: 15, seed: 42 });

		expect(first).toEqual(second);
		expect(JSON.parse(JSON.stringify(first))).toEqual(first);
		expect(first.window).toEqual({
			startTime: t("06:00"),
			endTime: t("06:15"),
			reachedTime: t("06:15"),
			truncated: false,
			aborted: false,
		});
		expect(first.counts.trainsStarted).toBe(1);
		expect(first.counts.trainsFinished).toBe(1);
		expect(first.counts.onTimeArrivals + first.counts.earlyArrivals).toBe(1);
		expect(first.counts.onTimeDeps).toBe(1);
		expect(first.counts.onTimeExits + first.counts.earlyExits).toBe(1);
		expect(first.counts.spads).toBe(0);
		expect(first.counts.crashes).toBe(0);
		expect(first.counts.derailments).toBe(0);
		expect(first.worstLate).toEqual([]);
		expect(first.stuckTrains).toEqual([]);
		expect(first.unreached).toEqual({ count: 0, items: [] });
		expect(first.score.scored).toBe(true);
		expect(first.caveat).toBe(PLAYTEST_CAVEAT);
		expect(first.caveat.toLowerCase()).toContain("preferred");
		expect(first.caveat.toLowerCase()).toContain("unrestricted");
	});

	it("windows startTime by filtering out earlier startNew services", () => {
		const map = simpleLine();
		const tt = timetable([
			simpleService("1A01", "06:00", "06:04", "06:05", "06:10"),
			simpleService("1A02", "06:30", "06:34", "06:35", "06:40"),
		]);
		const report = playtest(map, tt, {
			startTime: t("06:25"),
			durationMinutes: 20,
		});

		expect(report.window.startTime).toBe(t("06:25"));
		expect(report.window.endTime).toBe(t("06:45"));
		expect(report.counts.trainsStarted).toBe(1);
		expect(report.counts.trainsFinished).toBe(1);
	});

	it("stops early in full mode once all runs are done and no trains remain", () => {
		const map = simpleLine();
		const tt = timetable([
			simpleService("1A01", "06:00", "06:04", "06:05", "06:10"),
		]);
		const report = playtest(map, tt, { durationMinutes: "full" });

		expect(report.window.endTime).toBe(t("07:00"));
		expect(report.window.reachedTime).toBeLessThan(t("06:20"));
		expect(report.window.truncated).toBe(false);
		expect(report.window.aborted).toBe(false);
		expect(report.counts.trainsFinished).toBe(1);
		expect(report.unreached.count).toBe(0);
	});

	it("handles an empty timetable in full mode and zero-minute duration", () => {
		const map = simpleLine();
		const progress: PlaytestProgress[] = [];
		const fullEmpty = playtest(map, timetable([]), {
			durationMinutes: "full",
			onProgress: (p) => progress.push(p),
		});
		expect(fullEmpty.window.reachedTime).toBe(t("06:00"));
		expect(progress).toHaveLength(1);
		expect(progress[0]?.fraction).toBe(1);

		const zeroProgress: PlaytestProgress[] = [];
		const zero = playtest(map, timetable([]), {
			durationMinutes: 0,
			onProgress: (p) => zeroProgress.push(p),
		});
		expect(zero.window.endTime).toBe(t("06:00"));
		expect(zeroProgress[0]?.fraction).toBe(1);
	});

	it("truncates when maxWallMs is exceeded using an injectable clock", () => {
		const map = simpleLine();
		let tick = 0;
		const now = () => {
			tick += 100;
			return tick;
		};
		const report = playtest(map, timetable([]), {
			durationMinutes: 60,
			maxWallMs: 500,
			now,
		});

		expect(report.window.truncated).toBe(true);
		expect(report.window.aborted).toBe(false);
		expect(report.window.reachedTime).toBeLessThan(report.window.endTime);
		expect(report.window.reachedTime).toBeGreaterThan(report.window.startTime);
	});

	it("aborts cleanly when shouldAbort returns true", () => {
		const map = simpleLine();
		let calls = 0;
		const report = playtest(map, timetable([]), {
			durationMinutes: 60,
			shouldAbort: () => ++calls > 10,
		});

		expect(report.window.aborted).toBe(true);
		expect(report.window.truncated).toBe(false);
		expect(report.window.reachedTime).toBe(t("06:10") - 600 + 10);
	});

	it("emits periodic progress updates and a final update", () => {
		const map = simpleLine();
		const tt = timetable([
			simpleService("1A01", "06:00", "06:02", "06:03", "06:06"),
		]);
		const updates: PlaytestProgress[] = [];
		let wall = 1000;
		const report = playtest(map, tt, {
			durationMinutes: 2,
			now: () => wall++,
			onProgress: (p) => updates.push(p),
		});

		expect(updates.length).toBeGreaterThanOrEqual(4);
		expect(updates.at(-1)?.fraction).toBe(1);
		expect(updates.at(-1)?.currentTime).toBe(report.window.endTime);
		expect(updates.at(-1)?.elapsedWallMs).toBeGreaterThan(0);
		for (let i = 1; i < updates.length; i++) {
			const prev = updates[i - 1];
			const curr = updates[i];
			expect(curr && prev && curr.currentTime >= prev.currentTime).toBe(true);
		}
	});

	it("runs with disruptions enabled", () => {
		const map = simpleLine();
		const tt = timetable([
			simpleService("1A01", "06:00", "06:04", "06:05", "06:10"),
			simpleService("1A02", "06:15", "06:19", "06:20", "06:25"),
		]);
		const report = playtest(map, tt, {
			durationMinutes: 30,
			disruptions: "moderate",
			seed: 7,
		});

		expect(report.counts.trainsStarted).toBe(2);
		expect(report.window.truncated).toBe(false);
		expect(report.window.aborted).toBe(false);
	});

	it("captures late arrivals, departures, and exits sorted worst-first with repeat offsets", () => {
		const map = simpleLine();
		const slowTrain = { ...TRAIN, maxSpeedKmh: 15 };
		const tt = timetable([
			simpleService("1A01", "06:00", "06:00:30", "06:00:40", "06:01:00", {
				train: slowTrain,
				repeat: { intervalMinutes: 15, headcodeIncrement: 1, count: 1 },
			}),
			simpleService("1B01", "06:02", "06:02:10", "06:02:20", "06:02:30", {
				train: slowTrain,
			}),
		]);
		const report = playtest(map, tt, { durationMinutes: 35 });

		expect(report.counts.lateArrivals).toBeGreaterThan(0);
		expect(report.counts.lateDeps).toBeGreaterThan(0);
		expect(report.counts.lateExits).toBeGreaterThan(0);
		expect(report.worstLate.length).toBeGreaterThan(0);
		expect(report.worstLate.length).toBeLessThanOrEqual(10);

		for (const event of report.worstLate) {
			expect(event.lateMins).toBeGreaterThan(0);
			expect(Math.trunc((event.actual - event.booked) / 60)).toBe(
				event.lateMins,
			);
			expect(["1A01", "1B01"]).toContain(event.ref);
		}
		for (let i = 1; i < report.worstLate.length; i++) {
			const prev = report.worstLate[i - 1];
			const curr = report.worstLate[i];
			expect(
				prev &&
					curr &&
					(prev.lateMins > curr.lateMins ||
						(prev.lateMins === curr.lateMins && prev.actual <= curr.actual)),
			).toBe(true);
		}
	});

	it("matches single-time late stops and ignores late pass events", () => {
		const map = line(
			"X->--P--P--P--P-->--X",
			{ 5: "Fast", 8: "Fast", 11: "End", 14: "End" },
			{ oneWay: true },
		);
		const tt = timetable([
			service(
				"1C01",
				[
					{ kind: "startNew", time: t("06:00"), rear: cell(0), front: cell(1) },
					{
						kind: "pass",
						time: t("06:00:10"),
						location: "Fast",
						warning: true,
					},
					{
						kind: "stop",
						location: "End",
						arrive: t("06:00:20"),
						warning: true,
					},
					{ kind: "finishExit", time: t("06:00:30"), exits: [cell(20)] },
				],
				{ train: { ...TRAIN, maxSpeedKmh: 15 } },
			),
		]);
		const report = playtest(map, tt, { durationMinutes: 20 });

		expect(
			report.worstLate.some(
				(event) => event.ref === "1C01" && event.location === "End",
			),
		).toBe(true);
		expect(report.worstLate.some((event) => event.location === "Fast")).toBe(
			false,
		);
	});

	it("reports trains stuck at a signal or held behind another train and blocked entries", () => {
		const buffers = new Map_();
		place(buffers, 0, 0, "exit", "EXITLEFT");
		place(buffers, 1, 0, "straight", "STRAIGHTH");
		place(buffers, 2, 0, "straight", "STRAIGHTH");
		place(buffers, 3, 0, "signal", "SIGNALRIGHT");
		place(buffers, 4, 0, "straight", "STRAIGHTH");
		place(buffers, 5, 0, "straight", "STRAIGHTH", true);
		place(buffers, 6, 0, "straight", "STRAIGHTH", true);
		place(buffers, 7, 0, "buffer", "BUFFERRIGHT");
		nameCells(buffers, [5, 6], "Term");
		buffers.makeTrackList();
		const left = buffers.getTrackAt(0, 0);
		const right = buffers.getTrackAt(7 * CELL, 0);
		if (!left || !right) throw new Error("missing endpoints");
		setPreferredDirectionsAlongPath(buffers, left, right);

		const tt = timetable([
			service(
				"1T01",
				[
					{ kind: "startNew", time: t("06:00"), rear: cell(0), front: cell(1) },
					{
						kind: "stop",
						location: "Term",
						arrive: t("06:02"),
						depart: t("06:20"),
					},
					{ kind: "finishRemainHere" },
				],
				{ train: { ...TRAIN, maxSpeedKmh: 1 } },
			),
			service("1T02", [
				{
					kind: "startNew",
					time: t("06:00:10"),
					rear: cell(0),
					front: cell(1),
				},
				{ kind: "stop", location: "Term", arrive: t("06:08") },
				{ kind: "finishRemainHere" },
			]),
		]);
		const report = playtest(buffers, tt, { durationMinutes: 6 });

		const entryStuck = report.stuckTrains.find((s) => s.waitReason === "entry");
		expect(entryStuck).toBeDefined();
		expect(entryStuck?.ref).toBe("1T02");
		expect(entryStuck?.waitedMins).toBeGreaterThan(3);
	});

	it("reports stuck trains waiting at a red signal and clears peak tracking once moving", () => {
		const map = twoWayCorridor();
		const tt = timetable([
			service("1W01", [
				{ kind: "startNew", time: t("06:00"), rear: cell(0), front: cell(1) },
				{
					kind: "stop",
					location: "Midtown",
					arrive: t("06:02"),
					depart: t("06:10"),
				},
				{ kind: "finishExit", time: t("06:14"), exits: [cell(16)] },
			]),
			service("2W02", [
				{ kind: "startNew", time: t("06:01"), rear: cell(16), front: cell(15) },
				{ kind: "stop", location: "Midtown", arrive: t("06:05") },
				{ kind: "finishExit", time: t("06:09"), exits: [cell(0)] },
			]),
		]);
		const report = playtest(map, tt, { durationMinutes: 12 });

		expect(report.stuckTrains.length).toBeGreaterThan(0);
		expect(report.unreached.count).toBeGreaterThan(0);
		expect(report.topRefusals.length).toBeLessThanOrEqual(5);
	});

	it("lists only what was already due when the run ended, earliest first", () => {
		const map = simpleLine();
		const tt = timetable([
			simpleService("1A01", "06:00", "06:05", "06:07", "06:30", {
				train: { ...TRAIN, maxSpeedKmh: 1 },
			}),
			simpleService("1A02", "06:00", "06:15", "06:16", "06:25"),
			simpleService("1A03", "06:40", "06:45", "06:46", "06:55"),
			service("1A04", [
				{ kind: "startNewService", time: t("06:06"), fromRef: "1A01" },
				{ kind: "finishRemainHere" },
			]),
			service("1A05", [
				{ kind: "startNewService", time: t("06:50"), fromRef: "1A03" },
				{ kind: "finishRemainHere" },
			]),
		]);
		const { unreached } = playtest(map, tt, { durationMinutes: 8 });

		expect(unreached.count).toBe(3);
		expect(
			unreached.items.map(({ ref, status, booked }) => [ref, status, booked]),
		).toEqual([
			["1A02", "pending", t("06:00")],
			["1A01", "running", t("06:05")],
			["1A04", "pending", t("06:06")],
		]);
	});

	it("does not call a train that ended its last service stuck or unreached", () => {
		const map = line("X->--P--]", { 5: "Bay" }, { oneWay: true });
		const tt = timetable([
			service("1N01", [
				{ kind: "startNew", time: t("06:00"), rear: cell(0), front: cell(1) },
				{ kind: "stop", location: "Bay", arrive: t("06:05") },
				{ kind: "finishRemainHere" },
			]),
		]);
		const report = playtest(map, tt, { durationMinutes: 30 });

		expect(report.counts.trainsFinished).toBe(1);
		expect(report.stuckTrains).toEqual([]);
		expect(report.unreached.count).toBe(0);
	});

	it("leaves out services formed from a train that ran before the window", () => {
		const forms = (ref: string, time: string, fromRef: string) =>
			service(ref, [
				{ kind: "startNewService", time: t(time), fromRef },
				{ kind: "stop", location: "Ashfield", arrive: t("06:32") },
				{ kind: "finishRemainHere" },
			]);
		const tt = timetable([
			simpleService("1A01", "06:00", "06:04", "06:05", "06:10"),
			forms("1A02", "06:31", "1A01"),
			forms("1A03", "06:31", "1A02"),
			forms("1L01", "06:31", "1L02"),
			forms("1L02", "06:31", "1L01"),
			simpleService("1B01", "06:30", "06:34", "06:35", "06:40"),
		]);
		const report = playtest(simpleLine(), tt, {
			startTime: t("06:30"),
			durationMinutes: 15,
		});

		expect(report.unreached).toEqual({ count: 0, items: [] });
		expect(report.score).toMatchObject({ percent: 100 });
	});

	it("names both trains in a crash and says where it was", () => {
		const map = line("X--PP-----X", { 3: "Halt", 4: "Halt" }, { oneWay: true });
		const calls = (ref: string, time: string) =>
			service(ref, [
				{ kind: "startNew", time: t(time), rear: cell(0), front: cell(1) },
				{
					kind: "stop",
					location: "Halt",
					arrive: t(time),
					depart: t("06:20"),
				},
				{ kind: "finishExit", time: t("06:21"), exits: [cell(10)] },
			]);
		const { counts, incidents } = playtest(
			map,
			timetable([calls("1C01", "06:00"), calls("1C02", "06:00")]),
			{ durationMinutes: 5 },
		);

		expect(counts.crashes).toBe(2);
		expect(incidents.items.map(({ kind, ref }) => [kind, ref])).toEqual([
			["crash", "1C02"],
			["crash", "1C01"],
		]);
		for (const { message, cell: at } of incidents.items) {
			expect(message).toBe("CRASH: 1C02 collided with 1C01");
			expect(at).not.toBeNull();
		}
	});

	it("reports a train the signaller takes away from an entrance", () => {
		const map = line("X--PP-----X", { 3: "Halt", 4: "Halt" }, { oneWay: true });
		const calls = (ref: string, time: string) =>
			service(ref, [
				{ kind: "startNew", time: t(time), rear: cell(0), front: cell(1) },
				{
					kind: "stop",
					location: "Halt",
					arrive: t(time),
					depart: t("06:20"),
				},
				{ kind: "finishExit", time: t("06:21"), exits: [cell(10)] },
			]);
		const { counts, incidents } = playtest(
			map,
			timetable([calls("1C01", "06:00"), calls("1C02", "06:05")]),
			{ durationMinutes: 7 },
		);

		expect(counts.trainsRemoved).toBe(1);
		expect(incidents.items).toEqual([
			{
				kind: "removed",
				time: t("06:04:56"),
				ref: "1C01",
				headcode: "1C01",
				cell: { gx: 4, gy: 0 },
				nearLocation: "Halt",
				message: "1C01 removed from railway by signaller",
			},
		]);
	});

	it("runs past the default time limit when there is none", () => {
		let wall = 0;
		const report = playtest(simpleLine(), timetable([]), {
			durationMinutes: 5,
			maxWallMs: null,
			now: () => {
				wall += 60_000;
				return wall;
			},
		});
		expect(report.window.truncated).toBe(false);
		expect(report.window.reachedTime).toBe(report.window.endTime);
	});

	it("tracks dwelling trains held past their release time behind another train", () => {
		const map = line(
			"[-----PPPP----X",
			{ 6: "First", 7: "First", 8: "Second", 9: "Second" },
			{ oneWay: true },
		);
		const tt = timetable([
			service("1H01", [
				{ kind: "startNew", time: t("06:00"), rear: cell(8), front: cell(9) },
				{
					kind: "stop",
					location: "Second",
					arrive: t("06:00"),
					depart: t("06:12"),
				},
				{ kind: "finishExit", time: t("06:15"), exits: [cell(14)] },
			]),
			service("1H02", [
				{ kind: "startNew", time: t("06:00"), rear: cell(6), front: cell(7) },
				{
					kind: "stop",
					location: "First",
					arrive: t("06:00"),
					depart: t("06:01"),
				},
				{ kind: "finishExit", time: t("06:10"), exits: [cell(14)] },
			]),
		]);
		const report = playtest(map, tt, { durationMinutes: 8 });

		const held = report.stuckTrains.find((s) => s.ref === "1H02");
		expect(held).toBeDefined();
		expect(held?.waitReason).toBe("train");
		expect(held?.nearLocation).toBe("First");
	});

	it("runs in chunks via createPlaytestRunner with idempotent finish and abort", () => {
		const map = simpleLine();
		const tt = timetable([
			simpleService("1A01", "06:00", "06:04", "06:05", "06:10"),
		]);
		const runner = createPlaytestRunner(map, tt, {
			startTime: t("05:30"),
			durationMinutes: 15,
		});
		expect(runner.done).toBe(false);
		expect(runner.step(30)).toBe(true);
		expect(runner.done).toBe(false);
		const aborted = runner.abort();
		expect(runner.done).toBe(true);
		expect(runner.step(30)).toBe(false);
		expect(aborted.window.startTime).toBe(t("06:00"));
		expect(aborted.window.reachedTime).toBe(t("06:00") + 30);
		expect(aborted.window.aborted).toBe(true);
		expect(runner.finish()).toBe(aborted);
		expect(runner.abort()).toBe(aborted);

		const complete = createPlaytestRunner(map, tt, { durationMinutes: 1 });
		while (complete.step(30)) {}
		expect(complete.done).toBe(true);
		expect(complete.abort().window.aborted).toBe(false);
	});
});
