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
	quietSimCommand: async (cmd: unknown) => {
		sent.push(cmd);
		return { ok: true };
	},
}));

const at = { gx: 4, gy: 1 };

const ask = (clockWasRunning = false) =>
	useOperateStore.getState().openLockPrompt({ at, clockWasRunning });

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
		ask();
		render(<LockRouteDialog />);
		const text = screen.getByRole("dialog").textContent ?? "";
		expect(text).toContain("signals go to danger at once");
		expect(text).toContain("could pass one");
		expect(text).toContain("two minutes");
		expect(text).toContain("clock has stopped");
		expect(text).toContain("SPAD risk");
		expect(document.activeElement).toBe(
			screen.getByRole("button", { name: "Keep route" }),
		);
	});

	it("sends the cancel again with a lock when confirmed", () => {
		ask();
		render(<LockRouteDialog />);
		fireEvent.click(screen.getByRole("button", { name: "Lock route" }));
		expect(sent).toEqual([{ type: "cancelRoute", at, lock: true }]);
		expect(useOperateStore.getState().lockPrompt).toBeNull();
	});

	it("sends nothing when the route is kept", () => {
		ask();
		render(<LockRouteDialog />);
		fireEvent.click(screen.getByRole("button", { name: "Keep route" }));
		expect(useOperateStore.getState().lockPrompt).toBeNull();
		expect(sent).toEqual([]);
	});

	it.each(["Keep route", "Close"])("runs the clock on after %s", (name) => {
		ask(true);
		render(<LockRouteDialog />);
		fireEvent.click(screen.getByRole("button", { name }));
		expect(useOperateStore.getState().lockPrompt).toBeNull();
		expect(sent).toEqual([{ type: "run" }]);
	});

	it("sends nothing on Escape", () => {
		ask();
		render(<LockRouteDialog />);
		fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
		expect(useOperateStore.getState().lockPrompt).toBeNull();
		expect(sent).toEqual([]);
	});

	it("goes when the session is reset under it", () => {
		ask();
		render(<LockRouteDialog />);
		expect(screen.getByRole("dialog")).toBeTruthy();
		act(() => useOperateStore.getState().reset());
		expect(screen.queryByRole("dialog")).toBeNull();
	});
});
