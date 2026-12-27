import { Map as RailMap } from "@rail-op-sim/shared";
import { describe, expect, it, vi } from "vitest";
import type { HostClock } from "#/host/engine-host";
import {
	type HostToPlaytest,
	type PlaytestToHost,
	parseHostToPlaytest,
	playtestToHostSchema,
	startPlaytestHost,
} from "#/host/playtest-host";
import { memoryTransports } from "#/transport/__tests__/memory";
import { emptyTimetable, lineMap } from "./fixture";

function fakeClock() {
	let now = 0;
	const tasks: { at: number; fn: () => void; id: number }[] = [];
	let nextId = 1;
	const clock: HostClock = {
		now: () => now,
		schedule(fn, ms) {
			const id = nextId++;
			tasks.push({ at: now + ms, fn, id });
			return () => {
				const i = tasks.findIndex((t) => t.id === id);
				if (i >= 0) tasks.splice(i, 1);
			};
		},
	};
	const runNext = (): boolean => {
		tasks.sort((a, b) => a.at - b.at);
		const task = tasks.shift();
		if (!task) return false;
		now = task.at;
		task.fn();
		return true;
	};
	const flush = (): void => {
		while (runNext()) {}
	};
	return { clock, runNext, flush, pending: () => tasks.length };
}

function setUp() {
	const [host, workerEnd, record] = memoryTransports<unknown, PlaytestToHost>();
	const fake = fakeClock();
	startPlaytestHost(workerEnd, fake.clock);
	const received: PlaytestToHost[] = [];
	host.onMessage((m) => received.push(m));
	return { host, received, record, ...fake };
}

describe("playtest-host schemas", () => {
	it("accepts valid run, cancel, and dispose messages", () => {
		const map = lineMap();
		const run: HostToPlaytest = {
			type: "run",
			id: 1,
			map,
			timetable: emptyTimetable,
			options: {
				startTime: emptyTimetable.startTime,
				durationMinutes: 30,
				maxWallMs: 5000,
				seed: 7,
				disruptions: "minor",
			},
		};
		expect(parseHostToPlaytest(run).ok).toBe(true);
		expect(parseHostToPlaytest({ type: "cancel", id: 1 }).ok).toBe(true);
		expect(parseHostToPlaytest({ type: "dispose" }).ok).toBe(true);
		expect(
			parseHostToPlaytest({
				type: "run",
				id: 2,
				map,
				timetable: emptyTimetable,
				options: { durationMinutes: "full", maxWallMs: null },
			}).ok,
		).toBe(true);
	});

	it("rejects malformed host messages including bad map or timetable", () => {
		expect(parseHostToPlaytest({ type: "unknown" }).ok).toBe(false);
		expect(
			parseHostToPlaytest({
				type: "run",
				id: 1,
				map: { bad: true },
				timetable: emptyTimetable,
			}).ok,
		).toBe(false);
		expect(
			parseHostToPlaytest({
				type: "run",
				id: 1,
				map: lineMap(),
				timetable: { broken: true },
			}).ok,
		).toBe(false);
	});

	it("validates PlaytestToHost messages", () => {
		expect(
			playtestToHostSchema.safeParse({
				type: "progress",
				id: 1,
				progress: {
					currentTime: 21600,
					startTime: 21600,
					endTime: 23400,
					fraction: 0.5,
					trainsRunning: 1,
					elapsedWallMs: 12,
				},
			}).success,
		).toBe(true);
		expect(
			playtestToHostSchema.safeParse({ type: "error", message: "boom" })
				.success,
		).toBe(true);
		expect(
			playtestToHostSchema.safeParse({
				type: "error",
				id: 3,
				message: "failed",
			}).success,
		).toBe(true);
		expect(
			playtestToHostSchema.safeParse({ type: "progress", id: "bad" }).success,
		).toBe(false);
	});
});

describe("startPlaytestHost", () => {
	it("runs in chunks, emits progress messages, and finishes with a valid report", () => {
		const { host, received, flush } = setUp();
		host.send({
			type: "run",
			id: 1,
			map: lineMap(),
			timetable: emptyTimetable,
			options: { durationMinutes: 2 },
		});
		flush();

		const progress = received.filter((m) => m.type === "progress");
		expect(progress.length).toBeGreaterThanOrEqual(4);
		expect(progress.at(-1)).toMatchObject({
			type: "progress",
			id: 1,
			progress: { fraction: 1 },
		});
		const done = received.at(-1);
		expect(done?.type).toBe("done");
		expect(playtestToHostSchema.safeParse(done).success).toBe(true);
		if (done?.type === "done") {
			expect(done.id).toBe(1);
			expect(done.report.window.aborted).toBe(false);
			expect(done.report.window.truncated).toBe(false);
		}
	});

	it("cancels an active run between chunks and ignores mismatched cancel ids", () => {
		const { host, received, runNext, pending } = setUp();
		host.send({
			type: "run",
			id: 4,
			map: lineMap(),
			timetable: emptyTimetable,
			options: { durationMinutes: 10 },
		});
		expect(runNext()).toBe(true);

		host.send({ type: "cancel", id: 999 });
		expect(received.some((m) => m.type === "done")).toBe(false);

		host.send({ type: "cancel", id: 4 });
		expect(pending()).toBe(0);
		const done = received.at(-1);
		expect(done?.type).toBe("done");
		if (done?.type === "done") {
			expect(done.id).toBe(4);
			expect(done.report.window.aborted).toBe(true);
			expect(done.report.window.reachedTime).toBe(
				emptyTimetable.startTime + 30,
			);
		}
	});

	it("cancels the previous run when a new run supersedes it", () => {
		const { host, received, runNext, flush } = setUp();
		host.send({
			type: "run",
			id: 1,
			map: lineMap(),
			timetable: emptyTimetable,
			options: { durationMinutes: 5 },
		});
		expect(runNext()).toBe(true);

		host.send({
			type: "run",
			id: 2,
			map: lineMap(),
			timetable: emptyTimetable,
			options: { durationMinutes: 1 },
		});
		flush();

		const doneMessages = received.filter((m) => m.type === "done");
		expect(doneMessages).toHaveLength(2);
		expect(doneMessages[0]?.id).toBe(1);
		expect(doneMessages[0]?.report.window.aborted).toBe(true);
		expect(doneMessages[1]?.id).toBe(2);
		expect(doneMessages[1]?.report.window.aborted).toBe(false);
	});

	it("sends error messages on malformed input, runtime throws, and transport errors", () => {
		const { host, received, record, flush } = setUp();
		host.send({ type: "bogus" });
		expect(received.at(-1)).toMatchObject({ type: "error" });

		const validMap = lineMap();
		const brokenSpy = vi
			.spyOn(RailMap.prototype, "addTrack")
			.mockImplementationOnce(() => {
				throw new Error("bad track");
			});
		host.send({
			type: "run",
			id: 7,
			map: validMap,
			timetable: emptyTimetable,
		});
		brokenSpy.mockRestore();
		expect(received.at(-1)).toEqual({
			type: "error",
			id: 7,
			message: "bad track",
		});

		const failingClock = fakeClock();
		const [h2, w2] = memoryTransports<unknown, PlaytestToHost>();
		startPlaytestHost(w2, {
			now: () => {
				throw "clock blew up";
			},
			schedule: failingClock.clock.schedule,
		});
		const recv2: PlaytestToHost[] = [];
		h2.onMessage((m) => recv2.push(m));
		h2.send({
			type: "run",
			id: 9,
			map: lineMap(),
			timetable: emptyTimetable,
		});
		expect(recv2.at(-1)).toEqual({
			type: "error",
			id: 9,
			message: "clock blew up",
		});

		const [h3, w3] = memoryTransports<unknown, PlaytestToHost>();
		const c3 = fakeClock();
		let calls = 0;
		startPlaytestHost(w3, {
			now: () => {
				calls += 1;
				if (calls > 2) throw new Error("mid-run crash");
				return 0;
			},
			schedule: c3.clock.schedule,
		});
		const recv3: PlaytestToHost[] = [];
		h3.onMessage((m) => recv3.push(m));
		h3.send({
			type: "run",
			id: 11,
			map: lineMap(),
			timetable: emptyTimetable,
			options: { durationMinutes: 2 },
		});
		c3.flush();
		expect(recv3.at(-1)).toEqual({
			type: "error",
			id: 11,
			message: "mid-run crash",
		});

		record.fail.right("channel dropped");
		expect(received.at(-1)).toEqual({
			type: "error",
			message: "channel dropped",
		});

		host.send({
			type: "run",
			id: 12,
			map: lineMap(),
			timetable: emptyTimetable,
			options: { durationMinutes: 2 },
		});
		record.fail.right("channel dropped mid-run");
		expect(received.at(-1)).toEqual({
			type: "error",
			id: 12,
			message: "channel dropped mid-run",
		});
		flush();

		const [h4, w4] = memoryTransports<unknown, PlaytestToHost>();
		w4.close = () => {
			throw new Error("close failed");
		};
		startPlaytestHost(w4, fakeClock().clock);
		const recv4: PlaytestToHost[] = [];
		h4.onMessage((m) => recv4.push(m));
		h4.send({ type: "dispose" });
		expect(recv4.at(-1)).toEqual({
			type: "error",
			message: "close failed",
		});
	});

	it("stops the timer and closes the transport on dispose", () => {
		const { host, received, record, flush } = setUp();
		host.send({
			type: "run",
			id: 1,
			map: lineMap(),
			timetable: emptyTimetable,
			options: { durationMinutes: 5 },
		});
		host.send({ type: "dispose" });
		flush();
		expect(received).toHaveLength(0);
		expect(record.closed.right).toBe(true);
	});
});
