import {
	type CommandResult,
	type EngineSnapshot,
	type FullLog,
	type SerializedMap,
	type SimCommand,
	type Timetable,
	withoutPictures,
} from "@rail-op-sim/shared";
import { debugLog } from "#/lib/debugLogger";
import { beepForWarnings } from "#/lib/warningSound";
import { useOperateStore } from "#/store/operate-store";
import { postMessageTransport } from "#/transport/postmessage-transport";
import { engineToHostSchema } from "#/transport/schemas";
import type {
	EngineToHost,
	HostToEngine,
	HostTransport,
} from "#/transport/types";

/** why: one session at a time. Operate mode opens it on entry and closes it on exit. */

export interface SimBridge {
	command(cmd: SimCommand): Promise<CommandResult>;
	/** why: resolves once the store holds the session as it is now. */
	requestSnapshot(): Promise<CommandResult>;
	/** why: null when the engine cannot answer, as the session has failed or ended. */
	requestLog(): Promise<FullLog | null>;
	dispose(): void;
}

export function startSimBridge(
	transport: HostTransport,
	map: SerializedMap,
	timetable: Timetable,
	snapshot?: EngineSnapshot,
): SimBridge {
	const store = useOperateStore.getState;
	const waiting = new Map<number, (result: CommandResult) => void>();
	const waitingLog = new Map<number, (log: FullLog | null) => void>();
	let nextId = 1;
	/** why: once set, nothing more will be answered, so later commands are refused outright. */
	let failure: string | null = null;
	/** why: how many of the first log lines are the saved ones of a resumed session. */
	let replaying = snapshot?.log.length ?? 0;

	/** why: settle every waiting command, so no caller hangs on an answer that cannot come. */
	const fail = (message: string): void => {
		store().setStatus("error", message);
		for (const resolve of waiting.values()) resolve({ ok: false, message });
		waiting.clear();
		for (const resolve of waitingLog.values()) resolve(null);
		waitingLog.clear();
	};

	const request = (
		message: (id: number) => HostToEngine,
	): Promise<CommandResult> => {
		if (failure !== null) {
			return Promise.resolve({ ok: false, message: failure });
		}
		const id = nextId++;
		return new Promise((resolve) => {
			waiting.set(id, resolve);
			transport.send(message(id));
		});
	};

	const stopListening = transport.onMessage((message: EngineToHost) => {
		switch (message.type) {
			case "ready":
				store().setStatus("ready");
				return;
			case "state_update":
				store().setView(message.view);
				return;
			case "state_changes":
				store().applyChanges(message.changes);
				return;
			case "log": {
				// why: a resumed engine sends the saved log again ahead of anything new, and none of it is news.
				const old = Math.min(replaying, message.lines.length);
				replaying -= old;
				if (old > 0) store().appendLog(message.lines.slice(0, old), true);
				const fresh = message.lines.slice(old);
				if (fresh.length === 0) return;
				store().appendLog(fresh);
				if (fresh.some((line) => line.screen !== undefined)) {
					beepForWarnings();
				}
				return;
			}
			case "timetables":
				store().mergeTimetables(message.rows);
				return;
			case "command_result":
				waiting.get(message.id)?.(message.result);
				waiting.delete(message.id);
				// why: a log request the engine could not answer is refused as a command is.
				waitingLog.get(message.id)?.(null);
				waitingLog.delete(message.id);
				return;
			case "full_log":
				waitingLog.get(message.id)?.({
					lines: message.lines,
					cut: message.cut,
				});
				waitingLog.delete(message.id);
				return;
			case "snapshot":
				store().setSnapshot(message.snapshot);
				return;
			case "error":
				debugLog("sim", `engine error: ${message.message}`);
				fail(message.message);
				return;
		}
	});
	const stopListeningForErrors = transport.onError((message) => {
		debugLog("sim", `transport error: ${message}`);
		failure = message;
		fail(message);
	});

	store().reset();
	store().setStatus("loading");
	// why: until the engine sends its own, the session being resumed is the one to keep saving.
	if (snapshot) store().setSnapshot(snapshot);
	transport.send({
		type: "load",
		map: withoutPictures(map),
		timetable,
		snapshot,
	});

	return {
		command: (cmd) => request((id) => ({ type: "command", id, cmd })),
		requestSnapshot: () => request((id) => ({ type: "requestSnapshot", id })),
		requestLog() {
			if (failure !== null) return Promise.resolve(null);
			const id = nextId++;
			return new Promise((resolve) => {
				waitingLog.set(id, resolve);
				transport.send({ type: "requestLog", id });
			});
		},
		dispose() {
			stopListening();
			stopListeningForErrors();
			for (const resolve of waiting.values()) {
				resolve({ ok: false, message: "The session has ended." });
			}
			waiting.clear();
			for (const resolve of waitingLog.values()) resolve(null);
			waitingLog.clear();
			transport.send({ type: "dispose" });
			transport.close();
			store().reset();
		},
	};
}

function workerTransport(): HostTransport {
	const worker = new Worker(
		new URL("../host/worker-host.ts", import.meta.url),
		{
			type: "module",
		},
	);
	return postMessageTransport<EngineToHost, HostToEngine>(
		worker,
		() => worker.terminate(),
		engineToHostSchema,
	);
}

/**
 * why: no Worker support or a blocked script. Failing on the first send puts
 * the session in the error state through the same path as any other dead
 * connection, instead of throwing out of the effect that opens it.
 */
function unavailableTransport(message: string): HostTransport {
	const failed = new Set<(message: string) => void>();
	return {
		send() {
			for (const handler of [...failed]) handler(message);
		},
		onMessage: () => () => {},
		onError(handler) {
			failed.add(handler);
			return () => failed.delete(handler);
		},
		close() {},
	};
}

function connect(): HostTransport {
	try {
		return workerTransport();
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);
		return unavailableTransport(
			`The simulation worker could not start: ${reason}`,
		);
	}
}

let active: SimBridge | null = null;
/** why: kept so restart can open the same railway and timetable on a fresh worker. */
let last: { map: SerializedMap; timetable: Timetable } | null = null;
/** why: the next session opened resumes from this instead of prestart. Used once. */
let pendingResume: EngineSnapshot | null = null;

/** why: operate mode opens its session from an effect, so resume is handed over here rather than through it. */
export function resumeNextSession(snapshot: EngineSnapshot | null): void {
	pendingResume = snapshot;
}

/** why: restart opens `last` again, which has no snapshot, so a restart always starts the timetable over. */
export function openSimSession(
	map: SerializedMap,
	timetable: Timetable,
	transport?: HostTransport,
): SimBridge {
	active?.dispose();
	last = { map, timetable };
	const snapshot = pendingResume ?? undefined;
	pendingResume = null;
	active = startSimBridge(transport ?? connect(), map, timetable, snapshot);
	return active;
}

export function restartSimSession(): void {
	if (last) openSimSession(last.map, last.timetable);
}

export function closeSimSession(): void {
	active?.dispose();
	active = null;
	last = null;
}

/** why: a session that cannot answer is left to whoever reads the store, which already says it failed. */
export async function refreshSnapshot(): Promise<void> {
	await active?.requestSnapshot();
}

/** why: the page's own log is cut to its latest lines, so the file asks the engine for the whole of it. */
export async function fetchFullLog(): Promise<FullLog | null> {
	return (await active?.requestLog()) ?? null;
}

/** why: leaves the panel's notice alone, for a command the signaller did not give themselves. */
export async function quietSimCommand(cmd: SimCommand): Promise<CommandResult> {
	return active?.command(cmd) ?? { ok: false, message: "No session is open." };
}

/** why: the reply becomes the panel's notice. A silent success clears the previous one, as does a refusal that has its own message box. */
export async function simCommand(cmd: SimCommand): Promise<CommandResult> {
	if (!active) return { ok: false, message: "No session is open." };
	const result = await quietSimCommand(cmd);
	const alreadySaid = !result.ok && result.announced;
	useOperateStore
		.getState()
		.setNotice(alreadySaid ? null : (result.message ?? null));
	return result;
}
