// @vitest-environment jsdom
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SaveImageControl } from "#/components/sim/SaveImageControl";
import { saveMapImage } from "#/lib/mapImageFile";
import { type AppMode, useModeStore } from "#/store/mode-store";

vi.mock("#/lib/mapImageFile", () => ({ saveMapImage: vi.fn(async () => {}) }));

const button = () =>
	screen.getByRole("button", { name: "Save map as an image" });
const openMenu = () => fireEvent.keyDown(button(), { key: "Enter" });
const EDITING = ["Plain", "With the grid", "With directions"];

describe("SaveImageControl", () => {
	afterEach(() => {
		cleanup();
		vi.clearAllMocks();
		useModeStore.setState({ mode: "railway" });
	});

	it.each<[AppMode, string[]]>([
		["railway", EDITING],
		["timetable", EDITING],
		["operate", [...EDITING, "As it is operating now"]],
	])("offers the right choices in %s mode", (mode, labels) => {
		useModeStore.setState({ mode });
		render(<SaveImageControl />);
		openMenu();
		expect(
			screen.getAllByRole("menuitem").map(({ textContent }) => textContent),
		).toEqual(labels);
	});

	it("is busy, and cannot be pressed, until the image is made", async () => {
		let finish = () => {};
		vi.mocked(saveMapImage).mockReturnValueOnce(
			new Promise((resolve) => {
				finish = resolve;
			}),
		);
		render(<SaveImageControl />);
		openMenu();
		fireEvent.click(screen.getByRole("menuitem", { name: "With the grid" }));
		expect(saveMapImage).toHaveBeenCalledExactlyOnceWith("grid");
		expect(button().getAttribute("aria-busy")).toBe("true");
		openMenu();
		expect(screen.queryByRole("menu")).toBeNull();

		await act(async () => finish());
		expect(button().getAttribute("aria-busy")).toBe("false");
		openMenu();
		expect(screen.getByRole("menu")).toBeDefined();
	});

	it("keeps its keys from the editor's shortcuts", () => {
		const onKeyDown = vi.fn();
		document.addEventListener("keydown", onKeyDown);
		render(<SaveImageControl />);
		openMenu();
		onKeyDown.mockClear();
		fireEvent.keyDown(screen.getByRole("menu"), { key: "a" });
		document.removeEventListener("keydown", onKeyDown);
		expect(onKeyDown).not.toHaveBeenCalled();
	});
});
