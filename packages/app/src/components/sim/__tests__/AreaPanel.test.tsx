// @vitest-environment jsdom
import {
	createTrackData,
	SignalAspect,
	StraightType,
} from "@rail-op-sim/shared";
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
import { expectInstance } from "#/lib/__tests__/test-helpers";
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

	describe("speed and length", () => {
		const SPEED = "Speed (km/h)";
		const LENGTH = "Length per track (m)";
		const box = (label: string) =>
			expectInstance(screen.getByLabelText(label), HTMLInputElement);
		const type = (label: string, value: string) =>
			fireEvent.change(box(label), { target: { value } });
		const apply = () =>
			fireEvent.click(screen.getByRole("button", { name: "Apply" }));
		const valuesAt = (x: number) =>
			controller.map.getTrackAt(x, 0)?.mainSpeedLengthToString();

		beforeEach(select);

		it("starts blank, says the length is for each track, and changes nothing", () => {
			expect(
				screen.getByRole("form", { name: "Speed and length for each track" }),
			).toBeTruthy();
			for (const label of [SPEED, LENGTH]) {
				expect(box(label).value).toBe("");
				expect(box(label).placeholder).toBe("No change");
			}
			apply();
			expect(screen.queryByRole("alert")).toBeNull();
			expect(useEditorStore.getState().canUndo).toBe(false);
		});

		it("applies both boxes as one step, and is blank again after", () => {
			type(SPEED, "80");
			type(LENGTH, "250");
			apply();
			expect([0, 1, 2].map(valuesAt)).toEqual(["80,250", "80,250", "80,250"]);
			expect(box(SPEED).value).toBe("");
			act(() => controller.undo());
			expect(valuesAt(1)).toBe("200,100");
			expect(useEditorStore.getState().canUndo).toBe(false);
		});

		it("leaves no step when every track already has the value", () => {
			type(SPEED, "200");
			apply();
			expect(useEditorStore.getState().canUndo).toBe(false);
		});

		it.each(["0", "-5", "5e", "Infinity"])(
			"refuses a length of %s, and applies neither box",
			(bad) => {
				type(SPEED, "80");
				type(LENGTH, bad);
				apply();
				expect(screen.getByRole("alert").textContent).toContain("more than 0");
				expect(box(LENGTH).getAttribute("aria-invalid")).toBe("true");
				expect(box(SPEED).getAttribute("aria-invalid")).toBe("false");
				expect(valuesAt(1)).toBe("200,100");

				type(LENGTH, "");
				apply();
				expect(screen.queryByRole("alert")).toBeNull();
				expect(valuesAt(1)).toBe("80,100");
			},
		);

		it("forgets what was typed when another area is drawn", () => {
			type(SPEED, "80");
			act(() =>
				useEditorStore.getState().setSelectedArea({ ...AREA, right: 3 }),
			);
			expect(box(SPEED).value).toBe("");
		});
	});

	describe("Allow both directions", () => {
		const button = () =>
			expectInstance(
				screen.getByRole("button", { name: "Allow both directions" }),
				HTMLButtonElement,
			);
		// Any edit publishes the state of the track that beforeEach laid.
		const publish = () => act(() => controller.restoreAllDefaults());

		it("directs every track in one step, and shows the arrows", () => {
			publish();
			act(() =>
				useEditorStore.getState().setSelectedArea({ ...AREA, left: -1 }),
			);
			fireEvent.click(button());
			expect(controller.map.isRailwayComplete()).toBe(true);
			expect(useEditorStore.getState().showDirections).toBe(true);
			expect(useEditorStore.getState().undoLabel).toBe("Allow both directions");
			act(() => controller.undo());
			expect(controller.map.getTrackAt(1, 0)?.hasPreferredDirection()).toBe(
				false,
			);
			expect(useEditorStore.getState().canUndo).toBe(false);
		});

		it("is off, and says why, until the railway is joined", () => {
			controller.map.addTrack(
				createTrackData("straight", StraightType.STRAIGHTH),
				0,
				5,
			);
			publish();
			select();
			expect(button().disabled).toBe(true);
			const reason = screen.getByText(
				"Not yet: 1 track has an open end (first at 0, 5)",
			);
			expect(button().getAttribute("aria-describedby")).toBe(reason.id);
			act(() => controller.allowBothDirections());
			expect(useEditorStore.getState().canUndo).toBe(false);
		});
	});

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
