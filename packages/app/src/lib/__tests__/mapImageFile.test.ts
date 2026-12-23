// @vitest-environment jsdom
import type { Renderer } from "pixi.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountPlacementController } from "#/editor/__tests__/mountController";
import { mapRenderer, placement } from "#/editor/placement";
import { downloadBlob } from "#/lib/documentFile";
import { mapImageFileName, saveMapImage } from "#/lib/mapImageFile";
import { drawMapImage } from "#/renderer/mapImage";
import { useModeStore } from "#/store/mode-store";
import { useOperateStore } from "#/store/operate-store";
import { useTimetableStore } from "#/store/timetable-store";
import { simView } from "./test-helpers";

const pictures = vi.hoisted(() => ({ destroy: vi.fn() }));
vi.mock("#/renderer/mapImage", () => ({
	decodeMapPictures: async () => pictures,
	drawMapImage: vi.fn(),
}));
vi.mock("#/lib/documentFile", async (original) => ({
	...(await original<typeof import("#/lib/documentFile")>()),
	downloadBlob: vi.fn(),
}));

const png = new Blob(["png"], { type: "image/png" });
const renderer: Renderer = Object.create(null);
const loadError = () => useTimetableStore.getState().loadError;
const notice = () => useOperateStore.getState().notice;

function drawsCanvas(blob: Blob | null): HTMLCanvasElement {
	const canvas = document.createElement("canvas");
	canvas.toBlob = (done) => done(blob);
	vi.mocked(drawMapImage).mockReturnValue(canvas);
	return canvas;
}

describe("saveMapImage", () => {
	beforeEach(() => {
		mountPlacementController();
		mapRenderer.current = renderer;
		vi.spyOn(console, "error").mockImplementation(() => {});
		drawsCanvas(png);
	});

	afterEach(() => {
		vi.resetAllMocks();
		placement.current = null;
		mapRenderer.current = null;
		useModeStore.setState({ mode: "railway" });
		useOperateStore.setState({ view: null, notice: null });
		useTimetableStore.setState({ loadError: null });
	});

	it("downloads the PNG and clears only an earlier save's problem", async () => {
		useTimetableStore.setState({ loadError: "Nothing was saved. Oh no." });
		await saveMapImage("grid");
		expect(drawMapImage).toHaveBeenCalledWith(
			renderer,
			placement.current?.map,
			{ kind: "grid" },
			{ pictures, signalsOnRight: false },
		);
		expect(pictures.destroy).toHaveBeenCalledOnce();
		expect(downloadBlob).toHaveBeenCalledWith(
			png,
			expect.stringMatching(/^railway \d\d-\d\d-\d{4} \d\d\.\d\d\.\d\d\.png$/),
		);
		expect(loadError()).toBeNull();

		useTimetableStore.setState({ loadError: "That file is not a railway." });
		await saveMapImage("grid");
		expect(loadError()).toBe("That file is not a railway.");
	});

	it("hands over the one view it read", async () => {
		const view = simView();
		useModeStore.setState({ mode: "operate" });
		useOperateStore.setState({ view });
		await saveMapImage("operating");
		const [, , content] = vi.mocked(drawMapImage).mock.calls[0] ?? [];
		expect(content?.kind === "operating" && content.view).toBe(view);
	});

	it("says why a drawing failed, as a failed save does", async () => {
		vi.mocked(drawMapImage).mockImplementation(() => {
			throw new Error("The map is empty.");
		});
		await saveMapImage("plain");
		expect(loadError()).toBe("Nothing was saved. The map is empty.");
		expect(pictures.destroy).toHaveBeenCalledOnce();
		expect(downloadBlob).not.toHaveBeenCalled();
	});

	it.each([png, null])("gives the canvas's memory back", async (blob) => {
		const canvas = drawsCanvas(blob);
		await saveMapImage("grid");
		expect([canvas.width, canvas.height]).toEqual([0, 0]);
	});

	it("says so when the browser gives no picture", async () => {
		drawsCanvas(null);
		await saveMapImage("plain");
		expect(loadError()).toMatch(/^Nothing was saved\. .*could not make/);
		expect(downloadBlob).not.toHaveBeenCalled();
	});

	it("reports in the operate panel while operating", async () => {
		useModeStore.setState({ mode: "operate" });
		await saveMapImage("operating");
		expect(notice()).toBe("Nothing was saved. The simulation is not running.");
		expect(loadError()).toBeNull();
		await saveMapImage("plain");
		expect(notice()).toBeNull();
	});

	it("says so before the canvas has started", async () => {
		mapRenderer.current = null;
		await saveMapImage("plain");
		expect(loadError()).toMatch(/not ready/);
	});
});

it("names the file with the date and time", () => {
	expect(mapImageFileName(new Date(2026, 11, 3, 4, 5, 6))).toBe(
		"railway 03-12-2026 04.05.06.png",
	);
});
