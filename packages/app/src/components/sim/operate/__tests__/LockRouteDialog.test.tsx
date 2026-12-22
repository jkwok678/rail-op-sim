// @vitest-environment jsdom
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LockRouteDialog } from "#/components/sim/operate/LockRouteDialog";
import { useOperateStore } from "#/store/operate-store";

const sent = vi.hoisted((): unknown[] => []);
vi.mock("#/store/sim-bridge", () => ({
	simCommand: async (cmd: unknown) => {
		sent.push(cmd);
		return { ok: true };
	},
}));

const at = { gx: 4, gy: 1 };

beforeEach(() => {
	sent.length = 0;
	useOperateStore.getState().reset();
});
afterEach(cleanup);

describe("LockRouteDialog", () => {
	it("shows nothing until a cancel has been refused for a close train", () => {
		render(<LockRouteDialog />);
		expect(screen.queryByRole("dialog")).toBeNull();
	});

	it("says what locking does, with keeping the route as the focused default", () => {
		useOperateStore.getState().openLockPrompt(at);
		render(<LockRouteDialog />);
		const text = screen.getByRole("dialog").textContent ?? "";
		expect(text).toContain("signals go to danger at once");
		expect(text).toContain("could pass one");
		expect(text).toContain("two minutes");
		expect(document.activeElement).toBe(
			screen.getByRole("button", { name: "Keep route" }),
		);
	});

	it("sends the cancel again with a lock when confirmed", () => {
		useOperateStore.getState().openLockPrompt(at);
		render(<LockRouteDialog />);
		fireEvent.click(screen.getByRole("button", { name: "Lock route" }));
		expect(sent).toEqual([{ type: "cancelRoute", at, lock: true }]);
		expect(useOperateStore.getState().lockPrompt).toBeNull();
	});

	it("sends nothing when the route is kept", () => {
		useOperateStore.getState().openLockPrompt(at);
		render(<LockRouteDialog />);
		fireEvent.click(screen.getByRole("button", { name: "Keep route" }));
		expect(useOperateStore.getState().lockPrompt).toBeNull();
		expect(sent).toEqual([]);
	});

	it("sends nothing on Escape", () => {
		useOperateStore.getState().openLockPrompt(at);
		render(<LockRouteDialog />);
		fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
		expect(useOperateStore.getState().lockPrompt).toBeNull();
		expect(sent).toEqual([]);
	});

	it("goes when the session is reset under it", () => {
		useOperateStore.getState().openLockPrompt(at);
		render(<LockRouteDialog />);
		expect(screen.getByRole("dialog")).toBeTruthy();
		act(() => useOperateStore.getState().reset());
		expect(screen.queryByRole("dialog")).toBeNull();
	});
});
