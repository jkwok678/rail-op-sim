// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WarningLines } from "#/components/sim/operate/WarningLines";
import { simView } from "#/lib/__tests__/test-helpers";
import { useOperateStore } from "#/store/operate-store";
import { quietSimCommand } from "#/store/sim-bridge";

vi.mock("#/store/sim-bridge", () => ({
	quietSimCommand: vi.fn(async () => ({ ok: true })),
	simCommand: vi.fn(async () => ({ ok: true })),
}));

const add = (...texts: string[]) =>
	useOperateStore.setState({
		warnings: texts.map((text, i) => ({ seq: i + 1, text })),
	});

beforeEach(() => {
	useOperateStore.getState().reset();
	vi.mocked(quietSimCommand).mockClear();
});
afterEach(cleanup);

describe("WarningLines", () => {
	it("keeps a polite region ready when there is nothing to show", () => {
		render(<WarningLines />);
		const region = screen.getByRole("log", { name: "Warnings" });
		expect(region.getAttribute("aria-live")).toBe("polite");
		expect(screen.queryAllByTestId("warning-line")).toHaveLength(0);
	});

	it("lists the newest first, in red and bold, and the rest in blue", () => {
		add("06:00:00: old", "06:00:10: mid", "06:00:20: new");
		render(<WarningLines />);
		const lines = screen.getAllByTestId("warning-line");
		expect(lines.map((l) => l.textContent)).toEqual([
			"06:00:20: new",
			"06:00:10: mid",
			"06:00:00: old",
		]);
		expect(lines[0]?.className).toContain("font-bold");
		expect(lines[0]?.className).toContain("text-red");
		expect(lines[1]?.className).toContain("text-blue");
		expect(lines[1]?.className).not.toContain("font-bold");
	});

	it("removes a line on right-click", () => {
		add("one", "two");
		render(<WarningLines />);
		const [newest] = screen.getAllByTestId("warning-line");
		if (!newest) throw new Error("no line");
		const notPrevented = fireEvent.contextMenu(newest);
		expect(notPrevented).toBe(false);
		expect(
			screen.getAllByTestId("warning-line").map((l) => l.textContent),
		).toEqual(["one"]);
	});

	it("removes a line with its button, for the keyboard and touch", () => {
		add("one", "two");
		render(<WarningLines />);
		fireEvent.click(
			screen.getByRole("button", { name: "Remove warning: one" }),
		);
		expect(
			screen.getAllByTestId("warning-line").map((l) => l.textContent),
		).toEqual(["two"]);
	});

	it("stops the running clock while the warning list is hovered and starts it after", () => {
		add("one");
		useOperateStore.setState({ view: simView({ run: "running" }) });
		render(<WarningLines />);
		const list = screen.getByRole("list");
		expect(list.className).toContain("pointer-events-auto");
		fireEvent.pointerEnter(list);
		expect(quietSimCommand).toHaveBeenLastCalledWith({ type: "pause" });
		useOperateStore.setState({ view: simView({ run: "paused" }) });
		fireEvent.pointerLeave(list);
		expect(quietSimCommand).toHaveBeenLastCalledWith({ type: "run" });
	});

	it("keeps the list non-interactive when empty", () => {
		render(<WarningLines />);
		expect(screen.getByRole("list").className).toContain("pointer-events-none");
	});

	it("keeps the clock paused when moving the pointer across warning lines", () => {
		add("one", "two");
		useOperateStore.setState({ view: simView({ run: "running" }) });
		render(<WarningLines />);
		const list = screen.getByRole("list");
		const [newest, older] = screen.getAllByTestId("warning-line");
		if (!newest || !older) throw new Error("missing warning lines");
		fireEvent.pointerEnter(list);
		useOperateStore.setState({ view: simView({ run: "paused" }) });
		// why: React derives pointerLeave/pointerEnter from pointerout/pointerover using relatedTarget.
		fireEvent.pointerLeave(newest, { relatedTarget: list });
		fireEvent.pointerEnter(older, { relatedTarget: list });
		fireEvent.pointerLeave(older, { relatedTarget: newest });
		fireEvent.pointerEnter(newest, { relatedTarget: older });
		expect(quietSimCommand).toHaveBeenCalledTimes(1);
		expect(quietSimCommand).toHaveBeenLastCalledWith({ type: "pause" });
	});

	it("ignores touch pointer entry on the warning list", () => {
		add("one");
		useOperateStore.setState({ view: simView({ run: "running" }) });
		render(<WarningLines />);
		fireEvent.pointerEnter(screen.getByRole("list"), { pointerType: "touch" });
		expect(quietSimCommand).not.toHaveBeenCalled();
	});

	it("starts the clock again when the pointer leaves before the pause shows", () => {
		add("one");
		useOperateStore.setState({ view: simView({ run: "running" }) });
		render(<WarningLines />);
		const list = screen.getByRole("list");
		fireEvent.pointerEnter(list);
		fireEvent.pointerLeave(list);
		expect(quietSimCommand).toHaveBeenNthCalledWith(1, { type: "pause" });
		expect(quietSimCommand).toHaveBeenNthCalledWith(2, { type: "run" });
	});

	it("re-pauses when re-entered before the view reflects the hover-triggered run", async () => {
		add("one");
		useOperateStore.setState({ view: simView({ run: "running" }) });
		render(<WarningLines />);
		const list = screen.getByRole("list");
		fireEvent.pointerEnter(list);
		useOperateStore.setState({ view: simView({ run: "paused" }) });
		fireEvent.pointerLeave(list);
		await Promise.resolve();
		fireEvent.pointerEnter(list);
		expect(quietSimCommand).toHaveBeenNthCalledWith(1, { type: "pause" });
		expect(quietSimCommand).toHaveBeenNthCalledWith(2, { type: "run" });
		expect(quietSimCommand).toHaveBeenNthCalledWith(3, { type: "pause" });
	});

	it("leaves a clock the player paused alone", () => {
		add("one");
		useOperateStore.setState({ view: simView({ run: "paused" }) });
		render(<WarningLines />);
		const list = screen.getByRole("list");
		fireEvent.pointerEnter(list);
		fireEvent.pointerLeave(list);
		expect(quietSimCommand).not.toHaveBeenCalled();
	});

	it("starts the clock again when the hovered line is removed", () => {
		add("one");
		useOperateStore.setState({ view: simView({ run: "running" }) });
		render(<WarningLines />);
		fireEvent.pointerEnter(screen.getByRole("list"));
		useOperateStore.setState({ view: simView({ run: "paused" }) });
		fireEvent.contextMenu(screen.getByTestId("warning-line"));
		expect(quietSimCommand).toHaveBeenLastCalledWith({ type: "run" });
	});
});
