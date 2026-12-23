// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mountPlacementController } from "#/editor/__tests__/mountController";
import type { PlacementController } from "#/editor/PlacementController";
import { useModeStore } from "#/store/mode-store";
import { ZoomSlider } from "../ZoomSlider";

let controller: PlacementController;

beforeEach(() => {
	controller = mountPlacementController().controller;
	useModeStore.setState({ mode: "railway" });
});
afterEach(() => {
	cleanup();
	controller.detach();
	useModeStore.setState({ mode: "railway" });
});

const setHome = () =>
	screen.queryByRole("button", { name: "Set the home view" });

it("sets the home view and goes back to it", () => {
	const view = { left: 32, top: -64, right: 96, bottom: 16 };
	vi.spyOn(controller.viewport, "visibleRect").mockReturnValue(view);
	const frame = vi.spyOn(controller.viewport, "frame");
	render(<ZoomSlider viewportRef={{ current: null }} />);
	fireEvent.click(screen.getByRole("button", { name: "Set the home view" }));
	fireEvent.click(screen.getByRole("button", { name: "Go to the home view" }));
	expect(frame).toHaveBeenCalledExactlyOnceWith(view, expect.any(Number));
});

it.each(["timetable", "operate"] as const)(
	"goes home but cannot set it in %s mode",
	(mode) => {
		useModeStore.setState({ mode });
		render(<ZoomSlider viewportRef={{ current: null }} />);
		expect(setHome()).toBeNull();
		expect(
			screen.getByRole("button", { name: "Go to the home view" }),
		).toBeTruthy();
	},
);
