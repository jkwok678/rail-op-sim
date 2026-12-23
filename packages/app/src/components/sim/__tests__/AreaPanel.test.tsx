// @vitest-environment jsdom
import { SignalAspect } from "@rail-op-sim/shared";
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AreaPanel } from "#/components/sim/AreaPanel";
import { mountPlacementController } from "#/editor/__tests__/mountController";
import type { PlacementController } from "#/editor/PlacementController";
import { addLine } from "#/editor/tools/__tests__/toolHarness";
import { useEditorStore } from "#/store/editor-store";

const AREA = { left: 0, bottom: -1, right: 11, top: 6 };

const TURN_BUTTONS = [
	"Mirror",
	"Flip",
	"Rotate right",
	"Rotate left",
	"Rotate 180°",
];

describe("AreaPanel", () => {
	let controller: PlacementController;

	const select = () =>
		act(() => useEditorStore.getState().setSelectedArea(AREA));

	beforeEach(() => {
		controller = mountPlacementController().controller;
		controller.attach();
		addLine(controller.map, 0, 2);
		render(<AreaPanel />);
	});

	afterEach(() => {
		cleanup();
		controller.detach();
		useEditorStore.setState(useEditorStore.getInitialState(), true);
	});

	it("shows the size and the track count only while an area is selected", () => {
		expect(screen.queryByRole("region")).toBeNull();
		select();
		expect(screen.getByRole("region", { name: "Selected area" })).toBeTruthy();
		expect(screen.getByText("12 × 8 cells")).toBeTruthy();
		expect(screen.getByText("4 track pieces")).toBeTruthy();
	});

	it("deletes the area and closes, and counts again after an undo", () => {
		select();
		fireEvent.click(screen.getByRole("button", { name: /Delete/ }));
		expect(controller.map.getTotalTrack()).toBe(1);
		expect(screen.queryByRole("region")).toBeNull();

		select();
		expect(screen.getByText("0 track pieces")).toBeTruthy();
		act(() => controller.undo());
		select();
		expect(screen.getByText("4 track pieces")).toBeTruthy();
	});

	it("counts again when the map changes under a selected area", () => {
		select();
		act(() => {
			controller.map.deleteElement(1, 0);
			useEditorStore.getState().setHistoryState({
				canUndo: true,
				canRedo: false,
				undoLabel: null,
				redoLabel: null,
			});
		});
		expect(screen.getByText("3 track pieces")).toBeTruthy();
	});

	it.each([
		["Cut", "Moving an area", "0 pieces will be replaced"],
		["Copy", "Placing a copy", "4 pieces will be replaced"],
	])(
		"%s says how to place the piece, and what it replaces",
		(button, title, replaced) => {
			select();
			fireEvent.click(screen.getByRole("button", { name: new RegExp(button) }));
			expect(screen.getByRole("region", { name: title })).toBeTruthy();
			expect(screen.getByText("12 × 8 cells")).toBeTruthy();
			expect(screen.getByText(replaced)).toBeTruthy();
			expect(
				screen.getByText(/Click the map to place it.*Escape/),
			).toBeTruthy();
			expect(
				screen.getAllByRole("button").map((button) => button.textContent),
			).toEqual(TURN_BUTTONS);

			act(() => useEditorStore.getState().setHeldPiece(null));
			expect(
				screen.getByRole("region", { name: "Selected area" }),
			).toBeTruthy();
		},
	);

	it.each(["Mirror", "Flip", "Rotate 180°"])(
		"%s turns the area where it lies, and keeps it selected",
		(name) => {
			select();
			fireEvent.click(screen.getByRole("button", { name }));
			expect(useEditorStore.getState().undoLabel).toBe("Turn area");
			expect(
				screen.getByRole("region", { name: "Selected area" }),
			).toBeTruthy();
			expect(screen.getByText("4 track pieces")).toBeTruthy();
		},
	);

	it.each(["Rotate left", "Rotate right"])(
		"%s picks up an area that is not square, and turns it on in the hand",
		(name) => {
			select();
			fireEvent.click(screen.getByRole("button", { name }));
			expect(
				screen.getByRole("region", { name: "Moving an area" }),
			).toBeTruthy();
			expect(screen.getByText("8 × 12 cells")).toBeTruthy();
			fireEvent.click(screen.getByRole("button", { name }));
			expect(screen.getByText("12 × 8 cells")).toBeTruthy();
			expect(useEditorStore.getState().canUndo).toBe(false);
		},
	);

	describe("Fill", () => {
		const click = (name: string) =>
			fireEvent.click(screen.getByRole("button", { name }));

		beforeEach(() => {
			select();
			click("Fill");
		});

		it("offers the pieces of the Add tool but level crossings", () => {
			for (const name of ["Straight", "Signal", "Platform", "Concourse"]) {
				expect(screen.getByRole("button", { name })).toBeTruthy();
			}
			expect(
				screen.queryByRole("button", { name: "Level Crossing" }),
			).toBeNull();
		});

		it("fills at once with the chosen piece, and keeps the area", () => {
			click("Straight");
			click("STRAIGHTV");
			expect(screen.getByText("96 track pieces")).toBeTruthy();
			expect(useEditorStore.getState().selectedArea).toBe(AREA);
			expect(useEditorStore.getState().undoLabel).toBe("Fill area");
			expect(screen.queryByRole("alert")).toBeNull();
		});

		it("gives signals the aspect chosen in the list", () => {
			click("Signal");
			click("Shunt");
			click("SIGNALUP (Shunt)");
			expect(controller.map.getTrackAt(5, 5)?.getAspect()).toBe(
				SignalAspect.SHUNT,
			);
		});

		it("says so when nothing could be placed, until a piece fits", () => {
			click("Concourse");
			expect(screen.queryByRole("alert")).toBeNull();
			click("Concourse");
			expect(screen.getByRole("alert").textContent).toContain("no room");
			click("Platform");
			click("PLATFORM_UP_SET");
			expect(screen.queryByRole("alert")).toBeNull();
		});

		it("closes the list on its button, and when another area is drawn", () => {
			click("Close palette");
			expect(screen.queryByText("Fill with")).toBeNull();
			click("Fill");
			expect(screen.getByText("Fill with")).toBeTruthy();
			act(() =>
				useEditorStore.getState().setSelectedArea({ ...AREA, right: 3 }),
			);
			expect(screen.queryByText("Fill with")).toBeNull();
		});
	});
});
