// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";

const ART = new Map([["a.svg", "<svg></svg>"]]);

beforeEach(() => {
	vi.resetModules();
});

it("has no art until it loads, then tells everyone still waiting", async () => {
	let arrive = () => {};
	const file = new Promise<{ art: typeof ART }>((resolve) => {
		arrive = () => resolve({ art: ART });
	});
	vi.doMock("#/assets/art", () => file);
	const { trackArt } = await import("#/lib/trackArt");
	const waiting = vi.fn();
	const left = vi.fn();
	trackArt.subscribe(waiting);
	trackArt.subscribe(left)();
	expect(trackArt.current()).toBeNull();

	arrive();
	await vi.waitFor(() => expect(waiting).toHaveBeenCalledOnce());
	expect(trackArt.current()).toBe(ART);
	expect(left).not.toHaveBeenCalled();
});

it("stays without art when the file does not load", async () => {
	const load = vi.fn(() => Promise.reject(new Error("offline")));
	vi.doMock("#/assets/art", load);
	const { trackArt } = await import("#/lib/trackArt");
	await vi.waitFor(() => expect(load).toHaveBeenCalled());
	expect(trackArt.current()).toBeNull();
});
