// @vitest-environment jsdom
import type { SimView, UpcomingTrainView } from "@rail-op-sim/shared";
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIn } from "#/components/sim/operate/NextIn";
import { mountPlacementController } from "#/editor/__tests__/mountController";
import { placement } from "#/editor/placement";
import { defined, simView } from "#/lib/__tests__/test-helpers";
import { gridToWorld } from "#/lib/grid";
import { useOperateStore } from "#/store/operate-store";

vi.mock("#/store/sim-bridge", () => ({ simCommand: vi.fn() }));

const upcoming = (
	over: Partial<UpcomingTrainView> = {},
): UpcomingTrainView => ({
	ref: "1A01",
	repeat: 0,
	headcode: "1A01",
	description: "",
	due: 6 * 3600,
	gx: 4,
	gy: -2,
	from: "Ashfield",
	rows: [{ time: "06:00", label: "start" }],
	...over,
});

const TRAINS = [
	upcoming(),
	upcoming({
		ref: "2B02",
		headcode: "2B02",
		due: 6 * 3600 + 600,
		from: "(0, 0)",
		rows: [{ time: "06:10", label: "arr Barton" }],
	}),
];

function show(over: Partial<SimView> = {}) {
	useOperateStore.setState({
		status: "ready",
		view: simView({ upcoming: TRAINS, ...over }),
	});
	render(<NextIn />);
}

const rows = () =>
	within(screen.getByRole("region", { name: "Next in" })).getAllByRole(
		"button",
	);
const row = (index: number) => defined(rows()[index], `row ${index}`);

beforeEach(() => useOperateStore.getState().reset());
afterEach(() => {
	cleanup();
	placement.current = null;
});

describe("NextIn", () => {
	it("lists each train's due time, headcode and where it comes from", () => {
		show();
		expect(rows().map((r) => r.textContent)).toEqual([
			"06:00 1A01 Ashfield",
			"06:10 2B02 (0, 0)",
		]);
	});

	it("shows the place on the map and opens one timetable at a time", () => {
		const { controller } = mountPlacementController();
		placement.current = controller;
		const centreOn = vi.spyOn(controller.viewport, "centreOn");
		show();

		fireEvent.click(row(0));
		const at = gridToWorld(4, -2);
		expect(centreOn).toHaveBeenCalledWith(at.x, at.y);
		expect(row(0).getAttribute("aria-expanded")).toBe("true");
		expect(screen.getByText("start")).toBeTruthy();

		fireEvent.click(row(1));
		expect(screen.queryByText("start")).toBeNull();
		expect(screen.getByText("arr Barton")).toBeTruthy();

		fireEvent.click(row(1));
		expect(screen.queryByText("arr Barton")).toBeNull();
	});

	it("closes the timetable of a train that enters", () => {
		show();
		fireEvent.click(row(0));
		act(() =>
			useOperateStore
				.getState()
				.setView(simView({ upcoming: TRAINS.slice(1) })),
		);
		expect(screen.queryByText("start")).toBeNull();
		expect(rows()).toHaveLength(1);
	});

	it("says a train past its time is held by an occupied entry", () => {
		show({ run: "running", time: 6 * 3600 + 60 });
		expect(row(0).textContent).toContain("Entry occupied");
		expect(row(1).textContent).not.toContain("Entry occupied");
	});

	it("does not say so before the clock starts", () => {
		show({ run: "prestart", time: 6 * 3600 });
		expect(screen.queryByText("Entry occupied")).toBeNull();
	});

	it("says when no trains are still to come", () => {
		show({ upcoming: [] });
		expect(screen.getByText("No trains still to come.")).toBeTruthy();
	});

	it("can be hidden and shown again", () => {
		show();
		fireEvent.click(screen.getByRole("button", { name: "Hide next in" }));
		expect(screen.queryByRole("region", { name: "Next in" })).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "Show next in" }));
		expect(rows()).toHaveLength(2);
	});
});
