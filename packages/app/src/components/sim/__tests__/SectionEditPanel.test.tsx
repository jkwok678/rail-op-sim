// @vitest-environment jsdom
import {
	CrossoverType,
	createTrackData,
	StraightType,
} from "@rail-op-sim/shared";
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ReplaceWorkDialog } from "#/components/sim/ReplaceWorkDialog";
import { SectionEditPanel } from "#/components/sim/SectionEditPanel";
import { mountPlacementController } from "#/editor/__tests__/mountController";
import { placement } from "#/editor/placement";
import { addLine } from "#/editor/tools/__tests__/toolHarness";
import { defined, expectInstance } from "#/lib/__tests__/test-helpers";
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

	describe("Restore all defaults", () => {
		const press = async (name: string) =>
			act(async () => {
				fireEvent.click(screen.getByRole("button", { name }));
			});

		/** A section of one track, and a changed crossover out of it. */
		function mountWithChanges() {
			const { controller } = mountPlacementController();
			const { map } = controller;
			addLine(map, 0, 0);
			const near = defined(map.getTrackAt(0, 0));
			near.setTrackMainSpeed(80);
			near.addPreferredDirection(3, 5);
			const far = map.addTrack(
				createTrackData("crossover", CrossoverType.CROSSOVER1),
				50,
				0,
			);
			far.setTrackMainLength(30);
			far.setTrackSecondarySpeed(40);
			far.setTrackSecondaryLength(50);
			useEditorStore.setState({
				sectionStart: { gx: 0, gy: 0 },
				sectionEnd: { gx: 0, gy: 0 },
				sectionTracks: [{ gx: 0, gy: 0 }],
			});
			render(
				<>
					<SectionEditPanel />
					<ReplaceWorkDialog />
				</>,
			);
			const values = () => [
				near.mainSpeedLengthToString(),
				far.mainSpeedLengthToString(),
				far.secondarySpeedLengthToString(),
			];
			return { controller, near, values };
		}
		const CHANGED = ["80,100", "200,30", "40,50"];
		const DEFAULTS = ["200,100", "200,100", "200,100"];

		it("asks first, and does nothing when cancelled", async () => {
			const { values } = mountWithChanges();
			await press("Restore all defaults");
			const dialog = screen.getByRole("alertdialog", {
				name: "Restore all defaults?",
			});
			expect(dialog.textContent).toContain("out of view");
			expect(dialog.textContent).not.toContain("cannot bring it back");
			await press("Cancel");
			expect(screen.queryByRole("alertdialog")).toBeNull();
			expect(values()).toEqual(CHANGED);
			expect(useEditorStore.getState().canUndo).toBe(false);
			expect(speedInput().value).toBe("80");
		});

		it("restores every track but not directions, in one step that undo takes back", async () => {
			const { controller, near, values } = mountWithChanges();
			await press("Restore all defaults");
			await press("Restore all defaults");
			expect(values()).toEqual(DEFAULTS);
			expect(near.getPreferredDirections()).toEqual([{ entry: 3, exit: 5 }]);
			expect(screen.queryByText("Section Editor")).toBeNull();

			act(() => controller.undo());
			expect(values()).toEqual(CHANGED);
			expect(near.hasPreferredDirection()).toBe(true);
			expect(useEditorStore.getState().canUndo).toBe(false);
			act(() => controller.redo());
			expect(values()).toEqual(DEFAULTS);
		});

		it("leaves no step when everything is at its default", () => {
			const { controller } = mountPlacementController();
			controller.map.addTrack(
				createTrackData("straight", StraightType.STRAIGHTH),
				0,
				0,
			);
			controller.restoreAllDefaults();
			expect(useEditorStore.getState().canUndo).toBe(false);
		});
	});

	describe("the total length of a section of three", () => {
		const total = () =>
			expectInstance(
				screen.getByLabelText("Main Length — total (m)"),
				HTMLInputElement,
			);
		const press = (name: RegExp) =>
			fireEvent.click(screen.getByRole("button", { name }));
		const open = () => {
			const { controller } = mountPlacementController();
			addLine(controller.map, 0, 2);
			useEditorStore.setState({
				sectionStart: { gx: 0, gy: 0 },
				sectionEnd: { gx: 2, gy: 0 },
				sectionTracks: [0, 1, 2].map((gx) => ({ gx, gy: 0 })),
			});
			render(<SectionEditPanel />);
			return [0, 1, 2].map((gx) => defined(controller.map.getTrackAt(gx, 0)));
		};

		it("goes back to the default of each track", () => {
			const tracks = open();
			press(/^Defaults/);
			expect(total().value).toBe("300");
			press(/^Apply/);
			expect(tracks.map((t) => t.getTrackMainLength())).toEqual([
				100, 100, 100,
			]);
		});

		it("never leaves a track without a length", () => {
			const tracks = open();
			fireEvent.change(total(), { target: { value: "1" } });
			press(/^Apply/);
			expect(tracks.map((t) => t.getTrackMainLength())).toEqual([1, 1, 1]);
		});
	});
});
