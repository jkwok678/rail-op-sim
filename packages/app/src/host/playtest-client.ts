import {
	type PlaytestProgress,
	type PlaytestReport,
	type SerializedMap,
	type Timetable,
	withoutPictures,
} from "@rail-op-sim/shared";
import { postMessageTransport } from "#/transport/postmessage-transport";
import type { SimTransport } from "#/transport/types";
import {
	type HostToPlaytest,
	type PlaytestRunOptions,
	type PlaytestToHost,
	playtestToHostSchema,
} from "./playtest-host";

export type PlaytestClientTransport = SimTransport<
	PlaytestToHost,
	HostToPlaytest
>;

export interface PlaytestClientOptions extends PlaytestRunOptions {
	onProgress?: ((progress: PlaytestProgress) => void) | undefined;
	signal?: AbortSignal | undefined;
}

export interface PlaytestHandle {
	promise: Promise<PlaytestReport>;
	cancel: () => void;
}

export interface PlaytestClient {
	run: (
		map: SerializedMap,
		timetable: Timetable,
		options?: PlaytestClientOptions,
	) => PlaytestHandle;
	dispose: () => void;
}

interface PendingRun {
	resolve: (report: PlaytestReport) => void;
	reject: (error: Error) => void;
	onProgress: ((progress: PlaytestProgress) => void) | undefined;
	cleanup: () => void;
}

function defaultConnect(): PlaytestClientTransport {
	const worker = new Worker(new URL("./playtest-worker.ts", import.meta.url), {
		type: "module",
	});
	return postMessageTransport<PlaytestToHost, HostToPlaytest>(
		worker,
		() => worker.terminate(),
		playtestToHostSchema,
	);
}

function toWireOptions(
	options: PlaytestClientOptions,
): PlaytestRunOptions | undefined {
	const wire: PlaytestRunOptions = {};
	if (options.startTime !== undefined) wire.startTime = options.startTime;
	if (options.durationMinutes !== undefined) {
		wire.durationMinutes = options.durationMinutes;
	}
	if (options.maxWallMs !== undefined) wire.maxWallMs = options.maxWallMs;
	if (options.seed !== undefined) wire.seed = options.seed;
	if (options.disruptions !== undefined) wire.disruptions = options.disruptions;
	return Object.keys(wire).length > 0 ? wire : undefined;
}

function toError(error: unknown): Error {
	return error instanceof Error ? error : new Error(String(error));
}

export function createPlaytestClient(
	connect: () => PlaytestClientTransport = defaultConnect,
): PlaytestClient {
	let transport: PlaytestClientTransport | null = null;
	let stopMessages: (() => void) | null = null;
	let stopErrors: (() => void) | null = null;
	let nextId = 1;
	const pending = new Map<number, PendingRun>();

	const resetTransport = (): void => {
		stopMessages?.();
		stopErrors?.();
		transport?.close();
		transport = null;
		stopMessages = null;
		stopErrors = null;
	};

	const failAll = (message: string): void => {
		const waiting = [...pending.values()];
		pending.clear();
		for (const entry of waiting) {
			entry.cleanup();
			entry.reject(new Error(message));
		}
	};

	const ensureTransport = (): PlaytestClientTransport => {
		if (transport) return transport;
		const next = connect();
		stopMessages = next.onMessage((message) => {
			switch (message.type) {
				case "progress":
					pending.get(message.id)?.onProgress?.(message.progress);
					return;
				case "done": {
					const entry = pending.get(message.id);
					if (!entry) return;
					pending.delete(message.id);
					entry.cleanup();
					entry.resolve(message.report);
					return;
				}
				case "error": {
					if (message.id === undefined) {
						failAll(message.message);
						return;
					}
					const entry = pending.get(message.id);
					if (!entry) return;
					pending.delete(message.id);
					entry.cleanup();
					entry.reject(new Error(message.message));
					return;
				}
			}
		});
		stopErrors = next.onError((message) => {
			// why: resetting lets the next run spawn a fresh worker after a crash or load error.
			resetTransport();
			failAll(message);
		});
		transport = next;
		return next;
	};

	const run = (
		map: SerializedMap,
		timetable: Timetable,
		options: PlaytestClientOptions = {},
	): PlaytestHandle => {
		if (options.signal?.aborted) {
			return {
				promise: Promise.reject(new Error("Playtest cancelled.")),
				cancel: () => {},
			};
		}

		const id = nextId++;
		const cancel = (): void => {
			if (!pending.has(id) || !transport) return;
			transport.send({ type: "cancel", id });
		};

		const promise = new Promise<PlaytestReport>((resolve, reject) => {
			const signal = options.signal;
			const onAbort = (): void => cancel();
			const cleanup = (): void => {
				signal?.removeEventListener("abort", onAbort);
			};
			pending.set(id, {
				resolve,
				reject,
				onProgress: options.onProgress,
				cleanup,
			});
			signal?.addEventListener("abort", onAbort, { once: true });

			try {
				const active = ensureTransport();
				const wireOptions = toWireOptions(options);
				const message: HostToPlaytest = wireOptions
					? {
							type: "run",
							id,
							map: withoutPictures(map),
							timetable,
							options: wireOptions,
						}
					: {
							type: "run",
							id,
							map: withoutPictures(map),
							timetable,
						};
				active.send(message);
			} catch (error) {
				pending.delete(id);
				cleanup();
				resetTransport();
				reject(toError(error));
			}
		});

		return { promise, cancel };
	};

	const dispose = (): void => {
		if (transport) {
			try {
				transport.send({ type: "dispose" });
			} finally {
				resetTransport();
			}
		}
		failAll("Playtest worker disposed.");
	};

	return { run, dispose };
}

/** why: shared lazy singleton; creating it spawns no worker until the first run. */
export const playtestClient = createPlaytestClient();
