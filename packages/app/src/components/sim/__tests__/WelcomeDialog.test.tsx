// @vitest-environment jsdom
import {
	createEmptyTimetable,
	SERIALIZED_MAP_VERSION,
} from "@rail-op-sim/shared";
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WelcomeDialog } from "#/components/sim/WelcomeDialog";
import { defined } from "#/lib/__tests__/test-helpers";
import { pickFiles } from "#/lib/documentFile";
import type { RestoredSession } from "#/lib/sessionActions";
import {
	type LoadedRailway,
	type LoadedTimetable,
	loadScenario,
	operateWith,
	readRailwayFile,
	readTimetableFile,
	resumeSession,
	startNewRailway,
	startTimetable,
} from "#/lib/welcomeActions";
import { SCENARIOS } from "#/scenarios";
import { useEditorStore } from "#/store/editor-store";
import { useWelcomeStore } from "#/store/welcome-store";

vi.mock("#/lib/welcomeActions", async (importActual) => ({
	...(await importActual<typeof import("#/lib/welcomeActions")>()),
	resumeSession: vi.fn(),
	startNewRailway: vi.fn(() => ({ ok: true })),
	startTimetable: vi.fn(() => ({ ok: true })),
	startTimetableOn: vi.fn(() => ({ ok: true })),
	operateWith: vi.fn(() => ({ ok: true })),
	loadScenario: vi.fn(),
	readRailwayFile: vi.fn(),
	readTimetableFile: vi.fn(),
}));
vi.mock("#/lib/documentFile", async (importActual) => ({
	...(await importActual<typeof import("#/lib/documentFile")>()),
	pickFiles: vi.fn(),
}));

const railway: LoadedRailway = {
	name: "test.railway",
	map: {
		version: SERIALIZED_MAP_VERSION,
		imageSize: 16,
		tracks: [],
		namedLocations: [],
		concourses: [],
		parapets: [],
		texts: [],
	},
	format: "yaml",
	warnings: [],
};
const timetable: LoadedTimetable = {
	name: "test.timetable",
	timetable: createEmptyTimetable(),
	format: "yaml",
	warnings: [],
};

const resume: RestoredSession = {
	mode: "operate",
	operate: null,
	savedAt: Date.UTC(2026, 0, 2, 3, 4),
};

const boot = (restored: RestoredSession | null = null) =>
	act(() => useWelcomeStore.getState().setBooted(restored));

const dialog = () => screen.getByRole("dialog");
const button = (name: string | RegExp) =>
	within(dialog()).getByRole("button", { name });

beforeEach(() => {
	useWelcomeStore.setState(useWelcomeStore.getInitialState(), true);
});

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
	useEditorStore.setState(useEditorStore.getInitialState(), true);
});

describe("WelcomeDialog", () => {
	it("opens on load and waits for the editor before offering choices", () => {
		render(<WelcomeDialog />);
		expect(screen.getByText(/Getting the editor ready/)).toBeTruthy();
		expect(button(/Build a railway/).hasAttribute("disabled")).toBe(true);
		boot();
		expect(button(/Build a railway/).hasAttribute("disabled")).toBe(false);
	});

	it("cannot be dismissed before the autosave is read", () => {
		render(<WelcomeDialog />);
		fireEvent.keyDown(dialog(), { key: "Escape" });
		expect(useWelcomeStore.getState().open).toBe(true);
	});

	it("offers to resume the autosaved session", () => {
		render(<WelcomeDialog />);
		boot(resume);
		expect(screen.getByText(/Operating · saved/)).toBeTruthy();
		fireEvent.click(button("Resume"));
		expect(resumeSession).toHaveBeenCalledWith(resume);
		expect(useWelcomeStore.getState()).toMatchObject({
			open: false,
			resume: null,
		});
	});

	it("resumes when closed without a choice", () => {
		render(<WelcomeDialog />);
		boot(resume);
		fireEvent.keyDown(dialog(), { key: "Escape" });
		expect(resumeSession).toHaveBeenCalledWith(resume);
		expect(useWelcomeStore.getState().open).toBe(false);
	});

	it("starts a new railway", () => {
		render(<WelcomeDialog />);
		boot();
		fireEvent.click(button(/Build a railway/));
		expect(startNewRailway).toHaveBeenCalled();
		expect(useWelcomeStore.getState().open).toBe(false);
	});

	it("keeps the dialog open with the reason when a choice is refused", () => {
		vi.mocked(startNewRailway).mockReturnValueOnce({
			ok: false,
			message: "Nope",
		});
		render(<WelcomeDialog />);
		boot();
		fireEvent.click(button(/Build a railway/));
		expect(screen.getByRole("alert").textContent).toBe("Nope");
		expect(useWelcomeStore.getState().open).toBe(true);
	});

	it("builds a timetable only on a complete railway", () => {
		render(<WelcomeDialog />);
		boot();
		fireEvent.click(button(/Build a timetable/));
		expect(button(/Use the current railway/).hasAttribute("disabled")).toBe(
			true,
		);
		act(() =>
			useEditorStore.setState({
				trackStatus: {
					total: 12,
					connected: true,
					complete: true,
					dangling: 0,
					unpairedLinked: 0,
					unnamed: 0,
					undirected: 0,
					brokenRoutes: 0,
					firstIssue: null,
				},
			}),
		);
		fireEvent.click(button(/Use the current railway/));
		expect(startTimetable).toHaveBeenCalled();
	});

	it("plays a ready-made railway with the chosen timetable", async () => {
		const scenario = defined(SCENARIOS[0], "scenario");
		vi.mocked(loadScenario).mockResolvedValue({ railway, timetable });
		render(<WelcomeDialog />);
		boot();
		fireEvent.click(button(/Operate a railway/));
		const card = within(dialog()).getByRole("article", {
			name: scenario.name,
		});
		const select = within(card).getByLabelText("Timetable");
		expect(within(select).getAllByRole("option")).toHaveLength(
			scenario.timetables.length,
		);
		fireEvent.change(select, { target: { value: "1200" } });
		fireEvent.click(within(card).getByRole("button", { name: "Play" }));
		await vi.waitFor(() =>
			expect(operateWith).toHaveBeenCalledWith(railway, timetable),
		);
		expect(loadScenario).toHaveBeenCalledWith(scenario, "1200");
		expect(useWelcomeStore.getState().open).toBe(false);
	});

	it("operates an uploaded railway and timetable", async () => {
		const rly = new File([""], "Line.rly");
		const ttb = new File([""], "Line.ttb");
		vi.mocked(pickFiles)
			.mockResolvedValueOnce([rly])
			.mockResolvedValueOnce([ttb]);
		vi.mocked(readRailwayFile).mockResolvedValue(railway);
		vi.mocked(readTimetableFile).mockResolvedValue(timetable);
		render(<WelcomeDialog />);
		boot();
		fireEvent.click(button(/Operate a railway/));
		expect(button("Operate").hasAttribute("disabled")).toBe(true);
		fireEvent.click(button("Railway…"));
		await screen.findByText("Line.rly");
		fireEvent.click(button("Timetable…"));
		await screen.findByText("Line.ttb");
		fireEvent.click(button("Operate"));
		expect(operateWith).toHaveBeenCalledWith(railway, timetable);
	});

	it("names a file that cannot be read", async () => {
		vi.mocked(pickFiles).mockResolvedValueOnce([new File([""], "bad.json")]);
		vi.mocked(readRailwayFile).mockRejectedValue(new Error("bad.json: no"));
		render(<WelcomeDialog />);
		boot();
		fireEvent.click(button(/Operate a railway/));
		fireEvent.click(button("Railway…"));
		expect((await screen.findByRole("alert")).textContent).toBe("bad.json: no");
	});
});
