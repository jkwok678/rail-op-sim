// @vitest-environment jsdom
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TutorialCard } from "#/components/sim/TutorialCard";
import {
	lessonCard,
	lessonStub,
	simView,
	trainView,
} from "#/lib/__tests__/test-helpers";
import { startBuildTutorial } from "#/lib/buildLesson";
import { operateLesson } from "#/lib/operateLesson";
import { startTutorial } from "#/lib/tutorialActions";
import { operateWith } from "#/lib/welcomeActions";
import { useModeStore } from "#/store/mode-store";
import { useOperateStore } from "#/store/operate-store";
import { restartSimSession } from "#/store/sim-bridge";
import {
	beginLesson,
	endTutorial,
	useTutorialStore,
} from "#/store/tutorial-store";

vi.mock("#/store/sim-bridge", async (importActual) => ({
	...(await importActual<typeof import("#/store/sim-bridge")>()),
	restartSimSession: vi.fn(),
}));
vi.mock("#/lib/buildLesson", () => ({
	startBuildTutorial: vi.fn(async () => ({ ok: true })),
}));
vi.mock("#/lib/welcomeActions", async (importActual) => ({
	...(await importActual<typeof import("#/lib/welcomeActions")>()),
	operateWith: vi.fn(async () => ({ ok: true })),
}));

const status = () => screen.getByRole("status");
const press = (name: string) =>
	fireEvent.click(screen.getByRole("button", { name }));
const show = (view = simView()) =>
	act(() => useOperateStore.getState().setView(view));

beforeEach(() => {
	useModeStore.setState({ mode: "operate" });
	useOperateStore.getState().reset();
});

afterEach(() => {
	cleanup();
	endTutorial();
	vi.clearAllMocks();
});

describe("TutorialCard", () => {
	it("keeps an empty live region until the tutorial starts, then speaks each step in it", () => {
		render(<TutorialCard />);
		const region = status();
		expect(region.textContent).toBe("");
		act(() => beginLesson(operateLesson));
		expect(status()).toBe(region);
		expect(region.textContent).toMatch(/^Step 1 of 7Welcome/);
		press("Next");
		expect(region.textContent).toMatch(/^Step 2 of 7Set a route/);
	});

	it("does not take the focus when a step changes", () => {
		render(<TutorialCard />);
		act(() => beginLesson(operateLesson));
		show(simView({ run: "running" }));
		expect(status().textContent).toMatch(/Step 2/);
		expect(document.activeElement).toBe(document.body);
	});

	it("can always be ended", () => {
		render(<TutorialCard />);
		act(() => beginLesson(operateLesson));
		press("End tutorial");
		expect(status().textContent).toBe("");
		expect(screen.queryByRole("button")).toBeNull();
	});

	it("starts the session again when it can no longer finish", () => {
		render(<TutorialCard />);
		act(() => beginLesson(operateLesson));
		expect(screen.queryByRole("button", { name: "Start again" })).toBeNull();
		show(simView({ trains: [trainView({ status: "crashed" })] }));
		press("Start again");
		expect(restartSimSession).toHaveBeenCalled();
	});

	it("leads on to building a railway", () => {
		render(<TutorialCard />);
		act(() => beginLesson(operateLesson));
		const counters = { ...simView().counters, onTimeArrivals: 1 };
		const segs = [5, 6, 7].map((gx) => ({
			gx,
			gy: 0,
			entry: 3,
			exit: 5,
			from: 0,
			to: 1,
		}));
		show(simView({ run: "running", trains: [trainView({ segs })], counters }));

		show(
			simView({
				run: "running",
				counters,
				routes: [{ id: "R1", kind: "preferred", segs }],
			}),
		);
		expect(status().textContent).toMatch(/right-click the start of the route/);
		show(simView({ run: "running", counters }));
		press("Build a railway");
		expect(useTutorialStore.getState().lesson).toBeNull();
		expect(startBuildTutorial).toHaveBeenCalledWith("dialog");
	});

	it("hides Next when canNext is false and moves to the top-left in timetable mode", () => {
		useModeStore.setState({ mode: "timetable" });
		const { lesson, report } = lessonStub({ modes: ["timetable"] });
		render(<TutorialCard />);
		act(() => {
			beginLesson(lesson);
			report(lessonCard({ canNext: false }));
		});
		expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
		expect(
			screen.getByRole("region", { name: "Tutorial" }).className,
		).toContain("max-lg:top-16");
	});
});

describe("startTutorial", () => {
	it("opens its railway and begins", async () => {
		expect(await startTutorial()).toEqual({ ok: true });
		expect(operateWith).toHaveBeenCalledWith(
			expect.objectContaining({ name: "the tutorial" }),
			expect.objectContaining({ name: "Tutorial" }),
			"welcome",
		);
		expect(useTutorialStore.getState().lesson).not.toBeNull();
	});

	it("does not begin when the user keeps their work", async () => {
		const kept = { ok: false, message: null } as const;
		vi.mocked(operateWith).mockResolvedValueOnce(kept);
		expect(await startTutorial()).toEqual(kept);
		expect(useTutorialStore.getState().lesson).toBeNull();
	});
});
