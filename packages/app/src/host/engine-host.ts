import {
	createEngine,
	deserializeMap,
	type Engine,
	Map as RailMap,
} from "@rail-op-sim/shared";
import type { Cancel } from "#/lib/timers";
import { parseHostMessage } from "#/transport/schemas";
import type {
	EngineToHost,
	HostToEngine,
	SimTransport,
} from "#/transport/types";

/** why: the clock is injected so a test can drive the loop without `performance.now`. */

export interface HostClock {
	now(): number;
	schedule(fn: () => void, ms: number): Cancel;
}

const FRAME_MS = 16;
/** why: 10 Hz is enough for a signalling panel, and publishing every frame would flood the host. */
const VIEW_MS = 100;
/** why: a stalled tab must not lurch the clock forward by the whole gap. */
const MAX_FRAME_S = 0.25;
/** why: often enough that a reload loses only seconds, rarely enough that saving does not cost frames. */
const SNAPSHOT_MS = 5000;

export function startEngineHost<In>(
	transport: SimTransport<In, EngineToHost>,
	clock: HostClock,
	/** why: injected like the clock, so a test can fix the random events. */
	newSeed: () => number,
): void {
	let engine: Engine | null = null;
	let timer: Cancel | null = null;
	let last = 0;
	let lastView = 0;
	let lastVersion = 0;
	let lastSnapshot = 0;
	let lastSnapshotVersion = -1;

	/** why: `force` follows a command, so a signaller's action is saved without waiting for the next tick. */
	const publishSnapshot = (force: boolean): void => {
		if (!engine || engine.version === lastSnapshotVersion) return;
		const now = clock.now();
		if (!force && now - lastSnapshot < SNAPSHOT_MS) return;
		lastSnapshot = now;
		lastSnapshotVersion = engine.version;
		transport.send({ type: "snapshot", snapshot: engine.snapshot() });
	};

	const publishChanges = (): void => {
		if (!engine) return;
		lastView = clock.now();
		if (engine.version === lastVersion) return;
		lastVersion = engine.version;
		transport.send({ type: "state_changes", changes: engine.drainChanges() });
	};

	const publishView = (): void => {
		if (!engine) return;
		lastView = clock.now();
		lastVersion = engine.version;
		transport.send({ type: "state_update", view: engine.view() });
	};

	/** why: timetables go ahead of the view, so its trains already have their rows. */
	const publish = (sendState = publishChanges): void => {
		if (!engine) return;
		const rows = engine.drainTimetables();
		if (Object.keys(rows).length > 0) {
			transport.send({ type: "timetables", rows });
		}
		sendState();
		const lines = engine.drainLog();
		if (lines.length > 0) transport.send({ type: "log", lines });
	};

	const stop = (): void => {
		timer?.();
		timer = null;
	};

	/**
	 * why: a throw may have left the engine half-advanced, so its state cannot
	 * be trusted. This is the only place an `error` is sent, so the host can
	 * take every one as the end of the session.
	 */
	const fail = (error: unknown): void => {
		stop();
		engine = null;
		transport.send({
			type: "error",
			message: error instanceof Error ? error.message : String(error),
		});
	};

	const frame = (): void => {
		if (!engine) return;
		try {
			const now = clock.now();
			const seconds = Math.min((now - last) / 1000, MAX_FRAME_S);
			last = now;
			engine.advance(seconds * engine.state.speed);
			if (now - lastView >= VIEW_MS) publish();
			publishSnapshot(false);
		} catch (error) {
			fail(error);
			return;
		}
		timer = clock.schedule(frame, FRAME_MS);
	};

	const load = (message: Extract<HostToEngine, { type: "load" }>): void => {
		const map = new RailMap();
		deserializeMap(message.map, map);
		lastSnapshotVersion = -1;
		engine = createEngine({
			map,
			timetable: message.timetable,
			snapshot: message.snapshot,
			seed: newSeed(),
		});
		transport.send({ type: "ready" });
		publish(publishView);
		stop();
		last = clock.now();
		timer = clock.schedule(frame, FRAME_MS);
	};

	const handle = (message: HostToEngine): void => {
		switch (message.type) {
			case "load":
				load(message);
				return;
			case "command": {
				const result = engine
					? engine.handle(message.cmd)
					: { ok: false as const, message: "Nothing is loaded." };
				transport.send({ type: "command_result", id: message.id, result });
				publish();
				publishSnapshot(true);
				return;
			}
			case "requestSnapshot":
				publishSnapshot(true);
				transport.send({
					type: "command_result",
					id: message.id,
					result: { ok: true },
				});
				return;
			case "requestLog": {
				if (!engine) {
					transport.send({
						type: "command_result",
						id: message.id,
						result: { ok: false, message: "Nothing is loaded." },
					});
					return;
				}
				const { lines, cut } = engine.fullLog();
				transport.send({ type: "full_log", id: message.id, lines, cut });
				return;
			}
			case "dispose":
				stop();
				engine = null;
				transport.close();
				return;
		}
	};

	transport.onError((message) => {
		fail(message);
	});
	transport.onMessage((raw) => {
		const parsed = parseHostMessage(raw);
		// why: a protocol mismatch can never be answered, so it ends the session like any other failure.
		if (!parsed.ok) {
			fail(parsed.error);
			return;
		}
		try {
			handle(parsed.message);
		} catch (error) {
			fail(error);
		}
	});
}
