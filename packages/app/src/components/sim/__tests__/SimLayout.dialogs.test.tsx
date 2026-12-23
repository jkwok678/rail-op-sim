// @vitest-environment jsdom
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SimLayout } from "#/components/sim/SimLayout";
import { TooltipProvider } from "#/components/ui/tooltip";
import { useEditorStore } from "#/store/editor-store";
import { useWelcomeStore } from "#/store/welcome-store";
import { installBrowserStubs } from "#/test/browser-stubs";

vi.mock("#/components/sim/SimCanvas", () => ({
	SimCanvas: () => <div data-testid="canvas" />,
}));

installBrowserStubs();

function renderLayout() {
	render(
		<TooltipProvider>
			<SimLayout />
		</TooltipProvider>,
	);
}

beforeEach(() => {
	useWelcomeStore.setState({ open: false });
});

afterEach(() => {
	cleanup();
	useWelcomeStore.setState(useWelcomeStore.getInitialState(), true);
	useEditorStore.setState(useEditorStore.getInitialState(), true);
});

describe("SimLayout dialogs", () => {
	it("opens the text dialog from the store and closes it when cancelled", () => {
		renderLayout();
		expect(screen.queryByRole("dialog")).toBeNull();

		act(() => {
			useEditorStore.getState().setPendingText({ mode: "place", x: 1, y: 2 });
		});
		expect(screen.getByRole("heading", { name: "Add Text" })).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
		expect(screen.queryByRole("dialog")).toBeNull();
		expect(useEditorStore.getState().pendingText).toBeNull();
	});

	it("opens the name dialog from the store and closes it when cancelled", () => {
		renderLayout();
		act(() => {
			useEditorStore.getState().setPendingNameTarget({
				gx: 1,
				gy: 2,
				kind: "namedLocation",
			});
		});
		expect(screen.getByRole("heading", { name: "Name Location" })).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
		expect(screen.queryByRole("dialog")).toBeNull();
		expect(useEditorStore.getState().pendingNameTarget).toBeNull();
	});

	it("opens the saves from the status bar and holds the keys while they are up", async () => {
		renderLayout();
		const { showGrid } = useEditorStore.getState();
		await act(async () => {
			fireEvent.click(screen.getByRole("button", { name: "Saves" }));
		});
		expect(screen.getByRole("dialog", { name: "Saves" })).toBeTruthy();
		fireEvent.keyDown(document, { key: "g" });
		expect(useEditorStore.getState().showGrid).toBe(showGrid);

		await act(async () => {
			fireEvent.click(screen.getByRole("button", { name: "Close" }));
		});
		expect(screen.queryByRole("dialog")).toBeNull();
		fireEvent.keyDown(document, { key: "g" });
		expect(useEditorStore.getState().showGrid).toBe(!showGrid);
	});
});
