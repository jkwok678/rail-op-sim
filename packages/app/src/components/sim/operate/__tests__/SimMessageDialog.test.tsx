// @vitest-environment jsdom
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SimMessageDialog } from "#/components/sim/operate/SimMessageDialog";
import { simView, trainView } from "#/lib/__tests__/test-helpers";
import { useOperateStore } from "#/store/operate-store";

const sent = vi.hoisted((): unknown[] => []);
vi.mock("#/store/sim-bridge", () => ({
	quietSimCommand: async (cmd: unknown) => {
		sent.push(cmd);
		return { ok: true };
	},
}));

const say = (id: number, text: string) =>
	useOperateStore.getState().setView(simView({ message: { id, text } }));

beforeEach(() => {
	sent.length = 0;
	useOperateStore.getState().reset();
});
afterEach(cleanup);

describe("SimMessageDialog", () => {
	it("shows nothing without a message", () => {
		useOperateStore.getState().setView(simView());
		render(<SimMessageDialog />);
		expect(screen.queryByRole("dialog")).toBeNull();
	});

	it("closes the message it shows, by OK or by Escape", () => {
		say(4, "Points failed at Ashfield");
		render(<SimMessageDialog />);
		expect(screen.getByText("Points failed at Ashfield")).toBeTruthy();
		const button = screen.getByRole("button", { name: "OK" });
		expect(document.activeElement).toBe(button);
		fireEvent.click(button);
		fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
		expect(sent).toEqual([
			{ type: "acknowledge", id: 4 },
			{ type: "acknowledge", id: 4 },
		]);
	});

	it("says the clock has stopped only once it has started", () => {
		const { setView } = useOperateStore.getState();
		const message = { id: 4, text: "Points failed at Ashfield" };
		setView(simView({ run: "prestart", message }));
		render(<SimMessageDialog />);
		expect(screen.getByRole("dialog", { name: "Message" })).toBeTruthy();
		act(() => setView(simView({ run: "running", message })));
		expect(
			screen.getByRole("dialog", { name: "The clock has stopped" }),
		).toBeTruthy();
	});

	it("shows the next message once the first has gone", () => {
		say(4, "First");
		render(<SimMessageDialog />);
		act(() => say(5, "Second"));
		expect(screen.queryByText("First")).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "OK" }));
		expect(sent).toEqual([{ type: "acknowledge", id: 5 }]);
	});

	it("takes the train menu away", () => {
		const { setView, openTrainMenu } = useOperateStore.getState();
		const trains = [trainView({ id: 1 })];
		setView(simView({ trains }));
		openTrainMenu(1, 0, 0);
		setView(simView({ trains }));
		expect(useOperateStore.getState().trainMenu).not.toBeNull();
		setView(simView({ trains, message: { id: 1, text: "Stop" } }));
		expect(useOperateStore.getState().trainMenu).toBeNull();
	});
});
