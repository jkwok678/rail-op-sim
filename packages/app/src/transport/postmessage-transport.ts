import { z } from "zod";
import type { SimTransport } from "./types";

/** why: a page `Worker` and the worker global both speak `postMessage`, and neither type covers both. */
export interface MessagePort {
	postMessage(message: unknown): void;
	addEventListener(
		type: "message" | "error" | "messageerror",
		listener: (event: Event) => void,
	): void;
	removeEventListener(
		type: "message" | "error" | "messageerror",
		listener: (event: Event) => void,
	): void;
}

/** why: a failure event often carries no text of its own. */
function describeFailure(type: "error" | "messageerror", e: Event): string {
	const text =
		typeof ErrorEvent !== "undefined" && e instanceof ErrorEvent
			? e.message
			: "";
	if (text) return text;
	return type === "error"
		? "The simulation worker failed unexpectedly."
		: "The simulation sent a message that could not be read.";
}

export function postMessageTransport<In, Out>(
	port: MessagePort,
	close: () => void,
	incoming: z.ZodType<In>,
): SimTransport<In, Out> {
	const errorHandlers = new Set<(message: string) => void>();
	const report = (message: string): void => {
		for (const handler of [...errorHandlers]) handler(message);
	};
	return {
		send(message) {
			port.postMessage(message);
		},
		onMessage(handler) {
			const listener = (event: Event) => {
				if (!(event instanceof MessageEvent)) return;
				const parsed = incoming.safeParse(event.data);
				if (!parsed.success) {
					report(z.prettifyError(parsed.error));
					return;
				}
				handler(parsed.data);
			};
			port.addEventListener("message", listener);
			return () => port.removeEventListener("message", listener);
		},
		onError(handler) {
			errorHandlers.add(handler);
			const types = ["error", "messageerror"] as const;
			const listeners = types.map((type) => {
				const listener = (e: Event) => handler(describeFailure(type, e));
				port.addEventListener(type, listener);
				return { type, listener };
			});
			return () => {
				errorHandlers.delete(handler);
				for (const { type, listener } of listeners) {
					port.removeEventListener(type, listener);
				}
			};
		},
		close,
	};
}
