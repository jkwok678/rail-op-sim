// @vitest-environment jsdom
import type { ActionDueView } from "@rail-op-sim/shared";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActionsDue } from "#/components/sim/operate/ActionsDue";
import { mountPlacementController } from "#/editor/__tests__/mountController";
import { placement } from "#/editor/placement";
import { simView, trainView } from "#/lib/__tests__/test-helpers";
import { gridToWorld } from "#/lib/grid";
import { useOperateStore } from "#/store/operate-store";

vi.mock("#/store/sim-bridge", () => ({ simCommand: vi.fn() }));

const ACTIONS: ActionDueView[] = [
	{ headcode: "1A01", due: "now", where: { trainId: 7 } },
	{ headcode: "2B02", due: 0, where: { trainId: 8 } },
	{ headcode: "3C03", due: 12, where: { gx: 4, gy: -2 } },
];

const seg = (gx: number) => ({ gx, gy: 1, entry: 3, exit: 5, from: 0, to: 1 });

function show(actionsDue: ActionDueView[]) {
	const { controller } = mountPlacementController();
	placement.current = controller;
	const centreOn = vi.spyOn(controller.viewport, "centreOn");
	useOperateStore.setState({
		status: "ready",
		view: simView({
			actionsDue,
			trains: [trainView({ id: 7, segs: [seg(9), seg(10)] })],
		}),
	});
	render(<ActionsDue />);
	return centreOn;
}

beforeEach(() => useOperateStore.getState().reset());
afterEach(() => {
	cleanup();
	placement.current = null;
});

describe("ActionsDue", () => {
	it("lists each train and how long it has, in the order sent", () => {
		show(ACTIONS);
		const list = screen.getByRole("region", { name: "Actions due" });
		expect(
			within(list)
				.getAllByRole("button")
				.map((row) => row.textContent),
		).toEqual(["1A01 Now", "2B02 <1 min", "3C03 12 min"]);
	});

	it("marks a randomly delayed train as RailOS does", () => {
		show([{ headcode: "1A01", due: 4, where: { trainId: 7 }, delayed: true }]);
		expect(screen.getByRole("button", { name: "1A01+ 4 min" })).toBeTruthy();
	});

	it("centres the map on the front of a train", () => {
		const centreOn = show(ACTIONS);
		fireEvent.click(screen.getByRole("button", { name: "1A01 Now" }));
		const { x, y } = gridToWorld(10, 1);
		expect(centreOn.mock.calls).toEqual([[x, y]]);
	});

	it("centres the map on the exit a train will enter by", () => {
		const centreOn = show(ACTIONS);
		fireEvent.click(screen.getByRole("button", { name: "3C03 12 min" }));
		const { x, y } = gridToWorld(4, -2);
		expect(centreOn.mock.calls).toEqual([[x, y]]);
	});

	it("leaves the map alone when the train has gone", () => {
		const centreOn = show(ACTIONS);
		fireEvent.click(screen.getByRole("button", { name: "2B02 <1 min" }));
		expect(centreOn).not.toHaveBeenCalled();
	});

	it("says when nothing is due", () => {
		show([]);
		expect(screen.getByText("Nothing due.")).toBeTruthy();
	});

	it("hides and shows the list", () => {
		show(ACTIONS);
		fireEvent.click(screen.getByRole("button", { name: "Hide actions due" }));
		expect(screen.queryByRole("region")).toBeNull();
		const toggle = screen.getByRole("button", { name: "Show actions due" });
		expect(toggle.getAttribute("aria-expanded")).toBe("false");
		fireEvent.click(toggle);
		expect(screen.getByRole("region", { name: "Actions due" })).toBeTruthy();
	});
});
