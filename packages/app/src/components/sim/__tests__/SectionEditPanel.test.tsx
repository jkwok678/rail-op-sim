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
import { PlacementController } from "#/editor/PlacementController";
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
	PlacementController.instance?.detach();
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
});
