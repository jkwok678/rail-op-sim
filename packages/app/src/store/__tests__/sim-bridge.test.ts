import {
	createEngine,
	deserializeMap,
	Map as RailMap,
} from "@rail-op-sim/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyTimetable, lineMap } from "#/host/__tests__/fixture";
import { pictureMap, pngImage } from "#/lib/__tests__/pictures.fixture";
import { simView } from "#/lib/__tests__/test-helpers";
import { useOperateStore } from "#/store/operate-store";
import {
	closeSimSession,
	openSimSession,
	quietSimCommand,
	restartSimSession,
	resumeNextSession,
	simCommand,
	startSimBridge,
} from "#/store/sim-bridge";
import { memoryTransports } from "#/transport/__tests__/memory";
import type { EngineToHost, HostToEngine } from "#/transport/types";

function setUp() {
	const [host, engine, record] = memoryTransports<HostToEngine, EngineToHost>();
	const fromHost: HostToEngine[] = [];
	engine.onMessage((m) => fromHost.push(m));
	const bridge = startSimBridge(host, lineMap(), emptyTimetable);
	return { bridge, engine, fromHost, record };
}

const view = simView({ time: 1, run: "running" });

beforeEach(() => useOperateStore.getState().reset());

describe("startSimBridge", () => {
	it("loads the railway and waits for the engine", () => {
		const { fromHost } = setUp();
		expect(fromHost[0]?.type).toBe("load");
		expect(useOperateStore.getState().status).toBe("loading");
	});

	it("leaves the pictures out of what it sends", () => {
		const [host, engine] = memoryTransports<HostToEngine, EngineToHost>();
		const fromHost: HostToEngine[] = [];
		engine.onMessage((m) => fromHost.push(m));
		const { pictures } = pictureMap(pngImage("a.png"));
		if (!pictures) throw new Error("no pictures to leave out");
		startSimBridge(host, { ...lineMap(), pictures }, emptyTimetable);
		expect(fromHost[0]).toMatchObject({ type: "load", map: lineMap() });
		expect(fromHost[0]).not.toHaveProperty("map.pictures");
	});

	it("lands views, log lines and readiness in the store", () => {
		const { engine } = setUp();
		engine.send({ type: "ready" });
		engine.send({ type: "state_update", view });
		engine.send({
			type: "log",
			lines: [{ time: 1, level: "info", text: "hello" }],
		});
		const s = useOperateStore.getState();
		expect(s.status).toBe("ready");
		expect(s.view).toBe(view);
		expect(s.log.map((l) => l.text)).toEqual(["hello"]);
	});

	it("lays changes over the view and leaves the rest as it was", () => {
		const { engine } = setUp();
		engine.send({ type: "state_update", view });
		const { run, speed, message, trains, counters } = view;
		const routes = [{ id: "R1", kind: "auto" as const, segs: [] }];
		engine.send({
			type: "state_changes",
			changes: { time: 2, run, speed, message, trains, counters, routes },
		});
		const next = useOperateStore.getState().view;
		expect(next).toEqual({ ...view, time: 2, routes });
		expect(next?.signals).toBe(view.signals);
		expect(next?.levelCrossings).toBe(view.levelCrossings);
	});

	it("ignores changes that arrive before any view", () => {
		const { engine } = setUp();
		engine.send({ type: "state_changes", changes: view });
		expect(useOperateStore.getState().view).toBeNull();
	});

	it("closes the menu and dialog of a train that changes say has left", () => {
		const { engine } = setUp();
		engine.send({ type: "state_update", view });
		useOperateStore.setState({
			trainMenu: { trainId: 1, screenX: 0, screenY: 0 },
			trainDialog: { kind: "removeTrain", trainId: 1 },
			timetables: { 1: [] },
		});
		engine.send({ type: "state_changes", changes: { ...view, trains: [] } });
		expect(useOperateStore.getState()).toMatchObject({
			trainMenu: null,
			trainDialog: null,
			timetables: {},
		});
	});

	it("resolves a command with the engine's answer", async () => {
		const { bridge, engine, fromHost } = setUp();
		const pending = bridge.command({ type: "run" });
		const sent = fromHost[1];
		if (sent?.type !== "command") throw new Error("no command sent");
		engine.send({ type: "command_result", id: sent.id, result: { ok: true } });
		await expect(pending).resolves.toEqual({ ok: true });
	});

	it("shows an engine error", () => {
		const { engine } = setUp();
		engine.send({ type: "error", message: "boom" });
		expect(useOperateStore.getState()).toMatchObject({
			status: "error",
			error: "boom",
		});
	});

	it("settles waiting commands when the engine reports an error", async () => {
		const { bridge, engine } = setUp();
		const pending = bridge.command({ type: "run" });
		engine.send({ type: "error", message: "boom" });
		await expect(pending).resolves.toEqual({ ok: false, message: "boom" });
	});

	it("fails the session when the connection itself fails", async () => {
		const { bridge, record } = setUp();
		const pending = bridge.command({ type: "run" });
		record.fail.left("The simulation worker failed unexpectedly.");
		expect(useOperateStore.getState()).toMatchObject({
			status: "error",
			error: "The simulation worker failed unexpectedly.",
		});
		await expect(pending).resolves.toEqual({
			ok: false,
			message: "The simulation worker failed unexpectedly.",
		});
		// A dead connection answers nothing, so later commands are refused outright.
		await expect(bridge.command({ type: "run" })).resolves.toMatchObject({
			ok: false,
		});
	});

	it("stops listening for connection errors on dispose", () => {
		const { bridge, record } = setUp();
		bridge.dispose();
		record.fail.left("late");
		expect(useOperateStore.getState().status).toBe("idle");
	});

	it("disposes the engine and settles outstanding commands", async () => {
		const { bridge, fromHost, record } = setUp();
		const pending = bridge.command({ type: "run" });
		bridge.dispose();
		await expect(pending).resolves.toMatchObject({ ok: false });
		expect(fromHost[fromHost.length - 1]).toEqual({ type: "dispose" });
		expect(record.closed.left).toBe(true);
		expect(useOperateStore.getState().status).toBe("idle");
	});
});

describe("openSimSession", () => {
	afterEach(() => {
		closeSimSession();
		vi.unstubAllGlobals();
	});

	it("lands a Worker that cannot be created as an error, not a throw", () => {
		vi.stubGlobal(
			"Worker",
			class {
				constructor() {
					throw new Error("Workers are blocked");
				}
			},
		);
		expect(() => openSimSession(lineMap(), emptyTimetable)).not.toThrow();
		expect(useOperateStore.getState()).toMatchObject({
			status: "error",
			error: "The simulation worker could not start: Workers are blocked",
		});
	});

	it("restarts with the same railway and timetable on a fresh worker", () => {
		const first = memoryTransports<HostToEngine, EngineToHost>();
		const map = lineMap();
		openSimSession(map, emptyTimetable, first[0]);
		first[2].fail.left("dead");
		expect(useOperateStore.getState().status).toBe("error");

		const created: unknown[] = [];
		const posted: unknown[] = [];
		vi.stubGlobal(
			"Worker",
			class {
				constructor() {
					created.push(this);
				}
				postMessage(message: unknown) {
					posted.push(message);
				}
				addEventListener() {}
				removeEventListener() {}
				terminate() {}
			},
		);
		restartSimSession();
		expect(created).toHaveLength(1);
		expect(first[2].closed.left).toBe(true);
		expect(posted[0]).toEqual({
			type: "load",
			map,
			timetable: emptyTimetable,
		});
		expect(useOperateStore.getState().status).toBe("loading");
	});

	it("does nothing to restart when no session was opened", () => {
		closeSimSession();
		restartSimSession();
		expect(useOperateStore.getState().status).toBe("idle");
	});
});

describe("the notice a command leaves", () => {
	afterEach(() => closeSimSession());

	/** Opens a session on an engine that refuses everything with "no". */
	const refusingSession = (announced?: { announced: true }) => {
		const [host, engine] = memoryTransports<HostToEngine, EngineToHost>();
		openSimSession(lineMap(), emptyTimetable, host);
		engine.onMessage((m) => {
			if (m.type !== "command") return;
			const result = { ok: false as const, message: "no", ...announced };
			engine.send({ type: "command_result", id: m.id, result });
		});
	};
	const notice = () => useOperateStore.getState().notice;

	it("is the engine's reply", async () => {
		refusingSession();
		await simCommand({ type: "run" });
		expect(notice()).toBe("no");
	});

	it("is cleared by a refusal that a message box has already told", async () => {
		refusingSession({ announced: true });
		useOperateStore.getState().setNotice("before");
		await expect(simCommand({ type: "run" })).resolves.toMatchObject({
			message: "no",
		});
		expect(notice()).toBeNull();
	});

	it("is left as it was by a quiet command, which still gets its answer", async () => {
		refusingSession();
		useOperateStore.getState().setNotice("before");
		await expect(quietSimCommand({ type: "run" })).resolves.toEqual({
			ok: false,
			message: "no",
		});
		expect(notice()).toBe("before");
	});

	it("is left as it was with no session open", async () => {
		await expect(quietSimCommand({ type: "run" })).resolves.toMatchObject({
			ok: false,
		});
		await expect(simCommand({ type: "run" })).resolves.toMatchObject({
			ok: false,
		});
		expect(notice()).toBeNull();
	});
});

describe("asking for the whole log", () => {
	afterEach(() => closeSimSession());

	it("resolves with the lines the engine sends", async () => {
		const { bridge, engine } = setUp();
		engine.onMessage((m) => {
			if (m.type !== "requestLog") return;
			const lines = [{ time: 1, level: "info" as const, text: "hello" }];
			engine.send({ type: "full_log", id: m.id, lines, cut: true });
		});
		await expect(bridge.requestLog()).resolves.toEqual({
			lines: [{ time: 1, level: "info", text: "hello" }],
			cut: true,
		});
	});

	it("resolves null when the engine refuses, or the session ends first", async () => {
		const { bridge, engine } = setUp();
		engine.onMessage((m) => {
			if (m.type !== "requestLog") return;
			const result = { ok: false as const, message: "no" };
			engine.send({ type: "command_result", id: m.id, result });
		});
		await expect(bridge.requestLog()).resolves.toBeNull();

		const ended = setUp();
		const pending = ended.bridge.requestLog();
		ended.bridge.dispose();
		await expect(pending).resolves.toBeNull();
	});

	it("resolves null once the engine has failed", async () => {
		const { bridge, engine } = setUp();
		const pending = bridge.requestLog();
		engine.send({ type: "error", message: "broken" });
		await expect(pending).resolves.toBeNull();
	});
});

describe("resuming a session", () => {
	afterEach(() => closeSimSession());

	const snapshot = () => {
		const map = new RailMap();
		deserializeMap(lineMap(), map);
		return createEngine({ map, timetable: emptyTimetable }).snapshot();
	};

	it("stores the snapshots the engine sends", () => {
		const { engine } = setUp();
		const snap = snapshot();
		engine.send({ type: "snapshot", snapshot: snap });
		expect(useOperateStore.getState().snapshot).toEqual(snap);
	});

	it("loads the next session from the handed-over snapshot, once", () => {
		const snap = snapshot();
		resumeNextSession(snap);
		const first = memoryTransports<HostToEngine, EngineToHost>();
		const sent: HostToEngine[] = [];
		first[1].onMessage((m) => sent.push(m));
		openSimSession(lineMap(), emptyTimetable, first[0]);
		expect(sent[0]).toMatchObject({ type: "load", snapshot: snap });
		expect(useOperateStore.getState().snapshot).toEqual(snap);

		const second = memoryTransports<HostToEngine, EngineToHost>();
		const again: HostToEngine[] = [];
		second[1].onMessage((m) => again.push(m));
		openSimSession(lineMap(), emptyTimetable, second[0]);
		expect(again[0]).toMatchObject({ type: "load", snapshot: undefined });
	});
});
