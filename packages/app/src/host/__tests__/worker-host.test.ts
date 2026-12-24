// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

const startEngineHost = vi.hoisted(() =>
	vi.fn(
		(
			_transport: unknown,
			clock: {
				now: () => number;
				schedule: (fn: () => void, ms: number) => () => void;
			},
			newSeed: () => number,
		) => {
			void clock;
			void newSeed;
		},
	),
);
const postMessageTransport = vi.hoisted(() =>
	vi.fn((_port: unknown, close: () => void) => {
		void close;
		return {};
	}),
);

vi.mock("../engine-host", () => ({ startEngineHost }));
vi.mock("../../transport/postmessage-transport", () => ({
	postMessageTransport,
}));

describe("worker-host", () => {
	it("starts the engine on the worker global", async () => {
		await import("../worker-host");
		expect(postMessageTransport).toHaveBeenCalledWith(
			self,
			expect.any(Function),
			expect.anything(),
		);
		const opened = postMessageTransport.mock.calls.at(0);
		if (!opened) throw new Error("missing port");
		opened[1]();

		expect(startEngineHost).toHaveBeenCalledTimes(1);
		const started = startEngineHost.mock.calls.at(0);
		if (!started) throw new Error("worker host did not start");
		const clock = started[1];
		expect(clock.now()).toEqual(expect.any(Number));
		clock.schedule(() => {}, 1)();
		expect(started[2]()).toEqual(expect.any(Number));
	});
});
