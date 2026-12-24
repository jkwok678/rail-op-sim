// @vitest-environment jsdom
import {
	createTrackData,
	Map as Map_,
	StraightType,
	serializeMap,
} from "@rail-op-sim/shared";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StatusBar } from "#/components/sim/StatusBar";
import { mountPlacementController } from "#/editor/__tests__/mountController";
import { placement } from "#/editor/placement";
import { gridToWorld } from "#/lib/grid";
import { useEditorStore } from "#/store/editor-store";
import { installBrowserStubs } from "#/test/browser-stubs";

installBrowserStubs();

describe("StatusBar", () => {
	afterEach(() => {
		cleanup();
		placement.current = null;
		useEditorStore.setState({
			trackStatus: null,
			tool: "select",
			directionHint: null,
			showShortcuts: false,
		});
	});

	it("shows how complete the railway is", () => {
		render(<StatusBar />);
		expect(screen.getByRole("contentinfo").textContent).toContain("Loading…");
	});

	describe("with problems on the railway", () => {
		const centre = ({ gx, gy }: { gx: number; gy: number }) => {
			const { x, y } = gridToWorld(gx, gy);
			return [x, y];
		};

		function twoLoneTracks(zoom = 1) {
			const { controller } = mountPlacementController();
			controller.viewport.state.zoom = zoom;
			const map = new Map_();
			for (const gx of [2, 8]) {
				map.addTrack(
					createTrackData("straight", StraightType.STRAIGHTH),
					gx,
					1,
				);
			}
			controller.loadFromData(serializeMap(map));
			const issues = useEditorStore.getState().trackStatus?.issues ?? [];
			expect(issues).toHaveLength(2);
			return {
				issues,
				centreOn: vi.spyOn(controller.viewport, "centreOn"),
				zoomTo: vi.spyOn(controller.viewport, "zoomTo"),
			};
		}

		const pill = () => screen.getByRole("button", { name: /open ends/ });

		it("goes to each one in turn, and then round again", () => {
			const { issues, centreOn } = twoLoneTracks();
			render(<StatusBar />);
			expect(pill().textContent).toContain("first at");

			for (let click = 0; click < 3; click++) fireEvent.click(pill());

			const [first, second] = issues.map(centre);
			expect(centreOn.mock.calls).toEqual([first, second, first]);
			expect(pill().textContent).toContain("place 1 of 2");
		});

		it("comes in close from far out, and leaves a close view alone", () => {
			const far = twoLoneTracks(0.25);
			render(<StatusBar />);
			fireEvent.click(pill());
			expect(far.zoomTo.mock.calls).toEqual([[1]]);
			cleanup();

			const near = twoLoneTracks(1.5);
			render(<StatusBar />);
			fireEvent.click(pill());
			expect(near.zoomTo).not.toHaveBeenCalled();
		});
	});

	it("has nothing to go to on an empty map", () => {
		mountPlacementController();
		render(<StatusBar />);
		expect(screen.getByText("No tracks").tagName).not.toBe("BUTTON");
	});

	it("shows the direction tool's hint only while that tool is in hand", () => {
		useEditorStore.setState({ directionHint: "Click a second track" });
		render(<StatusBar />);
		expect(screen.queryByText(/Click a second track/)).toBeNull();
		cleanup();

		useEditorStore.setState({ tool: "direction" });
		render(<StatusBar />);
		expect(screen.getByText(/Click a second track/)).toBeDefined();
	});

	it("opens the shortcuts reference", () => {
		render(<StatusBar />);
		fireEvent.click(screen.getByRole("button", { name: "Keyboard shortcuts" }));
		expect(useEditorStore.getState().showShortcuts).toBe(true);
	});

	it("offers the other theme, and switches to it", () => {
		render(<StatusBar />);
		const button = screen.getByRole("button", { name: /^Switch to/ });
		const before = button.getAttribute("aria-label");
		fireEvent.click(button);
		expect(button.getAttribute("aria-label")).not.toBe(before);
	});
});
