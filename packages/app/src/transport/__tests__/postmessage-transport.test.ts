// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
	type MessagePort,
	postMessageTransport,
} from "../postmessage-transport";
import { hostToEngineSchema } from "../schemas";

class FakePort implements MessagePort {
	readonly postMessage = vi.fn<(message: unknown) => void>();
	private readonly listeners = new Map<string, Set<(event: Event) => void>>();

	addEventListener(
		type: "message" | "error" | "messageerror",
		listener: (event: Event) => void,
	): void {
		const set = this.listeners.get(type) ?? new Set<(event: Event) => void>();
		set.add(listener);
		this.listeners.set(type, set);
	}

	removeEventListener(
		type: "message" | "error" | "messageerror",
		listener: (event: Event) => void,
	): void {
		this.listeners.get(type)?.delete(listener);
	}

	fire(type: string, event: Event): void {
		for (const listener of [...(this.listeners.get(type) ?? [])]) {
			listener(event);
		}
	}

	count(type: string): number {
		return this.listeners.get(type)?.size ?? 0;
	}
}

function fakePort() {
	const port = new FakePort();
	return { port, fire: port.fire.bind(port), count: port.count.bind(port) };
}

describe("postMessageTransport onError", () => {
	it("reports a worker's uncaught error with its message", () => {
		const { port, fire } = fakePort();
		const handler = vi.fn();
		postMessageTransport(port, () => {}, z.unknown()).onError(handler);
		fire(
			"error",
			new ErrorEvent("error", {
				message: "Uncaught TypeError: x is not a function",
			}),
		);
		expect(handler).toHaveBeenCalledWith(
			"Uncaught TypeError: x is not a function",
		);
	});

	it("falls back to a sentence when the event has no message", () => {
		const { port, fire } = fakePort();
		const handler = vi.fn();
		postMessageTransport(port, () => {}, z.unknown()).onError(handler);
		fire("error", new ErrorEvent("error", { message: "" }));
		fire("messageerror", new Event("messageerror"));
		expect(handler).toHaveBeenNthCalledWith(
			1,
			"The simulation worker failed unexpectedly.",
		);
		expect(handler).toHaveBeenNthCalledWith(
			2,
			"The simulation sent a message that could not be read.",
		);
	});

	it("stops listening when unsubscribed", () => {
		const { port, fire, count } = fakePort();
		const handler = vi.fn();
		const stop = postMessageTransport(port, () => {}, z.unknown()).onError(
			handler,
		);
		expect(count("error")).toBe(1);
		expect(count("messageerror")).toBe(1);
		stop();
		expect(count("error")).toBe(0);
		expect(count("messageerror")).toBe(0);
		fire("error", new ErrorEvent("error", { message: "late" }));
		expect(handler).not.toHaveBeenCalled();
	});
});

describe("postMessageTransport messages", () => {
	it("delivers a message that matches the schema", () => {
		const { port, fire } = fakePort();
		const onMessage = vi.fn();
		const onError = vi.fn();
		const transport = postMessageTransport(port, () => {}, hostToEngineSchema);
		transport.onError(onError);
		transport.onMessage(onMessage);
		fire("message", new MessageEvent("message", { data: { type: "dispose" } }));
		expect(onMessage).toHaveBeenCalledWith({ type: "dispose" });
		expect(onError).not.toHaveBeenCalled();
	});

	it("reports a message that does not match and does not deliver it", () => {
		const { port, fire } = fakePort();
		const onMessage = vi.fn();
		const onError = vi.fn();
		const transport = postMessageTransport(port, () => {}, hostToEngineSchema);
		transport.onError(onError);
		transport.onMessage(onMessage);
		fire(
			"message",
			new MessageEvent("message", { data: { type: "nonsense" } }),
		);
		expect(onMessage).not.toHaveBeenCalled();
		expect(onError).toHaveBeenCalledTimes(1);
		expect(onError).toHaveBeenCalledWith(expect.any(String));
	});

	it("stops reporting invalid messages after onError is unsubscribed", () => {
		const { port, fire } = fakePort();
		const onError = vi.fn();
		const transport = postMessageTransport(port, () => {}, hostToEngineSchema);
		const stop = transport.onError(onError);
		transport.onMessage(() => {});
		stop();
		fire(
			"message",
			new MessageEvent("message", { data: { type: "nonsense" } }),
		);
		expect(onError).not.toHaveBeenCalled();
	});
});
