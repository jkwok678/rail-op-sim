// @vitest-environment jsdom
import {
	SERIALIZED_MAP_VERSION,
	type SerializedMap,
} from "@rail-op-sim/shared";
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RailosImportControl } from "#/components/sim/RailosImportControl";
import { expectInstance } from "#/lib/__tests__/test-helpers";
import {
	convertRailosFiles,
	downloadRailosImport,
	openRailosImport,
	pickRailosFiles,
	type RailosImport,
} from "#/lib/railosImport";
import { useEditorStore } from "#/store/editor-store";
import { useModeStore } from "#/store/mode-store";
import { useReplacePromptStore } from "#/store/replace-prompt-store";
import { useTimetableStore } from "#/store/timetable-store";

const railwayData: SerializedMap = {
	version: SERIALIZED_MAP_VERSION,
	imageSize: 16,
	tracks: [],
	namedLocations: [],
	concourses: [],
	parapets: [],
	texts: [],
};

const converted: RailosImport = {
	railway: {
		name: "Line.rly",
		data: railwayData,
		summary: "3 track elements",
	},
	warnings: ["RailOS (1, 2): something odd."],
};

vi.mock("#/lib/railosImport", () => ({
	pickRailosFiles: vi.fn(async () => [
		{ name: "Line.rly", bytes: new Uint8Array() },
	]),
	convertRailosFiles: vi.fn(() => converted),
	downloadRailosImport: vi.fn(),
	openRailosImport: vi.fn(async () => ({
		replaced: true,
		problem: "Timetable loaded with an error",
	})),
	railosDownloadNames: vi.fn((_result, format = "json") => ({
		railway: `Line.railway.${format}`,
	})),
}));

const LABEL = "Import from RailOS (.rly / .ttb)";

async function convert() {
	render(<RailosImportControl />);
	fireEvent.click(screen.getByRole("button", { name: LABEL }));
	fireEvent.click(screen.getByRole("button", { name: "Choose files…" }));
	await screen.findByText(/Line\.railway\./);
}

describe("RailosImportControl", () => {
	afterEach(() => {
		cleanup();
		vi.clearAllMocks();
		useEditorStore.setState({ saveFormat: "json" });
		useModeStore.setState({ mode: "railway" });
		useTimetableStore.getState().setLoadError(null);
	});

	it("is hidden while operating", () => {
		useModeStore.setState({ mode: "operate" });
		render(<RailosImportControl />);
		expect(screen.queryByRole("button", { name: LABEL })).toBeNull();
	});

	it("shows what was converted and its warnings", async () => {
		await convert();
		expect(pickRailosFiles).toHaveBeenCalledOnce();
		expect(convertRailosFiles).toHaveBeenCalledOnce();
		expect(
			screen.getByText("3 track elements", { exact: false }),
		).toBeDefined();
		expect(screen.getByText("1 warning")).toBeDefined();
	});

	it("downloads the JSON without touching the editor", async () => {
		await convert();
		fireEvent.click(screen.getByRole("button", { name: "Download JSON" }));
		expect(downloadRailosImport).toHaveBeenCalledWith(converted, "json");
		expect(openRailosImport).not.toHaveBeenCalled();
	});

	it("says so when a download wrote nothing, until one works", async () => {
		vi.mocked(downloadRailosImport).mockRejectedValueOnce(
			new Error("No YAML."),
		);
		await convert();
		const download = () =>
			act(async () => {
				fireEvent.click(screen.getByRole("button", { name: "Download JSON" }));
			});
		await download();
		expect(screen.getByRole("alert").textContent).toBe(
			"Nothing was saved. No YAML.",
		);
		await download();
		expect(screen.queryByRole("alert")).toBeNull();
	});

	it("switches output format to YAML for download and editor open", async () => {
		await convert();
		fireEvent.click(screen.getByRole("radio", { name: "YAML" }));
		expect(
			screen.getByText(/Line\.railway\.yaml/, { exact: false }),
		).toBeDefined();
		fireEvent.click(screen.getByRole("button", { name: "Download YAML" }));
		expect(downloadRailosImport).toHaveBeenCalledWith(converted, "yaml");

		fireEvent.click(screen.getByRole("button", { name: "Open in editor" }));
		expect(openRailosImport).toHaveBeenCalledWith(converted, "yaml");
	});

	it("defaults to the editor's current save format", async () => {
		useEditorStore.setState({ saveFormat: "yaml" });
		await convert();
		expect(
			expectInstance(
				screen.getByRole("radio", { name: "YAML" }),
				HTMLInputElement,
			).checked,
		).toBe(true);
		expect(screen.getByRole("button", { name: "Download YAML" })).toBeDefined();
	});

	it("opens the result in the editor and surfaces the load message", async () => {
		await convert();
		fireEvent.click(screen.getByRole("button", { name: "Open in editor" }));
		expect(openRailosImport).toHaveBeenCalledWith(converted, "json");
		await vi.waitFor(() =>
			expect(useTimetableStore.getState().loadError).toBe(
				"Timetable loaded with an error",
			),
		);
		expect(screen.queryByRole("dialog")).toBeNull();
	});

	it("keeps the conversion on screen when the user keeps their work", async () => {
		vi.mocked(openRailosImport).mockResolvedValueOnce({ replaced: false });
		await convert();
		await act(async () => {
			fireEvent.click(screen.getByRole("button", { name: "Open in editor" }));
		});
		expect(screen.getByRole("button", { name: "Open in editor" })).toBeTruthy();
		expect(useTimetableStore.getState().loadError).toBeNull();
	});

	it("asks inside its own dialog, and Escape goes back to the conversion", async () => {
		await convert();
		const answered = vi.fn();
		await act(async () => {
			void useReplacePromptStore
				.getState()
				.ask(
					{
						title: "Open Line.rly?",
						confirm: "Replace and open",
						atStake: {
							railway: "3 track elements",
							timetable: null,
							session: null,
						},
					},
					"railosImport",
				)
				.then(answered);
		});
		const asking = screen.getByRole("alertdialog", { name: "Open Line.rly?" });
		await act(async () => {
			fireEvent.keyDown(asking, { key: "Escape" });
		});
		expect(answered).toHaveBeenCalledWith(false);
		expect(
			screen.getByRole("dialog", { name: "Import from RailOS" }),
		).toBeTruthy();
		expect(screen.getByRole("button", { name: "Open in editor" })).toBeTruthy();
	});

	it("shows why a pick was refused", async () => {
		vi.mocked(convertRailosFiles).mockImplementationOnce(() => {
			throw new Error(
				"Pick one .rly railway, one .ttb timetable, or one of each.",
			);
		});
		render(<RailosImportControl />);
		fireEvent.click(screen.getByRole("button", { name: LABEL }));
		fireEvent.click(screen.getByRole("button", { name: "Choose files…" }));
		expect((await screen.findByRole("alert")).textContent).toMatch(/Pick one/);
	});

	it("keeps its keys from the editor's shortcuts", async () => {
		await convert();
		const heard = vi.fn();
		document.addEventListener("keydown", heard);
		fireEvent.keyDown(screen.getByRole("dialog"), { key: "2" });
		document.removeEventListener("keydown", heard);
		expect(heard).not.toHaveBeenCalled();
	});
});
