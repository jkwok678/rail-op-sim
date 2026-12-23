// @vitest-environment jsdom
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
});
