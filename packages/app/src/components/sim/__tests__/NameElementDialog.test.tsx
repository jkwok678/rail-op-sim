// @vitest-environment jsdom
import { NamedLocation, Text } from "@rail-op-sim/shared";
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { NameElementDialog } from "#/components/sim/NameElementDialog";
import { mountPlacementController } from "#/editor/__tests__/mountController";
import { PlacementController } from "#/editor/PlacementController";
import { expectInstance } from "#/lib/__tests__/test-helpers";
import { useEditorStore } from "#/store/editor-store";

function labelInput(): HTMLInputElement {
	return expectInstance(screen.getByLabelText("Label"), HTMLInputElement);
}

afterEach(() => {
	cleanup();
	PlacementController.instance?.detach();
	useEditorStore.setState(useEditorStore.getInitialState(), true);
});

describe("NameElementDialog", () => {
	it("shows the element's label and replaces it when the target changes", () => {
		const { controller } = mountPlacementController();
		const ashfield = new NamedLocation(1, 2);
		ashfield.setText(
			new Text(1, 2, "Ashfield", { family: "Manrope", pointSize: 12 }),
		);
		controller.map.addNamedLocation(ashfield);
		const barton = new NamedLocation(3, 4);
		barton.setText(
			new Text(3, 4, "Barton", { family: "Manrope", pointSize: 12 }),
		);
		controller.map.addNamedLocation(barton);

		useEditorStore.getState().setPendingNameTarget({
			gx: 1,
			gy: 2,
			kind: "namedLocation",
		});
		render(<NameElementDialog open onOpenChange={() => {}} />);
		expect(labelInput().value).toBe("Ashfield");

		act(() => {
			useEditorStore.getState().setPendingNameTarget({
				gx: 3,
				gy: 4,
				kind: "namedLocation",
			});
		});
		expect(labelInput().value).toBe("Barton");

		fireEvent.change(labelInput(), { target: { value: "typed" } });
		expect(labelInput().value).toBe("typed");
	});
});
