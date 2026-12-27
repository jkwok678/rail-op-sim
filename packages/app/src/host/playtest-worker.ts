/// <reference lib="webworker" />

import { z } from "zod";
import { after } from "#/lib/timers";
import { postMessageTransport } from "#/transport/postmessage-transport";
import { type PlaytestToHost, startPlaytestHost } from "./playtest-host";

declare const self: DedicatedWorkerGlobalScope;

const transport = postMessageTransport<unknown, PlaytestToHost>(
	self,
	() => self.close(),
	// why: startPlaytestHost parses every message itself, so parsing here too would validate each run twice.
	z.unknown(),
);

startPlaytestHost(transport, {
	now: () => performance.now(),
	schedule: (fn, ms) => after(ms, fn),
});
