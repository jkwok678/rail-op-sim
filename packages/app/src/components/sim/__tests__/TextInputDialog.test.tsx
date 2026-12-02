// @vitest-environment jsdom
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { TextInputDialog } from "#/components/sim/TextInputDialog";
import { mountPlacementController } from "#/editor/__tests__/mountController";
import { PlacementController } from "#/editor/PlacementController";
import { expectInstance } from "#/lib/__tests__/test-helpers";
import { useEditorStore } from "#/store/editor-store";

function contentInput(): HTMLInputElement {
	return expectInstance(screen.getByLabelText("Content"), HTMLInputElement);
}

afterEach(() => {
	cleanup();
	PlacementController.instance?.detach();
	useEditorStore.setState(useEditorStore.getInitialState(), true);
});

describe("TextInputDialog", () => {
	it("starts empty for a new text and clears a draft when the target changes", () => {
		render(<TextInputDialog open onOpenChange={() => {}} />);
		act(() => {
			useEditorStore.getState().setPendingText({ mode: "place", x: 10, y: 20 });
		});
		expect(contentInput().value).toBe("");

		fireEvent.change(contentInput(), { target: { value: "draft" } });
		expect(contentInput().value).toBe("draft");

		act(() => {
			useEditorStore.getState().setPendingText({ mode: "place", x: 30, y: 40 });
		});
		expect(contentInput().value).toBe("");
	});

	it("prefills an existing text when opened for edit", () => {
		const { controller } = mountPlacementController();
		controller.placeText(64, -64, "Hello", {
			family: "Fraunces",
			pointSize: 18,
		});
		useEditorStore.getState().setPendingText({ mode: "edit", tx: 2, ty: 2 });
		render(<TextInputDialog open onOpenChange={() => {}} />);
		expect(contentInput().value).toBe("Hello");
		expect(screen.getByRole("heading", { name: "Edit Text" })).toBeTruthy();
	});
});
