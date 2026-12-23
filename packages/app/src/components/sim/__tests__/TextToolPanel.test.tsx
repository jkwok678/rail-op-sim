// @vitest-environment jsdom
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TextToolPanel } from "#/components/sim/TextToolPanel";
import { mountPlacementController } from "#/editor/__tests__/mountController";
import type { PlacementController } from "#/editor/PlacementController";
import { resetStores } from "#/editor/tools/__tests__/toolHarness";
import { useEditorHotkeys } from "#/hooks/useEditorHotkeys";
import { pngImage } from "#/lib/__tests__/pictures.fixture";
import { pickFiles } from "#/lib/documentFile";
import { useEditorStore } from "#/store/editor-store";
import { useTimetableStore } from "#/store/timetable-store";

vi.mock("#/lib/documentFile", async (importOriginal) => ({
	...(await importOriginal<object>()),
	pickFiles: vi.fn(),
}));

function Harness() {
	useEditorHotkeys();
	return <TextToolPanel />;
}

const PNG_START = new Uint8Array([
	0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

describe("TextToolPanel", () => {
	let controller: PlacementController;
	const editor = () => useEditorStore.getState();
	const button = (name: string) => screen.getByRole("button", { name });
	const click = (name: string) => fireEvent.click(button(name));
	const pressed = (name: string) => button(name).getAttribute("aria-pressed");
	const pick = (...files: File[]) => {
		vi.mocked(pickFiles).mockResolvedValueOnce(files.length ? files : null);
		click("Choose a file…");
	};
	const loadError = () => useTimetableStore.getState().loadError;

	beforeEach(() => {
		resetStores();
		controller = mountPlacementController().controller;
		controller.attach();
		render(<Harness />);
		act(() => editor().setTool("text"));
	});

	afterEach(() => {
		cleanup();
		controller.detach();
		resetStores();
	});

	it("shows only with the text tool, on Text and with no step", () => {
		expect(pressed("Text")).toBe("true");
		expect(pressed("Free")).toBe("true");
		expect(screen.queryByRole("button", { name: "Choose a file…" })).toBeNull();
		act(() => editor().setTool("select"));
		expect(screen.queryByRole("region")).toBeNull();
	});

	it("sets the step, which outlasts a change of tool", () => {
		click("8");
		expect(editor().pixelStep).toBe(8);
		act(() => editor().setTool("select"));
		act(() => editor().setTool("text"));
		expect(pressed("8")).toBe("true");
		click("Free");
		expect(editor().pixelStep).toBeNull();
	});

	it("offers each image of the railway once, and places the one clicked", () => {
		const station = pngImage("station");
		controller.map.addPicture(station, 0, 0);
		controller.map.addPicture(station, 4, 4);
		controller.map.addPicture(pngImage("station", 1), 2, 2);
		click("Picture");
		const [first, second, ...others] = screen.getAllByRole("button", {
			name: "station",
		});
		expect(others).toEqual([]);
		expect(first?.querySelector("img")?.src).toBe(
			`data:image/png;base64,${station.data}`,
		);
		if (first) fireEvent.click(first);
		expect(editor().pictureToPlace).toBe(station);
		expect(first?.getAttribute("aria-pressed")).toBe("true");
		expect(second?.getAttribute("aria-pressed")).toBe("false");
	});

	it("chooses a file, lists it, and Escape stops placing it but keeps the tool", async () => {
		click("Picture");
		act(() => useTimetableStore.getState().setLoadError("An older refusal"));
		pick(new File([PNG_START], "depot.png"));
		await waitFor(() => expect(pressed("depot.png")).toBe("true"));
		expect(loadError()).toBeNull();
		expect(screen.getByText(/top left corner.*Escape/)).toBeTruthy();

		fireEvent.keyDown(document, { key: "Escape" });
		expect(editor()).toMatchObject({
			pictureToPlace: null,
			labelKind: "picture",
			tool: "text",
		});
		expect(screen.queryByRole("button", { name: "depot.png" })).toBeNull();
		fireEvent.keyDown(document, { key: "Escape" });
		expect(editor().tool).toBe("select");
	});

	it("says why a file is refused, and chooses nothing", async () => {
		click("Picture");
		pick(new File(["<svg/>"], "plan.png"));
		await waitFor(() =>
			expect(loadError()).toBe(
				"The picture “plan.png” is not a BMP, GIF, JPEG or PNG image.",
			),
		);
		expect(editor().pictureToPlace).toBeNull();
	});

	it("leaves everything as it was when the picker is closed", async () => {
		click("Picture");
		act(() => useTimetableStore.getState().setLoadError("Still true"));
		pick();
		await act(async () => {});
		expect(editor().pictureToPlace).toBeNull();
		expect(loadError()).toBe("Still true");
	});

	it("drops a file that was read after the tool was put down", async () => {
		click("Picture");
		pick(new File([PNG_START], "depot.png"));
		act(() => editor().setTool("select"));
		await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
		expect(editor().pictureToPlace).toBeNull();
	});
});
