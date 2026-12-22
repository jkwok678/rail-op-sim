import { afterEach, describe, expect, it, vi } from "vitest";
import { loadDocument, saveDocument } from "#/lib/documentActions";
import { pickAndReadDocuments } from "#/lib/documentFile";
import { applyLoadedMap, saveMap } from "#/lib/mapActions";
import { saveTimetable } from "#/lib/timetableActions";
import { pickAndReadTimetableFile } from "#/lib/timetableFile";
import { useModeStore } from "#/store/mode-store";
import { useTimetableStore } from "#/store/timetable-store";

vi.mock("#/lib/documentFile", async (importActual) => ({
	...(await importActual<typeof import("#/lib/documentFile")>()),
	pickAndReadDocuments: vi.fn(async () => null),
}));
vi.mock("#/lib/mapActions", () => ({
	applyLoadedMap: vi.fn(),
	saveMap: vi.fn(),
}));
vi.mock("#/lib/timetableActions", () => ({
	applyLoadedTimetable: vi.fn(),
	saveTimetable: vi.fn(),
}));
vi.mock("#/lib/timetableFile", async (importActual) => ({
	...(await importActual<typeof import("#/lib/timetableFile")>()),
	pickAndReadTimetableFile: vi.fn(async () => null),
}));

describe("saveDocument / loadDocument by mode", () => {
	afterEach(() => {
		vi.clearAllMocks();
		useModeStore.setState({ mode: "railway" });
		useTimetableStore.setState({ loadError: null });
	});

	it("saves the map in railway mode and the timetable in timetable mode", async () => {
		useModeStore.setState({ mode: "railway" });
		await saveDocument();
		expect(saveMap).toHaveBeenCalledOnce();
		expect(saveTimetable).not.toHaveBeenCalled();

		vi.clearAllMocks();
		useModeStore.setState({ mode: "timetable" });
		await saveDocument();
		expect(saveTimetable).toHaveBeenCalledOnce();
		expect(saveMap).not.toHaveBeenCalled();
	});

	it("says so when a save wrote nothing, until one works", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		vi.mocked(saveMap).mockRejectedValueOnce(new Error("No YAML."));
		await saveDocument();
		expect(useTimetableStore.getState().loadError).toBe(
			"Nothing was saved. No YAML.",
		);
		await saveDocument();
		expect(useTimetableStore.getState().loadError).toBeNull();
	});

	it("leaves a message about loading up after a save", async () => {
		useTimetableStore.setState({ loadError: "That file is not a railway." });
		await saveDocument();
		expect(useTimetableStore.getState().loadError).toBe(
			"That file is not a railway.",
		);
	});

	it("does nothing for save or load in operate mode", async () => {
		useModeStore.setState({ mode: "operate" });
		await saveDocument();
		await loadDocument();

		expect(saveMap).not.toHaveBeenCalled();
		expect(saveTimetable).not.toHaveBeenCalled();
		expect(applyLoadedMap).not.toHaveBeenCalled();
		expect(pickAndReadTimetableFile).not.toHaveBeenCalled();
		expect(pickAndReadDocuments).not.toHaveBeenCalled();
	});
});
