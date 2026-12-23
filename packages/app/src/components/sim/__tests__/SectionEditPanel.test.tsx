// @vitest-environment jsdom
import { createTrackData, StraightType } from "@rail-op-sim/shared";
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SectionEditPanel } from "#/components/sim/SectionEditPanel";
import { mountPlacementController } from "#/editor/__tests__/mountController";
import { placement } from "#/editor/placement";
import { expectInstance } from "#/lib/__tests__/test-helpers";
import { useEditorStore } from "#/store/editor-store";

function speedInput(): HTMLInputElement {
	return expectInstance(
		screen.getByLabelText("Main Speed (km/h)"),
		HTMLInputElement,
	);
}

afterEach(() => {
	cleanup();
	placement.current?.detach();
	useEditorStore.setState(useEditorStore.getInitialState(), true);
});

describe("SectionEditPanel", () => {
	it("prefills from the selected track and follows a new selection", () => {
		const { controller } = mountPlacementController();
		const first = controller.map.addTrack(
			createTrackData("straight", StraightType.STRAIGHTH),
			0,
			0,
		);
		first.setTrackMainSpeed(80);
		first.setTrackMainLength(150);
		const second = controller.map.addTrack(
			createTrackData("straight", StraightType.STRAIGHTH),
			1,
			0,
		);
		second.setTrackMainSpeed(40);
		second.setTrackMainLength(90);

		useEditorStore.setState({
			sectionStart: { gx: 0, gy: 0 },
			sectionEnd: { gx: 0, gy: 0 },
			sectionTracks: [{ gx: 0, gy: 0 }],
		});
		render(<SectionEditPanel />);
		expect(speedInput().value).toBe("80");
		expect(
			expectInstance(
				screen.getByLabelText("Main Length — total (m)"),
				HTMLInputElement,
			).value,
		).toBe("150");

		fireEvent.change(speedInput(), { target: { value: "55" } });
		expect(speedInput().value).toBe("55");

		act(() => {
			useEditorStore.setState({
				sectionStart: { gx: 0, gy: 0 },
				sectionEnd: { gx: 1, gy: 0 },
				sectionTracks: [{ gx: 1, gy: 0 }],
			});
		});
		expect(speedInput().value).toBe("40");
	});

	it("switches between the heatmaps, with a key, before a section is picked", () => {
		useEditorStore.getState().setTool("section");
		render(<SectionEditPanel />);
		const speed = screen.getByRole("button", { name: "Speed" });
		const length = screen.getByRole("button", { name: "Length" });
		expect(screen.queryByRole("figure")).toBeNull();

		fireEvent.click(speed);
		expect(speed.getAttribute("aria-pressed")).toBe("true");
		expect(
			screen.getByRole("figure", { name: "Heatmap key, in km/h" }).textContent,
		).toContain("400");

		fireEvent.click(length);
		expect(speed.getAttribute("aria-pressed")).toBe("false");
		expect(length.getAttribute("aria-pressed")).toBe("true");
		expect(
			screen.getByRole("figure", { name: "Heatmap key, in m" }).textContent,
		).toContain("3000");

		fireEvent.click(length);
		expect(useEditorStore.getState().heatmap).toBeNull();
		expect(screen.queryByRole("figure")).toBeNull();
	});

	it("explains the tints only while they are what the map shows", () => {
		useEditorStore.getState().setTool("section");
		useEditorStore.setState({
			sectionStart: { gx: 0, gy: 0 },
			sectionEnd: { gx: 0, gy: 0 },
			sectionTracks: [{ gx: 0, gy: 0 }],
		});
		render(<SectionEditPanel />);
		expect(screen.queryByText("Track Status")).not.toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "Speed" }));
		expect(screen.queryByText("Track Status")).toBeNull();
	});

	it("goes away, heatmap and all, when the tool is left", () => {
		useEditorStore.getState().setTool("section");
		render(<SectionEditPanel />);
		fireEvent.click(screen.getByRole("button", { name: "Speed" }));
		act(() => useEditorStore.getState().setTool("select"));
		expect(useEditorStore.getState().heatmap).toBeNull();
		expect(screen.queryByRole("button", { name: "Speed" })).toBeNull();
	});
});
