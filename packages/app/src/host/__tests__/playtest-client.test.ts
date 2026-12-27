import {
	NO_SCORE_MESSAGE,
	PLAYTEST_CAVEAT,
	type PlaytestProgress,
	type PlaytestReport,
} from "@rail-op-sim/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	createPlaytestClient,
	type PlaytestClientTransport,
} from "#/host/playtest-client";
import type { HostToPlaytest, PlaytestToHost } from "#/host/playtest-host";
import { memoryTransports } from "#/transport/__tests__/memory";
import { emptyTimetable, lineMap } from "./fixture";

function sampleReport(aborted = false): PlaytestReport {
	return {
		window: {
			startTime: 21600,
			endTime: 25200,
			reachedTime: aborted ? 21660 : 25200,
			truncated: false,
			aborted,
		},
		score: { scored: false, message: NO_SCORE_MESSAGE },
		counts: {
			onTimeArrivals: 0,
			lateArrivals: 0,
			earlyArrivals: 0,
			onTimeDeps: 0,
			lateDeps: 0,
			onTimeExits: 0,
			lateExits: 0,
			earlyExits: 0,
			missedStops: 0,
			spads: 0,
			crashes: 0,
			derailments: 0,
			trainsStarted: 0,
			trainsFinished: 0,
			trainsRemoved: 0,
		},
		incidents: { count: 0, items: [] },
		worstLate: [],
		stuckTrains: [],
		unreached: { count: 0, items: [] },
		topRefusals: [],
		caveat: PLAYTEST_CAVEAT,
	};
}

function makeHarness() {
	const connections: {
		worker: ReturnType<
			typeof memoryTransports<HostToPlaytest, PlaytestToHost>
		>[1];
		record: ReturnType<
			typeof memoryTransports<HostToPlaytest, PlaytestToHost>
		>[2];
	}[] = [];
	const connect = vi.fn((): PlaytestClientTransport => {
		const [clientEnd, workerEnd, record] = memoryTransports<
			HostToPlaytest,
			PlaytestToHost
		>();
		connections.push({ worker: workerEnd, record });
		return clientEnd;
	});
	const client = createPlaytestClient(connect);
	return { client, connect, connections };
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("playtest-client", () => {
	it("runs, strips pictures, forwards progress, resolves done, and reuses the worker", async () => {
		const { client, connect, connections } = makeHarness();
		const map = {
			...lineMap(),
			pictures: { images: [], places: [] },
		};
		const seen: PlaytestProgress[] = [];
		const handle = client.run(map, emptyTimetable, {
			startTime: 21600,
			durationMinutes: 30,
			maxWallMs: 2000,
			seed: 3,
			disruptions: "minor",
			onProgress: (p) => seen.push(p),
		});

		const firstConn = connections[0];
		if (!firstConn) throw new Error("missing connection");
		const sent = firstConn.record.sentByLeft[0];
		expect(sent).toMatchObject({
			type: "run",
			id: 1,
			options: {
				startTime: 21600,
				durationMinutes: 30,
				maxWallMs: 2000,
				seed: 3,
				disruptions: "minor",
			},
		});
		if (sent?.type === "run") {
			expect(sent.map.pictures).toBeUndefined();
		}

		const progress: PlaytestProgress = {
			currentTime: 22500,
			startTime: 21600,
			endTime: 23400,
			fraction: 0.5,
			trainsRunning: 0,
			elapsedWallMs: 5,
		};
		firstConn.worker.send({ type: "progress", id: 1, progress });
		expect(seen).toEqual([progress]);

		const report = sampleReport();
		firstConn.worker.send({ type: "done", id: 1, report });
		await expect(handle.promise).resolves.toEqual(report);

		// why: second run must reuse the same worker connection without calling connect again.
		const second = client.run(lineMap(), emptyTimetable);
		expect(connect).toHaveBeenCalledTimes(1);
		firstConn.worker.send({ type: "done", id: 2, report });
		firstConn.worker.send({ type: "done", id: 999, report });
		await expect(second.promise).resolves.toEqual(report);
	});

	it("cancels via handle and AbortSignal, and rejects immediately for an already-aborted signal", async () => {
		const { client, connect, connections } = makeHarness();

		const preAborted = new AbortController();
		preAborted.abort();
		const skipped = client.run(lineMap(), emptyTimetable, {
			signal: preAborted.signal,
		});
		skipped.cancel();
		await expect(skipped.promise).rejects.toThrow("Playtest cancelled.");
		expect(connect).not.toHaveBeenCalled();

		const handle = client.run(lineMap(), emptyTimetable);
		handle.cancel();
		const conn = connections[0];
		if (!conn) throw new Error("missing connection");
		expect(conn.record.sentByLeft.at(-1)).toEqual({ type: "cancel", id: 1 });
		conn.worker.send({ type: "done", id: 1, report: sampleReport(true) });
		await expect(handle.promise).resolves.toMatchObject({
			window: { aborted: true },
		});
		// why: cancelling after completion must be a no-op.
		handle.cancel();
		expect(conn.record.sentByLeft).toHaveLength(2);

		const controller = new AbortController();
		const abortedRun = client.run(lineMap(), emptyTimetable, {
			signal: controller.signal,
		});
		controller.abort();
		expect(conn.record.sentByLeft.at(-1)).toEqual({ type: "cancel", id: 2 });
		conn.worker.send({ type: "done", id: 2, report: sampleReport(true) });
		await expect(abortedRun.promise).resolves.toMatchObject({
			window: { aborted: true },
		});
	});

	it("rejects single or all pending runs on worker error messages", async () => {
		const { client, connections } = makeHarness();
		const first = client.run(lineMap(), emptyTimetable);
		const second = client.run(lineMap(), emptyTimetable);
		const conn = connections[0];
		if (!conn) throw new Error("missing connection");

		conn.worker.send({ type: "error", id: 1, message: "bad run" });
		conn.worker.send({ type: "error", id: 999, message: "stale" });
		await expect(first.promise).rejects.toThrow("bad run");

		conn.worker.send({ type: "error", message: "protocol broke" });
		await expect(second.promise).rejects.toThrow("protocol broke");
	});

	it("resets the cached transport on onError so a later run can retry", async () => {
		const { client, connect, connections } = makeHarness();
		const first = client.run(lineMap(), emptyTimetable);
		const conn1 = connections[0];
		if (!conn1) throw new Error("missing first connection");
		conn1.record.fail.left("worker crashed");
		await expect(first.promise).rejects.toThrow("worker crashed");
		expect(conn1.record.closed.left).toBe(true);

		const second = client.run(lineMap(), emptyTimetable);
		expect(connect).toHaveBeenCalledTimes(2);
		const conn2 = connections[1];
		if (!conn2) throw new Error("missing second connection");
		conn2.worker.send({ type: "done", id: 2, report: sampleReport() });
		await expect(second.promise).resolves.toEqual(sampleReport());
	});

	it("handles connect throwing and non-Error throws cleanly", async () => {
		const client = createPlaytestClient(() => {
			throw new Error("no worker support");
		});
		await expect(client.run(lineMap(), emptyTimetable).promise).rejects.toThrow(
			"no worker support",
		);

		const stringThrowClient = createPlaytestClient(() => {
			throw "blocked script";
		});
		await expect(
			stringThrowClient.run(lineMap(), emptyTimetable).promise,
		).rejects.toThrow("blocked script");
	});

	it("disposes cleanly, sending dispose and rejecting pending runs", async () => {
		const { client, connections } = makeHarness();
		const handle = client.run(lineMap(), emptyTimetable);
		const conn = connections[0];
		if (!conn) throw new Error("missing connection");

		client.dispose();
		expect(conn.record.sentByLeft.at(-1)).toEqual({ type: "dispose" });
		expect(conn.record.closed.left).toBe(true);
		await expect(handle.promise).rejects.toThrow("Playtest worker disposed.");

		// why: disposing twice when no transport is active is safe.
		client.dispose();
	});

	it("uses the default Worker connector when none is provided", async () => {
		const terminated = vi.fn();
		const listeners = new Map<string, Set<(e: Event) => void>>();
		const postMessage = vi.fn();
		class FakeWorker {
			postMessage = postMessage;
			terminate = terminated;
			addEventListener(type: string, fn: (e: Event) => void) {
				const set = listeners.get(type) ?? new Set();
				set.add(fn);
				listeners.set(type, set);
			}
			removeEventListener(type: string, fn: (e: Event) => void) {
				listeners.get(type)?.delete(fn);
			}
		}
		vi.stubGlobal("Worker", FakeWorker);

		const client = createPlaytestClient();
		const handle = client.run(lineMap(), emptyTimetable);
		expect(postMessage).toHaveBeenCalledTimes(1);
		client.dispose();
		expect(terminated).toHaveBeenCalledTimes(1);
		await expect(handle.promise).rejects.toThrow("Playtest worker disposed.");
	});
});
