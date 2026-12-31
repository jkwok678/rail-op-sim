import { expect, it, vi } from "vitest";
import { createArtStore } from "#/lib/trackArt";

const ART = new Map([["a.svg", "<svg></svg>"]]);

it("has no art until it loads, then tells everyone waiting", async () => {
	const store = createArtStore(async () => ART);
	const first = vi.fn();
	const second = vi.fn();
	const left = vi.fn();
	store.subscribe(first);
	store.subscribe(second);
	store.subscribe(left)();
	expect(store.current()).toBeNull();
	await vi.waitFor(() => expect(store.current()).toBe(ART));
	expect(first).toHaveBeenCalledOnce();
	expect(second).toHaveBeenCalledOnce();
	expect(left).not.toHaveBeenCalled();
});

it("loads once, however many are waiting", async () => {
	const load = vi.fn(async () => ART);
	const store = createArtStore(load);
	store.subscribe(() => {});
	store.subscribe(() => {});
	await vi.waitFor(() => expect(store.current()).toBe(ART));
	store.subscribe(() => {});
	expect(load).toHaveBeenCalledOnce();
});

it("tries again for the next one shown after a failed load", async () => {
	const load = vi
		.fn(async () => ART)
		.mockRejectedValueOnce(new Error("offline"));
	const store = createArtStore(load);
	store.subscribe(() => {});
	await vi.waitFor(() => {
		store.subscribe(() => {});
		expect(load).toHaveBeenCalledTimes(2);
	});
	await vi.waitFor(() => expect(store.current()).toBe(ART));
});
