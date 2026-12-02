/// <reference lib="webworker" />
/**
 * The Web Worker entry point: one engine, spoken to over `postMessage`.
 */

import { after } from "#/lib/timers";
import { postMessageTransport } from "#/transport/postmessage-transport";
import { hostToEngineSchema } from "#/transport/schemas";
import type { EngineToHost, HostToEngine } from "#/transport/types";
import { startEngineHost } from "./engine-host";

declare const self: DedicatedWorkerGlobalScope;

startEngineHost(
	postMessageTransport<HostToEngine, EngineToHost>(
		self,
		() => self.close(),
		hostToEngineSchema,
	),
	{
		now: () => performance.now(),
		schedule: (fn, ms) => after(ms, fn),
	},
);
