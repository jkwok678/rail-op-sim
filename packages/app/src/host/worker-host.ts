/// <reference lib="webworker" />
/**
 * The Web Worker entry point: one engine, spoken to over `postMessage`.
 */

import { z } from "zod";
import { after } from "#/lib/timers";
import { postMessageTransport } from "#/transport/postmessage-transport";
import type { EngineToHost } from "#/transport/types";
import { startEngineHost } from "./engine-host";

declare const self: DedicatedWorkerGlobalScope;

startEngineHost(
	postMessageTransport<unknown, EngineToHost>(
		self,
		() => self.close(),
		// why: startEngineHost parses every message itself, so parsing here too would validate each load twice.
		z.unknown(),
	),
	{
		now: () => performance.now(),
		schedule: (fn, ms) => after(ms, fn),
	},
);
