// @vitest-environment jsdom
import {
	checkAllTracksConnected,
	createEmptyTimetable,
	parseSimTime,
} from "@rail-op-sim/shared";
import {
	act,
	cleanup,
	fireEvent,
	render,
	renderHook,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReplaceWorkDialog } from "#/components/sim/ReplaceWorkDialog";
import { WelcomeDialog } from "#/components/sim/WelcomeDialog";
import { mountPlacementController } from "#/editor/__tests__/mountController";
import { placement } from "#/editor/placement";
import { addLine, resetStores } from "#/editor/tools/__tests__/toolHarness";
import { useOperateSession } from "#/hooks/useOperateSession";
import { pictureMap, pngImage } from "#/lib/__tests__/pictures.fixture";
import { lessonStub, simView } from "#/lib/__tests__/test-helpers";
import { clearTimetable, newRailway } from "#/lib/documentActions";
import { downloadMap } from "#/lib/mapFile";
import { replaceWork } from "#/lib/replaceWork";
import { downloadTimetable } from "#/lib/timetableFile";
import { useModeStore } from "#/store/mode-store";
import { useOperateStore } from "#/store/operate-store";
import { useReplacePromptStore } from "#/store/replace-prompt-store";
import { closeSimSession, openSimSession } from "#/store/sim-bridge";
import { useTimetableStore } from "#/store/timetable-store";
import {
	beginLesson,
	endTutorial,
	useTutorialStore,
} from "#/store/tutorial-store";
import { useWelcomeStore } from "#/store/welcome-store";

vi.mock("#/lib/mapFile", async (importActual) => ({
	...(await importActual<typeof import("#/lib/mapFile")>()),
	downloadMap: vi.fn(),
}));
vi.mock("#/lib/timetableFile", async (importActual) => ({
	...(await importActual<typeof import("#/lib/timetableFile")>()),
	downloadTimetable: vi.fn(),
}));
vi.mock("#/store/sim-bridge", async (importActual) => ({
	...(await importActual<typeof import("#/store/sim-bridge")>()),
	openSimSession: vi.fn(),
	closeSimSession: vi.fn(),
}));

let controller: ReturnType<typeof mountPlacementController>["controller"];

const services = () => useTimetableStore.getState().timetable.services.length;
const tracks = () => controller.map.getTotalTrack();
const prompt = () => screen.getByRole("alertdialog");
const press = (name: string) =>
	act(async () => {
		fireEvent.click(within(prompt()).getByRole("button", { name }));
	});

function addWork() {
	addLine(controller.map, 1, 1);
	useTimetableStore.setState({
		timetable: {
			...createEmptyTimetable(parseSimTime("06:00")),
			services: [
				{ ref: "1A01", actions: [] },
				{ ref: "1A02", actions: [] },
			],
		},
	});
}

/** Starts an action and waits until it has either asked or finished. */
async function start<T>(action: () => Promise<T>): Promise<Promise<T>[]> {
	const pending: Promise<T>[] = [];
	await act(async () => {
		pending.push(action());
	});
	return pending;
}

beforeEach(() => {
	resetStores();
	controller = mountPlacementController().controller;
	useWelcomeStore.setState({ open: false, booted: true });
});

afterEach(() => {
	cleanup();
	endTutorial();
	vi.clearAllMocks();
	placement.current = null;
	useWelcomeStore.setState(useWelcomeStore.getInitialState(), true);
	useReplacePromptStore.setState(useReplacePromptStore.getInitialState(), true);
	resetStores();
});

describe("replacing work", () => {
	it("does not ask when there is nothing to lose", async () => {
		expect(await newRailway()).toEqual({ replaced: true, problem: null });
		expect(useReplacePromptStore.getState().open).toBe(false);
	});

	it("asks before losing a railway that is only a picture so far", async () => {
		controller.loadFromData(pictureMap(pngImage("plan.png")));
		render(<ReplaceWorkDialog />);
		const [pending] = await start(newRailway);
		expect(prompt().textContent).toContain("1 picture");
		await press("Cancel");
		expect(await pending).toEqual({ replaced: false });
		expect(controller.map.getPictures()).toHaveLength(1);
	});

	it("asks before losing a timetable that is only comments so far", async () => {
		useTimetableStore.setState({
			timetable: {
				...createEmptyTimetable(),
				comments: [{ text: "Up trains", above: 0 }],
			},
		});
		render(<ReplaceWorkDialog />);
		const [pending] = await start(newRailway);
		expect(prompt().textContent).toContain("1 comment");
		await press("Cancel");
		expect(await pending).toEqual({ replaced: false });
		expect(useTimetableStore.getState().timetable.comments).toHaveLength(1);
	});

	it("stops offering to resume a session run on the documents it replaced", async () => {
		useWelcomeStore.setState({
			resume: { mode: "operate", operate: null, savedAt: 1 },
		});
		await newRailway();
		expect(useWelcomeStore.getState().resume).toBeNull();
	});

	it("starts a railway whose pieces join up", async () => {
		await newRailway();
		addLine(controller.map, 1, 3);
		expect(checkAllTracksConnected(controller.map)).toBe(true);
		expect(controller.serialize().imageSize).toBe(1);
	});

	it("repairs a railway saved with the wrong grid step", () => {
		addLine(controller.map, 1, 3);
		controller.loadFromData({ ...controller.serialize(), imageSize: 16 });
		expect(checkAllTracksConnected(controller.map)).toBe(true);
		expect(controller.serialize().imageSize).toBe(1);
	});

	it("ends a tutorial, but only once the work is replaced", async () => {
		addWork();
		const { lesson } = lessonStub();
		beginLesson(lesson);
		render(<ReplaceWorkDialog />);
		const [kept] = await start(newRailway);
		await press("Cancel");
		expect(await kept).toEqual({ replaced: false });
		expect(useTutorialStore.getState().lesson).toBe(lesson);

		const [result] = await start(newRailway);
		await press("Start new railway");
		expect(await result).toEqual({ replaced: true, problem: null });
		expect(useModeStore.getState().mode).toBe("railway");
		expect(useTutorialStore.getState().lesson).toBeNull();
	});

	it("names what will be lost and changes nothing until confirmed", async () => {
		addWork();
		render(<ReplaceWorkDialog />);
		const [result] = await start(newRailway);
		expect(within(prompt()).getByText(/3 track elements/)).toBeTruthy();
		expect(within(prompt()).getByText(/2 services/)).toBeTruthy();
		expect([tracks(), services()]).toEqual([3, 2]);

		await press("Start new railway");
		expect(await result).toEqual({ replaced: true, problem: null });
		expect([tracks(), services()]).toEqual([0, 0]);
		expect(screen.queryByRole("alertdialog")).toBeNull();
	});

	it.each(["Cancel", "Escape"])("keeps everything on %s", async (way) => {
		addWork();
		render(<ReplaceWorkDialog />);
		const [result] = await start(newRailway);
		if (way === "Cancel") await press("Cancel");
		else
			await act(async () => {
				fireEvent.keyDown(prompt(), { key: "Escape" });
			});
		expect(await result).toEqual({ replaced: false });
		expect([tracks(), services()]).toEqual([3, 2]);
	});

	it("lists only the timetable when only that is cleared", async () => {
		addWork();
		render(<ReplaceWorkDialog />);
		await start(clearTimetable);
		expect(within(prompt()).queryByText(/track element/)).toBeNull();
		await press("Save a copy");
		expect(downloadTimetable).toHaveBeenCalledOnce();
		expect(downloadMap).not.toHaveBeenCalled();
		await press("Remove all services");
		expect([tracks(), services()]).toEqual([3, 0]);
	});

	it("saves a copy of both without closing or replacing", async () => {
		addWork();
		render(<ReplaceWorkDialog />);
		await start(newRailway);
		await press("Save a copy");
		expect(downloadMap).toHaveBeenCalledOnce();
		expect(downloadTimetable).toHaveBeenCalledOnce();
		expect(within(prompt()).getByRole("status").textContent).toMatch(
			/Download started/,
		);
		expect([tracks(), services()]).toEqual([3, 2]);
	});

	it("does not claim a copy was saved when it was not", async () => {
		addWork();
		vi.mocked(downloadMap).mockRejectedValueOnce(new Error("No YAML."));
		render(<ReplaceWorkDialog />);
		await start(newRailway);
		await press("Save a copy");
		const status = within(prompt()).getByRole("status");
		expect(status.textContent).toBe("Nothing was saved. No YAML.");
		await press("Save a copy");
		expect(status.textContent).toMatch(/Download started/);

		// Another question takes over the same dialog, and nothing was saved for it.
		await start(clearTimetable);
		expect(within(prompt()).getByRole("status").textContent).toBe("");
	});

	it("keeps the work of an unanswered question when another is asked", async () => {
		addWork();
		render(<ReplaceWorkDialog />);
		const [first] = await start(newRailway);
		await start(clearTimetable);
		expect(await first).toEqual({ replaced: false });
		expect(within(prompt()).getByText("Clear the timetable?")).toBeTruthy();
	});

	it("asks once about a running session, and keeps it on cancel", async () => {
		addWork();
		const confirmLeaveOperate = vi.fn(() => false);
		useModeStore.setState({ mode: "operate", confirmLeaveOperate });
		useOperateStore.setState({
			view: simView({ run: "running", time: parseSimTime("07:32") }),
		});
		render(<ReplaceWorkDialog />);

		await start(newRailway);
		expect(within(prompt()).getByText(/at 07:32:00/)).toBeTruthy();
		await press("Cancel");
		expect(useModeStore.getState().mode).toBe("operate");

		await start(newRailway);
		await press("Start new railway");
		expect(useModeStore.getState().mode).toBe("railway");
		expect(confirmLeaveOperate).not.toHaveBeenCalled();
	});

	it("closes the old session before operate is entered again", async () => {
		addWork();
		useModeStore.setState({ mode: "operate" });
		renderHook(() => useOperateSession());
		render(<ReplaceWorkDialog />);
		expect(openSimSession).toHaveBeenCalledOnce();
		const timetable = {
			data: createEmptyTimetable(),
			format: "json" as const,
		};
		await start(async () => {
			await replaceWork({ title: "t", confirm: "Go", timetable });
			useModeStore.setState({ mode: "operate" });
		});
		await press("Go");
		expect(closeSimSession).toHaveBeenCalledOnce();
		expect(openSimSession).toHaveBeenCalledTimes(2);
	});
});

describe("Home → Build a railway", () => {
	const home = () =>
		screen.getByRole("button", { name: /Build a railway/, hidden: true });

	it("asks first, and cancelling returns to Home with the work intact", async () => {
		addWork();
		useWelcomeStore.setState({ open: true });
		render(
			<>
				<WelcomeDialog />
				<ReplaceWorkDialog />
			</>,
		);
		home().focus();
		await act(async () => {
			fireEvent.click(home());
		});
		expect([tracks(), services()]).toEqual([3, 2]);

		// Asked inside Home, not in a second dialog on top of it.
		expect(screen.queryByRole("dialog", { hidden: true })).toBeNull();
		expect(
			screen.getByRole("alertdialog", { name: "Start a new railway?" }),
		).toBeTruthy();
		expect(prompt().contains(document.activeElement)).toBe(true);

		await act(async () => {
			fireEvent.keyDown(prompt(), { key: "Escape" });
		});
		expect([tracks(), services()]).toEqual([3, 2]);
		expect(useWelcomeStore.getState().open).toBe(true);
		await vi.waitFor(() => expect(document.activeElement).toBe(home()));

		await act(async () => {
			fireEvent.click(home());
		});
		await press("Start new railway");
		expect([tracks(), services()]).toEqual([0, 0]);
		expect(useWelcomeStore.getState().open).toBe(false);
	});
});
