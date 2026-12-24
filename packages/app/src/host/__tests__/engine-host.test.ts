import {
	applyViewChanges,
	createEngine,
	deserializeMap,
	Map as RailMap,
	type SimView,
} from "@rail-op-sim/shared";
import { describe, expect, it } from "vitest";
import { type HostClock, startEngineHost } from "#/host/engine-host";
import { memoryTransports } from "#/transport/__tests__/memory";
import type { EngineToHost } from "#/transport/types";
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
	const advance = (ms: number) => {
		const end = now + ms;
		for (;;) {
			tasks.sort((a, b) => a.at - b.at);
			const task = tasks[0];
			if (!task || task.at > end) break;
			tasks.shift();
			now = task.at;
			task.fn();
		}
		now = end;
	};
	return { clock, advance };
}

function setUp() {
	const [host, engineEnd, record] = memoryTransports<unknown, EngineToHost>();
	const { clock, advance } = fakeClock();
	startEngineHost(engineEnd, clock, () => 0);
	const received: EngineToHost[] = [];
	host.onMessage((m) => received.push(m));
	return { host, received, advance, record };
}

const latestView = (received: EngineToHost[]) => {
	let view: SimView | null = null;
	for (const m of received) {
		if (m.type === "state_update") view = m.view;
		if (m.type === "state_changes" && view) {
			view = applyViewChanges(view, m.changes);
		}
	}
	return view;
};

const stateMessages = (received: EngineToHost[]) =>
	received.flatMap((m) =>
		m.type === "state_update" || m.type === "state_changes" ? [m.type] : [],
	);

describe("engine host", () => {
	it("loads a railway and publishes its view", () => {
		const { host, received } = setUp();
		host.send({ type: "load", map: lineMap(), timetable: emptyTimetable });
		expect(received[0]).toEqual({ type: "ready" });
		expect(latestView(received)?.run).toBe("prestart");
	});

	it("answers commands and runs the clock at the chosen speed", () => {
		const { host, received, advance } = setUp();
		host.send({ type: "load", map: lineMap(), timetable: emptyTimetable });
		host.send({ type: "command", id: 7, cmd: { type: "setSpeed", speed: 4 } });
		host.send({ type: "command", id: 8, cmd: { type: "run" } });
		expect(received).toContainEqual({
			type: "command_result",
			id: 8,
			result: { ok: true },
		});
		advance(1000);
		const view = latestView(received);
		expect(view?.time).toBeGreaterThan(6 * 3600 + 3);
		expect(view?.time).toBeLessThanOrEqual(6 * 3600 + 4.01);
	});

	it("reports a malformed message instead of acting on it", () => {
		const { host, received } = setUp();
		host.send({ type: "command", id: 1, cmd: { type: "fly" } });
		expect(received[0]?.type).toBe("error");
	});

	it("refuses commands before anything is loaded", () => {
		const { host, received } = setUp();
		host.send({ type: "command", id: 1, cmd: { type: "run" } });
		expect(received[0]).toMatchObject({
			type: "command_result",
			result: { ok: false },
		});
	});

	it("stops and closes on dispose", () => {
		const { host, record, advance, received } = setUp();
		host.send({ type: "load", map: lineMap(), timetable: emptyTimetable });
		host.send({ type: "dispose" });
		const count = received.length;
		advance(1000);
		expect(received).toHaveLength(count);
		expect(record.closed.right).toBe(true);
	});

	it("publishes only changed views", () => {
		const { host, received, advance } = setUp();
		host.send({ type: "load", map: lineMap(), timetable: emptyTimetable });
		const updates = () => stateMessages(received).length;
		const before = updates();
		advance(1000);
		expect(updates()).toBe(before);
		host.send({ type: "command", id: 1, cmd: { type: "setSpeed", speed: 4 } });
		expect(updates()).toBe(before + 1);
	});

	it("sends the whole view once, then only changes", () => {
		const { host, received, advance } = setUp();
		host.send({ type: "load", map: lineMap(), timetable: emptyTimetable });
		expect(stateMessages(received)).toEqual(["state_update"]);
		host.send({ type: "command", id: 1, cmd: { type: "run" } });
		advance(200);
		const [first, ...later] = stateMessages(received);
		expect(first).toBe("state_update");
		expect(later.length).toBeGreaterThan(1);
		expect(new Set(later)).toEqual(new Set(["state_changes"]));
	});

	it("starts again from the whole view when another railway is loaded", () => {
		const { host, received, advance } = setUp();
		const load = { type: "load", map: lineMap(), timetable: emptyTimetable };
		host.send(load);
		host.send({ type: "command", id: 1, cmd: { type: "run" } });
		advance(500);
		received.length = 0;
		host.send(load);
		expect(stateMessages(received)).toEqual(["state_update"]);
		expect(latestView(received)?.run).toBe("prestart");
	});

	it("sends a snapshot after a command and every few seconds while it changes", () => {
		const { host, received, advance } = setUp();
		host.send({ type: "load", map: lineMap(), timetable: emptyTimetable });
		const snapshots = () => received.filter((m) => m.type === "snapshot");
		const before = snapshots().length;
		host.send({ type: "command", id: 1, cmd: { type: "run" } });
		expect(snapshots()).toHaveLength(before + 1);
		advance(1000);
		expect(snapshots()).toHaveLength(before + 1);
		advance(5000);
		expect(snapshots()).toHaveLength(before + 2);
	});

	it("sends the session as it is now when asked, without touching it", () => {
		const { host, received, advance } = setUp();
		host.send({ type: "load", map: lineMap(), timetable: emptyTimetable });
		host.send({ type: "command", id: 1, cmd: { type: "run" } });
		advance(1000);
		const before = received.length;
		host.send({ type: "requestSnapshot", id: 2 });
		expect(received.slice(before)).toMatchObject([
			{ type: "snapshot", snapshot: { state: { run: "running" } } },
			{ type: "command_result", id: 2, result: { ok: true } },
		]);
		// Nothing has changed since, so the one already sent still stands.
		host.send({ type: "requestSnapshot", id: 3 });
		expect(received.at(-2)?.type).toBe("command_result");
		advance(200);
		expect(latestView(received)?.run).toBe("running");
	});

	it("sends every line of the log when asked", () => {
		const { host, received } = setUp();
		host.send({ type: "load", map: lineMap(), timetable: emptyTimetable });
		host.send({ type: "requestLog", id: 4 });
		expect(received.at(-1)).toEqual({
			type: "full_log",
			id: 4,
			lines: [],
			cut: false,
		});
	});

	it("refuses a log request before anything is loaded", () => {
		const { host, received } = setUp();
		host.send({ type: "requestLog", id: 5 });
		expect(received.at(-1)).toMatchObject({
			type: "command_result",
			id: 5,
			result: { ok: false },
		});
	});

	it("resumes a loaded snapshot paused at its clock time", () => {
		const map = new RailMap();
		deserializeMap(lineMap(), map);
		const engine = createEngine({ map, timetable: emptyTimetable });
		engine.handle({ type: "run" });
		engine.advance(120);
		const { host, received } = setUp();
		host.send({
			type: "load",
			map: lineMap(),
			timetable: emptyTimetable,
			snapshot: engine.snapshot(),
		});
		expect(latestView(received)).toMatchObject({
			run: "paused",
			time: engine.state.time,
		});
	});

	it("ends the session when the snapshot belongs to another railway", () => {
		const engine = createEngine({
			map: new RailMap(),
			timetable: emptyTimetable,
		});
		const { host, received } = setUp();
		host.send({
			type: "load",
			map: lineMap(),
			timetable: emptyTimetable,
			snapshot: engine.snapshot(),
		});
		expect(received.at(-1)).toMatchObject({ type: "error" });
	});
});
