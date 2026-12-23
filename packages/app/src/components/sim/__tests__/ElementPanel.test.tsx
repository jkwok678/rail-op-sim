// @vitest-environment jsdom
import {
	createTrackData,
	ParapetType,
	Platform,
	SignalType,
	StraightType,
	SwitchType,
} from "@rail-op-sim/shared";
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ElementPanel } from "#/components/sim/ElementPanel";
import { mountPlacementController } from "#/editor/__tests__/mountController";
import type { PlacementController } from "#/editor/PlacementController";
import { placement } from "#/editor/placement";
import { expectInstance } from "#/lib/__tests__/test-helpers";
import { describeElementAt } from "#/lib/selectedElement";
import { useEditorStore } from "#/store/editor-store";

const field = (label: string) =>
	expectInstance(screen.getByLabelText(label), HTMLInputElement);
const type = (label: string, value: string) =>
	fireEvent.change(field(label), { target: { value } });
const apply = () =>
	fireEvent.click(screen.getByRole("button", { name: /Apply/ }));

describe("ElementPanel", () => {
	let controller: PlacementController;

	const select = (gx: number, gy: number) =>
		act(() => {
			useEditorStore
				.getState()
				.setSelectedElement(describeElementAt(controller.map, gx, gy));
		});

	beforeEach(() => {
		controller = mountPlacementController().controller;
		controller.attach();
		controller.map.addTrack(
			createTrackData("straight", StraightType.STRAIGHTH),
			0,
			0,
		);
		controller.map.addPlatform(Platform.UP, 0, 0);
		controller.map.addTrack(
			createTrackData("switch", SwitchType.SWITCH1),
			1,
			0,
		);
		controller.map.createAddParapet(ParapetType.PARAPET1, 5, 5);
		render(<ElementPanel />);
	});

	afterEach(() => {
		cleanup();
		placement.current?.detach();
		useEditorStore.setState(useEditorStore.getInitialState(), true);
	});

	it("shows only while something is selected", () => {
		expect(screen.queryByRole("form")).toBeNull();
		select(0, 0);
		expect(screen.getByRole("form", { name: "Selected element" })).toBeTruthy();
		expect(screen.getByText("Straight · SH")).toBeTruthy();
		expect(screen.getByText("Position (0, 0)")).toBeTruthy();
		expect(screen.getByText("Direction: Not set")).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { name: /Close/ }));
		expect(screen.queryByRole("form")).toBeNull();
	});

	it("applies a name, speed and length as one step, and shows an undo", () => {
		select(0, 0);
		type("Platform Name", "Alton");
		type("Main Speed (km/h)", "80");
		type("Main Length (m)", "150");
		apply();

		const track = controller.map.getTrackAt(0, 0);
		expect(track?.getText()?.getReadableText()).toBe("Alton");
		expect(track?.getTrackMainSpeed()).toBe(80);
		expect(track?.getTrackMainLength()).toBe(150);

		act(() => controller.undo());
		expect(field("Platform Name").value).toBe("");
		expect(field("Main Speed (km/h)").value).toBe("200");
		expect(useEditorStore.getState().canUndo).toBe(false);
	});

	it("edits both paths of a switch, which has no name", () => {
		select(1, 0);
		expect(screen.queryByLabelText(/Name/)).toBeNull();
		type("Secondary Speed (km/h)", "40");
		type("Secondary Length (m)", "60");
		apply();
		const track = controller.map.getTrackAt(1, 0);
		expect(track?.getTrackSecondarySpeed()).toBe(40);
		expect(track?.getTrackSecondaryLength()).toBe(60);
	});

	it.each(["", "0", "-5"])("refuses %j and changes nothing", (bad) => {
		select(1, 0);
		type("Main Speed (km/h)", "80");
		type("Secondary Speed (km/h)", bad);
		apply();
		expect(screen.getByRole("alert").textContent).toContain("more than 0");
		expect(field("Secondary Speed (km/h)").getAttribute("aria-invalid")).toBe(
			"true",
		);
		expect(field("Main Speed (km/h)").getAttribute("aria-invalid")).toBe(
			"false",
		);
		expect(controller.map.getTrackAt(1, 0)?.getTrackMainSpeed()).toBe(200);

		type("Secondary Speed (km/h)", "40");
		apply();
		expect(screen.queryByRole("alert")).toBeNull();
	});

	it("drops half-typed values when another element is selected", () => {
		select(0, 0);
		type("Main Speed (km/h)", "55");
		select(1, 0);
		expect(field("Main Speed (km/h)").value).toBe("200");
	});

	it("picks a signal's aspects, and offers none for other track", () => {
		controller.map.addTrack(
			createTrackData("signal", SignalType.SIGNALLEFT),
			3,
			0,
		);
		select(3, 0);
		const pressed = (name: string) =>
			screen.getByRole("button", { name }).getAttribute("aria-pressed");
		expect(pressed("4-aspect")).toBe("true");

		fireEvent.click(screen.getByRole("button", { name: "2-aspect" }));
		expect(pressed("2-aspect")).toBe("true");
		expect(controller.map.getTrackAt(3, 0)?.getAspect()).toBe(4);
		type("Main Speed (km/h)", "90");
		apply();
		expect(controller.map.getTrackAt(3, 0)?.getAspect()).toBe(2);
		expect(controller.map.getTrackAt(3, 0)?.getTrackMainSpeed()).toBe(90);

		act(() => controller.undo());
		expect(pressed("4-aspect")).toBe("true");
		expect(field("Main Speed (km/h)").value).toBe("200");

		select(0, 0);
		expect(screen.queryByRole("group", { name: "Signal type" })).toBeNull();
	});

	it("offers nothing to apply on a parapet", () => {
		select(5, 5);
		expect(screen.getByText("Parapet")).toBeTruthy();
		expect(screen.queryByRole("button", { name: /Apply/ })).toBeNull();
	});
});
