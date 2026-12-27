// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

const startPlaytestHost = vi.hoisted(() =>
	vi.fn(
		(
			_transport: unknown,
			clock: {
				now: () => number;
				schedule: (fn: () => void, ms: number) => () => void;
			},
		) => {
			void clock;
		},
	),
);
const postMessageTransport = vi.hoisted(() =>
	vi.fn((_port: unknown, close: () => void) => {
		void close;
		return {};
	}),
);

vi.mock("../playtest-host", () => ({ startPlaytestHost }));
vi.mock("../../transport/postmessage-transport", () => ({
	postMessageTransport,
}));

describe("playtest-worker", () => {
	it("starts the playtest host on the worker global", async () => {
		await import("../playtest-worker");
		expect(postMessageTransport).toHaveBeenCalledWith(
			self,
			expect.any(Function),
			expect.anything(),
		);
		const opened = postMessageTransport.mock.calls.at(0);
		if (!opened) throw new Error("missing port");
		opened[1]();

		expect(startPlaytestHost).toHaveBeenCalledTimes(1);
		const started = startPlaytestHost.mock.calls.at(0);
		if (!started) throw new Error("playtest worker did not start");
		const clock = started[1];
		expect(clock.now()).toEqual(expect.any(Number));
		clock.schedule(() => {}, 1)();
	});
});
